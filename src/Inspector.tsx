import { useLayoutEffect, useRef } from 'react'
import {
  Aperture,
  AudioLines,
  Check,
  ChevronDown,
  Film,
  Frame,
  Keyboard,
  MousePointer2,
  Plus,
  Scan,
  ScanLine,
  SlidersHorizontal,
  SquareDashed,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
} from 'lucide-react'
import { backdrop } from './art'
import { download } from './project'
import {
  active,
  clamp,
  dimensions,
  outputAt,
  palettes,
  ratios,
  retime,
  timecode,
  trim,
  type Frame as Style,
  type Effect,
  type Kind,
} from './model'
import type { Editor, Panel } from './editor'
import { Slider, Timing } from './ui'

export const tools = {
  frame: { name: 'Frame', Icon: Frame },
  zoom: { name: 'Zoom', Icon: ZoomIn },
  caption: { name: 'Caption', Icon: Type },
  redact: { name: 'Redact', Icon: SquareDashed },
  audio: { name: 'Audio', Icon: AudioLines },
  clip: { name: 'Clip', Icon: Film },
}
export function Rail({ ed }: { ed: Editor }) {
  return (
    <nav aria-label="Editing tools">
      {(Object.keys(tools) as Panel[]).map((key) => {
        const { name, Icon } = tools[key]
        return (
          <button key={key} aria-pressed={ed.panel === key} onClick={() => ed.inspect(key)}>
            <Icon />
            {name}
          </button>
        )
      })}
      <button
        title="Keyboard shortcuts (?)"
        aria-label="Keyboard shortcuts"
        className="help"
        onClick={() => ed.open('help')}
      >
        <Keyboard />
      </button>
    </nav>
  )
}
function Swatch({ name }: { name: Style['palette'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    backdrop(ref.current!.getContext('2d')!, name, '')
  }, [name])
  return <canvas ref={ref} width="100" height="86" />
}
function FrameSettings({ ed }: { ed: Editor }) {
  const { p, commit, finish } = ed,
    f = p.frame
  const set = (delta: Partial<Style>, group?: string) => commit({ ...p, frame: { ...f, ...delta } }, group)
  return (
    <>
      <div className="section">
        <h3>Aspect ratio</h3>
        <div className="ratios">
          {ratios.map((r) => {
            const size = dimensions(r, 12)
            return (
              <button key={r} aria-pressed={r === f.ratio} onClick={() => set({ ratio: r })}>
                <span>
                  <i style={size} />
                </span>
                {r}
              </button>
            )
          })}
        </div>
      </div>
      <div className="section">
        <h3>
          Background <span>{f.palette}</span>
        </h3>
        <div className="swatches">
          {palettes.map((name) => (
            <button
              key={name}
              className={name === 'Custom' ? 'custom' : ''}
              title={name}
              aria-label={name + ' background'}
              aria-pressed={name === f.palette}
              onClick={() => set({ palette: name })}
            >
              {name === 'Custom' ? <Aperture /> : <Swatch name={name} />}
              {name === f.palette && <Check />}
            </button>
          ))}
        </div>
        {f.palette === 'Custom' && (
          <label className="row color">
            Solid color <span>{f.color}</span>
            <input
              aria-label="Solid color"
              type="color"
              value={f.color}
              onChange={(e) => set({ color: e.target.value }, 'color')}
              onBlur={finish}
            />
          </label>
        )}
      </div>
      <div className="section">
        <h3>Window chrome</h3>
        <div className="switch">
          {(['None', 'Light', 'Dark'] as const).map((chrome) => (
            <button key={chrome} aria-pressed={chrome === f.chrome} onClick={() => set({ chrome })}>
              <span className={'miniWindow ' + chrome}>
                <i />
                <i />
                <i />
              </span>
              {chrome}
            </button>
          ))}
        </div>
        <div className="sliders">
          <Slider
            label="Padding"
            unit="%"
            min={0}
            max={30}
            value={f.padding}
            onChange={(padding) => set({ padding }, 'padding')}
            finish={finish}
          />
          <Slider
            label="Radius"
            min={0}
            max={40}
            value={f.radius}
            onChange={(radius) => set({ radius }, 'radius')}
            finish={finish}
          />
          <Slider
            label="Shadow"
            unit="%"
            min={0}
            max={100}
            value={f.shadow}
            onChange={(shadow) => set({ shadow }, 'shadow')}
            finish={finish}
          />
        </div>
      </div>
    </>
  )
}
function ClipSettings({ ed }: { ed: Editor }) {
  const { p, clip, src, commit, finish } = ed
  const i = p.segments.indexOf(clip)
  function set(edge: 'start' | 'end', n: number) {
    const next = trim(p, clip.id, edge, n)
    commit(next)
    ed.seek(outputAt(next, edge === 'start' ? n : n - 1), next)
  }
  return (
    <div className="section">
      <h3>
        Clip {i + 1} of {p.segments.length}
      </h3>
      <p>
        Split at the playhead, then select a piece and delete it. Trim handles adjust the source frames to
        keep.
      </p>
      <button
        className="action"
        disabled={src === ed.p.segments.find((s) => active(s, src))?.start}
        onClick={ed.cut}
      >
        <ScanLine /> Split at playhead
      </button>
      <h3>Source frames</h3>
      <div className="timings">
        <Timing
          label="In"
          min={p.segments[i - 1]?.end ?? 0}
          max={clip.end - 1}
          value={clip.start}
          onChange={(n) => set('start', n)}
          finish={finish}
        />
        <Timing
          label="Out"
          min={clip.start + 1}
          max={p.segments[i + 1]?.start ?? p.frames}
          value={clip.end}
          onChange={(n) => set('end', n)}
          finish={finish}
        />
      </div>
      <p>Out is the first excluded frame. At 30 fps, 30 frames equal one second.</p>
      <button className="action danger" disabled={!ed.removable} onClick={ed.erase}>
        <Trash2 /> Delete clip
      </button>
      <button
        className="action"
        disabled={p.segments.length === 1 && p.frames === ed.total}
        onClick={() => {
          ed.commit({ ...p, segments: [{ id: clip.id, start: 0, end: p.frames }] })
          ed.seek(0)
        }}
      >
        Restore all footage
      </button>
    </div>
  )
}
function Properties({ ed, e }: { ed: Editor; e: Effect }) {
  const { p, edit, finish } = ed
  const a = outputAt(p, e.start),
    b = outputAt(p, e.end)
  const location = (which: 'x' | 'y') => {
    if (e.kind === 'caption') return
    const max = e.kind === 'zoom' ? 1 : 1 - (which === 'x' ? e.w : e.h)
    return (
      <Slider
        label={which === 'x' ? 'Left' : 'Top'}
        min={0}
        max={100 * max}
        step={0.1}
        unit="%"
        value={e[which] * 100}
        onChange={(n) => edit({ ...e, [which]: clamp(n / 100, 0, max) }, which)}
        finish={finish}
      />
    )
  }
  return (
    <>
      <div className="section">
        {e.kind === 'caption' && (
          <>
            <textarea
              aria-label="Caption text"
              rows={3}
              maxLength={160}
              value={e.text}
              onChange={(event) => edit({ ...e, text: event.target.value }, 'text')}
              onBlur={finish}
            />
            <h3>Position</h3>
            <div className="switch">
              {(['Top', 'Center', 'Bottom'] as const).map((position) => (
                <button
                  key={position}
                  aria-pressed={e.position === position}
                  onClick={() => edit({ ...e, position })}
                >
                  {position}
                </button>
              ))}
            </div>
            <h3>Style</h3>
            <div className="switch">
              {(['Light', 'Dark', 'Lime'] as const).map((style) => (
                <button key={style} aria-pressed={e.style === style} onClick={() => edit({ ...e, style })}>
                  {style}
                </button>
              ))}
            </div>
            <Slider
              label="Text size"
              min={2}
              max={6}
              value={e.size}
              onChange={(size) => edit({ ...e, size }, 'size')}
              finish={finish}
            />
          </>
        )}
        {e.kind === 'zoom' && (
          <>
            <button
              className="action"
              aria-pressed={ed.focusMode}
              onClick={() => {
                ed.jump(e)
                ed.focus(!ed.focusMode)
              }}
            >
              <MousePointer2 /> Pick target on video
            </button>
            <Slider
              label="Zoom"
              min={1.1}
              max={4}
              step={0.05}
              unit="×"
              value={e.scale}
              onChange={(scale) => edit({ ...e, scale }, 'scale')}
              finish={finish}
            />
            <Slider
              label="Ease"
              min={0}
              max={45}
              unit="f"
              value={e.ease}
              onChange={(ease) => edit({ ...e, ease }, 'ease')}
              finish={finish}
            />
            {location('x')}
            {location('y')}
            <p>Ease sets the ramp in frames at both ends. Set it to zero for an instant zoom.</p>
          </>
        )}
        {e.kind === 'redact' && (
          <>
            <button
              className="action"
              aria-pressed={ed.drawing}
              onClick={() => {
                ed.jump(e)
                ed.setDrawing(!ed.drawing)
              }}
            >
              <Scan /> Redraw on video
            </button>
            {location('x')}
            {location('y')}
            <Slider
              label="Width"
              min={0.1}
              max={100 * (1 - e.x)}
              step={0.1}
              unit="%"
              value={e.w * 100}
              onChange={(v) => edit({ ...e, w: Math.min(v / 100, 1 - e.x) }, 'width')}
              finish={finish}
            />
            <Slider
              label="Height"
              min={0.1}
              max={100 * (1 - e.y)}
              step={0.1}
              unit="%"
              value={e.h * 100}
              onChange={(v) => edit({ ...e, h: Math.min(v / 100, 1 - e.y) }, 'height')}
              finish={finish}
            />
            <p>Opaque, fixed to the source. Check every frame for moving content. Audio is separate.</p>
          </>
        )}
      </div>
      <div className="section">
        {e.kind !== 'redact' &&
          p.effects.some(
            (other) =>
              other.id !== e.id && other.kind === e.kind && other.end > e.start && other.start < e.end,
          ) && <p className="warning">Overlapping {e.kind}s use the most recently added one.</p>}
        <h3>
          Output frames <span>30 fps</span>
        </h3>
        {b > a ? (
          <div className="timings">
            <Timing
              label="Start"
              min={0}
              max={b - 1}
              value={a}
              onChange={(n) => edit(retime(p, e, n, b))}
              finish={finish}
            />
            <Timing
              label="End (excl.)"
              min={a + 1}
              max={ed.total}
              value={b}
              onChange={(n) => edit(retime(p, e, a, n))}
              finish={finish}
            />
          </div>
        ) : (
          <p>Outside kept footage. Restore clips to reveal this effect.</p>
        )}
        {!active(e, ed.src) && b > a && (
          <button className="action" onClick={() => ed.jump(e)}>
            Go to effect
          </button>
        )}
        <button className="action danger" onClick={ed.erase}>
          <Trash2 /> Delete {e.kind === 'redact' ? 'mask' : tools[e.kind].name.toLowerCase()}
        </button>
      </div>
    </>
  )
}
function Effects({ ed, kind }: { ed: Editor; kind: Kind }) {
  const items = ed.p.effects.filter((e) => e.kind === kind),
    name = kind === 'redact' ? 'Mask' : tools[kind].name
  return (
    <>
      <div className="section">
        <button className="action primary" onClick={() => ed.add(kind)} disabled={ed.p.effects.length >= 500}>
          <Plus />
          Add {name.toLowerCase()} here
        </button>
        {(kind === 'zoom' || kind === 'redact') && (
          <button
            className="action"
            disabled={ed.p.effects.length >= 500}
            onClick={() => {
              ed.inspect(kind, '')
              if (kind === 'zoom') ed.focus(true)
              else ed.setDrawing(true)
            }}
          >
            {kind === 'zoom' ? (
              <>
                <MousePointer2 /> Click to add zoom
              </>
            ) : (
              <>
                <SquareDashed /> Draw new mask
              </>
            )}
          </button>
        )}
        {items.length > 0 && (
          <label className="select">
            <select
              aria-label={'Choose ' + kind}
              value={ed.selected?.id ?? ''}
              onChange={(event) => {
                const chosen = items.find((e) => e.id === event.target.value)
                if (chosen) ed.jump(chosen)
              }}
            >
              <option value="" disabled>
                Select {name.toLowerCase()} ({items.length})
              </option>
              {items.map((e, i) => (
                <option value={e.id} key={e.id}>
                  {name} {i + 1} · {timecode(outputAt(ed.p, e.start))}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
        )}
      </div>
      {ed.selected?.kind === kind ? (
        <Properties ed={ed} e={ed.selected} />
      ) : (
        <div className="section">
          <p>
            {kind === 'zoom'
              ? 'Pick a target on the video or add a centered zoom.'
              : kind === 'caption'
                ? 'Add a caption and customize its position, size and style.'
                : 'Draw an opaque mask over sensitive information, then review its timing.'}{' '}
            Drag blocks on the timeline to move or resize them.
          </p>
        </div>
      )}
    </>
  )
}
export function Inspector({ ed }: { ed: Editor }) {
  const { panel, p, media } = ed
  const title = tools[panel].name
  const dim = dimensions(p.frame.ratio, p.resolution)
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    ref.current!.scrollTop = 0
  }, [panel, ed.id])
  return (
    <aside ref={ref} aria-label={title + ' settings'}>
      <header>
        <h2>{title}</h2>
        {panel === 'frame' ? (
          <span>
            {dim.width} × {dim.height}
          </span>
        ) : (
          <SlidersHorizontal />
        )}
      </header>
      {panel === 'frame' ? (
        <FrameSettings ed={ed} />
      ) : panel === 'clip' ? (
        <ClipSettings ed={ed} />
      ) : panel === 'audio' ? (
        <div className="section">
          <h3>Source audio</h3>
          <p>
            {media.audio
              ? media.audio.numberOfChannels === 2
                ? 'Stereo · 48 kHz'
                : 'Mono · 48 kHz'
              : (media.audioWarning ??
                (media.file
                  ? 'No audio track in this video.'
                  : 'The Orbit sample is silent. Import a video with sound or share tab audio when recording.'))}
          </p>
          {media.pictureFrames !== undefined && media.frames > media.pictureFrames && (
            <p>
              The recording extends beyond the moving picture. The first or last image stays visible during
              that time. Review masks over the entire clip.
            </p>
          )}
          {media.capture && media.frames > media.capture.encodedFrames && (
            <p className="warning">
              The original file may end early. Save a project or export a video to keep the full recording
              time.
            </p>
          )}
          {media.file && media.extension && (
            <>
              <p>The original includes all footage and sound, even masked or cut sections.</p>
              <button
                className="action"
                onClick={() => download(media.file!, p.name + ' original', media.extension!)}
              >
                Download original
              </button>
            </>
          )}
          {media.audio && (
            <button className="action" onClick={() => ed.commit({ ...p, muted: !p.muted })}>
              {p.muted ? <VolumeX /> : <Volume2 />}
              {p.muted ? 'Unmute' : 'Mute'} preview and export
            </button>
          )}
        </div>
      ) : (
        <Effects ed={ed} kind={panel} />
      )}
    </aside>
  )
}
