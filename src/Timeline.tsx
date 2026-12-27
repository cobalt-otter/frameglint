import { useEffect, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import { Plus, Scissors, Trash2, ZoomIn, Film, ZoomOut, Maximize2 } from 'lucide-react'
import {
  clamp,
  kinds,
  outputAt,
  retime,
  segmentAt,
  sourceAt,
  timecode,
  trim,
  updateEffect,
  type Effect,
  type Segment,
} from './model'
import type { Editor } from './editor'
import { tools } from './Inspector'
import { Transport } from './Stage'
import { canvas } from './art'
import { renderer } from './render'

function Filmstrip({ ed }: { ed: Editor }) {
  const { p, media, total } = ed
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let done = false
    const area = ref.current!
    area.replaceChildren()
    const timer = setTimeout(async () => {
      const count = Math.min(18, total),
        indices = Array.from({ length: count }, (_, i) => sourceAt(p, Math.floor((i * total) / count)))
      const surface = canvas(144, 82),
        draw = renderer(surface)
      let index = 0
      try {
        for await (const image of media.sequence(indices)) {
          if (done) break
          draw(
            { ...p, frame: { ...p.frame, chrome: 'None', padding: 0, radius: 0 } },
            indices[index++],
            image,
          )
          const tile = canvas(144, 82)
          tile.getContext('2d')!.drawImage(surface, 0, 0)
          area.appendChild(tile)
        }
      } catch {
        /* Thumbnail failure should not block editing or export. */
      }
    }, 160)
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [p, media, total])
  return <div className="frames" aria-hidden ref={ref} />
}
type Edge = 'start' | 'end'
type Gesture = { item: Segment | Effect; edge?: Edge }
function rulerStep(seconds: number) {
  const choices = [1 / 30, 1 / 6, 0.5, 1, 2, 5, 10, 15, 30, 60, 120]
  return Math.round((choices.find((n) => n >= seconds) ?? 180) * 30)
}
export function Timeline({ ed }: { ed: Editor }) {
  const { p, at, total, playing } = ed
  const [magnification, zoomTo] = useState(1)
  const [width, setWidth] = useState(900)
  const [hint, setHint] = useState<{ x: number; label: string }>()
  const scroll = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null)
  const drag = useRef<null | { move: (x: number) => void; end: () => void }>(null)
  const pct = (n: number) => (n / total) * 100 + '%'
  const blocks = (item: Segment): CSSProperties => ({
    left: pct(outputAt(p, item.start)),
    width: pct(outputAt(p, item.end) - outputAt(p, item.start)),
  })
  const maxZoom = Math.max(4, Math.min(128, total / 90))
  const zoom = clamp(magnification, 1, maxZoom)
  const step = rulerStep(((total / 30) * 70) / (width * zoom))
  useEffect(() => {
    const el = scroll.current!,
      observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    zoomTo(1)
  }, [ed.media])
  useEffect(() => {
    const el = scroll.current!,
      x = (at / total) * el.scrollWidth
    if (
      !drag.current &&
      (playing || zoom > 1) &&
      (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - 6)
    )
      el.scrollLeft = x - el.clientWidth * 0.25
  }, [at, total, playing, zoom])
  function press(event: PointerEvent<HTMLDivElement>, gesture?: Gesture) {
    if (event.button !== 0 || drag.current) return
    event.preventDefault()
    event.stopPropagation()
    const el = track.current!,
      box = el.getBoundingClientRect()
    el.querySelector<HTMLElement>('.ruler')?.focus({ preventScroll: true })
    el.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const toFrame = (x: number) => clamp(Math.round(((x - box.left) * total) / box.width), 0, total - 1)
    const clean = () => {
      ed.finish()
      setHint(undefined)
    }
    ed.setDrawing(false)
    ed.focus(false)
    if (!gesture) {
      const move = (x: number) => ed.seek(toFrame(x))
      move(startX)
      drag.current = { move, end: clean }
      return
    }
    const { item, edge } = gesture
    const effect = 'kind' in item ? item : null
    const a = outputAt(p, item.start),
      b = outputAt(p, item.end)
    ed.inspect(effect?.kind ?? 'clip', item.id)
    if (!effect && !edge) {
      const move = (x: number) => ed.seek(toFrame(x))
      move(startX)
      drag.current = { move, end: clean }
      return
    }
    let moved = false,
      proposed = p
    function move(x: number) {
      if (!moved && Math.abs(x - startX) < 3) return
      moved = true
      const delta = Math.round(((x - startX) / box.width) * total)
      let target: number, tx: number
      if (effect) {
        const left = edge === 'end' ? a : clamp(a + delta, 0, edge === 'start' ? b - 1 : total - (b - a))
        const right = edge === 'start' ? b : edge === 'end' ? clamp(b + delta, a + 1, total) : left + b - a
        const next = updateEffect(p, retime(p, effect, left, right))
        if (next === proposed) return
        proposed = next
        ed.setDraft(next)
        target = edge === 'end' ? right - 1 : left
        tx = edge === 'end' ? right : left
        ed.seek(edge ? target : Math.floor((left + right - 1) / 2))
      } else if (edge) {
        const next = trim(p, item.id, edge, item[edge] + delta)
        const changed = next.segments.find((s) => s.id === item.id)!
        tx = changed[edge]
        target = outputAt(next, edge === 'start' ? tx : tx - 1)
        if (next === proposed) return
        proposed = next
        ed.setDraft(next)
        ed.seek(target, next)
      } else return
      setHint({ x: clamp(x - box.left, 40, box.width - 40), label: timecode(tx) })
    }
    drag.current = {
      move,
      end: () => {
        if (moved) {
          ed.setDraft(undefined)
          ed.commit(proposed)
        } else {
          if (effect) ed.jump(effect)
          else ed.seek(edge === 'end' ? b - 1 : a)
        }
        clean()
      },
    }
  }
  function release() {
    drag.current?.end()
    drag.current = null
  }
  function cancel() {
    if (!drag.current) return
    drag.current = null
    ed.setDraft(undefined)
    setHint(undefined)
  }
  function handles(item: Segment) {
    return (['start', 'end'] as const).map((edge) => (
      <div
        key={edge}
        className={'grip ' + edge}
        title={'Trim ' + edge}
        onPointerDown={(e) => press(e, { item, edge })}
      />
    ))
  }
  function setZoom(n: number) {
    const next = clamp(n, 1, maxZoom)
    zoomTo(next)
    requestAnimationFrame(() => {
      if (scroll.current) scroll.current.scrollLeft = ((at / total) * next - 0.5) * width
    })
  }
  const splitDisabled = segmentAt(p, at).start === ed.src
  return (
    <section className="timeline" aria-label="Timeline">
      <div className="bar">
        <div className="actions">
          <button disabled={splitDisabled} aria-label="Split" title="Split at playhead (S)" onClick={ed.cut}>
            <Scissors />
            <span>Split</span>
          </button>
          <button
            className="icon"
            aria-label="Delete selection"
            title="Delete selection"
            disabled={!ed.removable}
            onClick={ed.erase}
          >
            <Trash2 />
          </button>
        </div>
        <Transport ed={ed} />
        <div className="actions end">
          <button
            className="icon"
            title="Zoom out timeline"
            aria-label="Zoom out timeline"
            disabled={zoom <= 1}
            onClick={() => setZoom(zoom / 1.5)}
          >
            <ZoomOut />
          </button>
          <input
            aria-label="Timeline zoom"
            type="range"
            value={Math.log2(zoom)}
            min="0"
            max={Math.log2(maxZoom)}
            step=".05"
            onChange={(e) => setZoom(2 ** +e.target.value)}
            style={{ '--level': (Math.log(zoom) / Math.log(maxZoom)) * 100 + '%' } as CSSProperties}
          />
          <button
            className="icon"
            title="Zoom in timeline"
            aria-label="Zoom in timeline"
            disabled={zoom >= maxZoom}
            onClick={() => setZoom(zoom * 1.5)}
          >
            <ZoomIn />
          </button>
          <button
            className="icon fit"
            title="Fit timeline"
            aria-label="Fit timeline"
            disabled={zoom === 1}
            onClick={() => setZoom(1)}
          >
            <Maximize2 />
          </button>
        </div>
      </div>
      <div className="timelineBody">
        <div className="trackLabels lanes">
          <span className="fps">30 FPS</span>
          <button aria-label="Video track" onClick={() => ed.inspect('clip')}>
            <Film />
            Video
          </button>
          {kinds.map((kind) => {
            const { name, Icon } = tools[kind]
            return (
              <div className={'trackName ' + kind} key={kind}>
                <button aria-label={name + ' track'} onClick={() => ed.inspect(kind)}>
                  <Icon />
                  {name}
                </button>
                <button
                  className="icon mini"
                  aria-label={'Add ' + (kind === 'redact' ? 'mask' : kind)}
                  title={'Add ' + (kind === 'redact' ? 'mask' : kind) + ' at playhead'}
                  disabled={p.effects.length >= 500}
                  onClick={() => ed.add(kind)}
                >
                  <Plus />
                </button>
              </div>
            )
          })}
        </div>
        <div className="scroll" ref={scroll}>
          <div
            className="track lanes"
            ref={track}
            style={{ width: zoom * 100 + '%' }}
            onPointerDown={(e) => press(e)}
            onPointerMove={(e) => drag.current?.move(e.clientX)}
            onPointerUp={release}
            onPointerCancel={cancel}
            onLostPointerCapture={cancel}
          >
            <div
              className="ruler"
              role="slider"
              tabIndex={0}
              aria-label="Playhead"
              aria-valuenow={at}
              aria-valuemin={0}
              aria-valuemax={total - 1}
              aria-valuetext={timecode(at)}
              style={{ backgroundSize: pct(step / 5) + ' 5px' }}
            >
              {Array.from({ length: Math.ceil(total / step) }, (_, i) => (
                <span style={{ left: pct(i * step), paddingLeft: i ? 4 : 14 }} key={i}>
                  {step < 30 ? i * step + 'f' : (i * step) / 30 + 's'}
                </span>
              ))}
            </div>
            <div className="lane clips">
              <Filmstrip ed={ed} />
              {p.segments.map((s, i) => (
                <div
                  className={'clip block' + (ed.panel === 'clip' && ed.clip === s ? ' chosen' : '')}
                  key={s.id}
                  style={blocks(s)}
                  onPointerDown={(e) => press(e, { item: s })}
                >
                  <button
                    aria-label={'Select clip ' + (i + 1)}
                    onClick={(e) => {
                      if (!e.detail) {
                        ed.inspect('clip', s.id)
                        ed.seek(outputAt(p, s.start))
                      }
                    }}
                  />
                  {handles(s)}
                </div>
              ))}
            </div>
            {kinds.map((kind) => {
              const { Icon } = tools[kind]
              const items = p.effects.filter(
                (e) => e.kind === kind && outputAt(p, e.start) < outputAt(p, e.end),
              )
              return (
                <div className={'lane ' + kind} key={kind}>
                  {items.map((e, i) => {
                    const overlap = items.filter((item) => item.start < e.end && item.end > e.start)
                    const height = 100 / overlap.length
                    const label =
                      e.kind === 'caption'
                        ? e.text || 'Caption'
                        : e.kind === 'zoom'
                          ? e.scale + '×'
                          : 'Redaction'
                    return (
                      <div
                        key={e.id}
                        style={{ ...blocks(e), height: height + '%', top: height * overlap.indexOf(e) + '%' }}
                        className={'effect block' + (ed.selected === e ? ' chosen' : '')}
                        onPointerDown={(event) => press(event, { item: e })}
                      >
                        <button
                          aria-label={'Select ' + kind + ' ' + (i + 1) + ' · ' + label}
                          onClick={(event) => {
                            if (!event.detail) ed.jump(e)
                          }}
                        >
                          <Icon />
                          <span>{label}</span>
                        </button>
                        {handles(e)}
                      </div>
                    )
                  })}
                </div>
              )
            })}
            <div className="playhead" style={{ left: pct(at) }}>
              <span
                style={{
                  left: clamp(-5, (-at / total) * width * zoom, (1 - at / total) * width * zoom - 12),
                }}
              />
            </div>
            {hint && (
              <span className="hint" style={{ left: hint.x }}>
                {hint.label}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
