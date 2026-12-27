import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Maximize, Minimize, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react'
import type { Editor } from './editor'
import { PreviewReader } from './media'
import { renderer } from './render'
import {
  active,
  camera,
  dimensions,
  layout,
  timecode,
  toScreen,
  toSource,
  type Point,
  type Rect,
} from './model'

export function Transport({ ed }: { ed: Editor }) {
  return (
    <div className="transport">
      <button
        className="icon"
        title="Previous frame (←)"
        aria-label="Previous frame"
        disabled={ed.at === 0}
        onClick={() => ed.seek(ed.at - 1)}
      >
        <SkipBack />
      </button>
      <button
        className="play"
        title="Play / pause (Space)"
        aria-label={ed.playing ? 'Pause' : 'Play'}
        onClick={ed.toggle}
      >
        {ed.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <button
        className="icon"
        title="Next frame (→)"
        aria-label="Next frame"
        disabled={ed.at === ed.total - 1}
        onClick={() => ed.seek(ed.at + 1)}
      >
        <SkipForward />
      </button>
      <span className="clock" aria-label="Current frame">
        {timecode(ed.at)} <i>/</i> <span>{timecode(ed.total)}</span>
      </span>
    </div>
  )
}
export function Stage({ ed }: { ed: Editor }) {
  const { p, src, media, playing, selected, focusMode, drawing, full } = ed
  const ref = useRef<HTMLCanvasElement>(null),
    area = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drag, setDrag] = useState<Rect>()
  const start = useRef<Point | null>(null)
  const dim = dimensions(p.frame.ratio, 720)
  const scale = Math.min(size.width / dim.width, size.height / dim.height)
  const rect = layout(p.frame, dim.width, dim.height, media.aspect),
    view = camera(p.effects, src)
  const interact = (drawing || focusMode) && !playing && !full
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    )
    observer.observe(area.current!)
    return () => observer.disconnect()
  }, [])
  // Coalesce seeks. Never compose an old decoded surface with another frame's masks.
  const request = useRef<(job: { p: Editor['p']; src: number; playing: boolean }) => void>(() => {})
  useLayoutEffect(() => {
    const el = ref.current!,
      reader = new PreviewReader(media),
      draw = renderer(el)
    let pending: Parameters<typeof request.current>[0] | undefined,
      reading = false,
      disposed = false
    async function run() {
      reading = true
      while (pending && !disposed) {
        const job = pending
        pending = undefined
        try {
          const image = await reader.get(job.src)
          if (disposed) break
          if (!pending || (job.playing && playingJob(pending))) {
            draw(job.p, job.src, image)
            el.style.visibility = 'visible'
          }
        } catch (e) {
          if (!disposed) {
            el.style.visibility = 'hidden'
            ed.play(false)
            ed.warn(e instanceof Error ? e.message : 'Preview decode failed.')
          }
        }
      }
      reading = false
    }
    function playingJob(next: Parameters<typeof request.current>[0]) {
      return next.playing
    }
    request.current = (job) => {
      if (!job.playing && media.file) el.style.visibility = 'hidden'
      pending = job
      if (!reading) void run()
    }
    return () => {
      disposed = true
      void reader.close().catch(() => {})
    }
  }, [media])
  useLayoutEffect(() => {
    request.current({ p, src, playing })
  }, [p, src, playing])
  useEffect(() => {
    if (!interact) {
      setDrag(undefined)
      start.current = null
    }
  }, [interact])
  const point = (e: PointerEvent) => {
    const b = ref.current!.getBoundingClientRect()
    return {
      x: ((e.clientX - b.left) * dim.width) / b.width,
      y: ((e.clientY - b.top) * dim.height) / b.height,
    }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    if (!interact) {
      ed.toggle()
      return
    }
    const hit = point(e)
    if (hit.x < rect.x || hit.x > rect.x + rect.w || hit.y < rect.y || hit.y > rect.y + rect.h) return
    const a = toSource(hit, rect, view)
    if (focusMode) {
      if (selected?.kind === 'zoom') ed.edit({ ...selected, ...a })
      else ed.add('zoom', { ...a, w: 0, h: 0 })
      ed.focus(false)
    } else {
      start.current = a
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }
  function move(e: PointerEvent, done = false) {
    const a = start.current
    if (!a || !interact) return
    const b = toSource(point(e), rect, view)
    const box = {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    }
    if (!done) {
      setDrag(box)
      return
    }
    start.current = null
    setDrag(undefined)
    if (box.w < 0.003 || box.h < 0.003) {
      ed.warn('Drag a larger area inside the video.')
      return
    }
    if (selected?.kind === 'redact' && active(selected, src)) ed.edit({ ...selected, ...box })
    else ed.add('redact', box)
    ed.setDrawing(false)
  }
  const a = drag && toScreen(drag, rect, view)
  const cancel = () => {
    ed.focus(false)
    ed.setDrawing(false)
  }
  return (
    <section className={'stage' + (full ? ' expanded' : '')} aria-label="Preview">
      <div className="bounds" ref={area}>
        <div
          className={'screen' + (interact ? ' targeting' : '')}
          style={{ width: dim.width * scale, height: dim.height * scale }}
          onPointerDown={down}
          onPointerMove={(e) => move(e)}
          onPointerUp={(e) => move(e, true)}
          onPointerCancel={() => {
            start.current = null
            setDrag(undefined)
          }}
        >
          <canvas ref={ref} aria-label="Composed video preview" {...dim} />
          {a && drag && (
            <div
              className="draft"
              style={{
                left: a.x * scale,
                top: a.y * scale,
                width: drag.w * rect.w * view.scale * scale,
                height: drag.h * rect.h * view.scale * scale,
              }}
            />
          )}
        </div>
      </div>
      {interact && (
        <button className="guide" onClick={cancel}>
          {focusMode ? 'Click a point inside the video' : 'Drag a rectangle inside the video'}
          <X />
        </button>
      )}
      {full ? (
        <div className="fullControls">
          <Transport ed={ed} />
          <input
            aria-label="Preview position"
            type="range"
            min={0}
            max={ed.total - 1}
            value={ed.at}
            onChange={(e) => ed.seek(+e.target.value)}
          />
          <button className="icon" aria-label="Exit preview" onClick={() => ed.expand(false)}>
            <Minimize />
          </button>
        </div>
      ) : (
        <button
          className="expand icon"
          aria-label="Expand preview"
          title="Expand preview (F)"
          onClick={() => {
            cancel()
            ed.expand(true)
          }}
        >
          <Maximize />
        </button>
      )}
    </section>
  )
}
