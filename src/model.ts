import { z } from 'zod'

// Do not probe dynamic code generation under a strict script CSP.
z.config({ jitless: true })

export const FPS = 30
export const MAX_FRAMES = FPS * 600
export const SAMPLE_FRAMES = 12 * FPS
export const ratios = ['16:9', '4:3', '1:1', '4:5', '9:16'] as const
export const palettes = [
  'Iris',
  'Ember',
  'Lagoon',
  'Aurora',
  'Rose',
  'Dusk',
  'Sand',
  'Ink',
  'Ice',
  'Custom',
] as const
export const kinds = ['zoom', 'caption', 'redact'] as const
export type Kind = (typeof kinds)[number]
export type Point = { x: number; y: number }
export type Rect = Point & { w: number; h: number }
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const unit = (v: number) => clamp(v, 0, 1)
export const smooth = (v: number) => unit(v) ** 2 * (3 - 2 * unit(v))

const frameNumber = z.int().min(0).max(MAX_FRAMES)
const norm = z.number().min(0).max(1)
const span = z.object({ id: z.string().min(1).max(80), start: frameNumber, end: frameNumber })
const effectSchema = z.discriminatedUnion('kind', [
  span.extend({
    kind: z.literal('zoom'),
    x: norm,
    y: norm,
    scale: z.number().min(1.1).max(4),
    ease: z.int().min(0).max(45),
  }),
  span.extend({
    kind: z.literal('caption'),
    text: z.string().max(160),
    position: z.enum(['Top', 'Center', 'Bottom']),
    size: z.int().min(2).max(6),
    style: z.enum(['Dark', 'Light', 'Lime']),
  }),
  span.extend({ kind: z.literal('redact'), x: norm, y: norm, w: norm.gt(0), h: norm.gt(0) }),
])
const frameSchema = z.object({
  ratio: z.enum(ratios),
  palette: z.enum(palettes),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  padding: z.int().min(0).max(30),
  radius: z.int().min(0).max(40),
  shadow: z.int().min(0).max(100),
  chrome: z.enum(['None', 'Light', 'Dark']),
})
export const projectSchema = z
  .object({
    version: z.literal(1),
    name: z.string().max(80),
    frames: frameNumber.gt(0),
    segments: z.array(span).min(1).max(MAX_FRAMES),
    effects: z.array(effectSchema).max(500),
    frame: frameSchema,
    muted: z.boolean(),
    resolution: z.union([z.literal(540), z.literal(720), z.literal(1080)]),
  })
  .refine((p) => {
    const all = [...p.segments, ...p.effects]
    return (
      new Set(all.map((e) => e.id)).size === all.length &&
      all.every((e) => e.start < e.end && e.end <= p.frames) &&
      p.segments.every((s, i) => i === 0 || s.start >= p.segments[i - 1].end) &&
      p.effects.every((e) => e.kind !== 'redact' || (e.x + e.w <= 1.000001 && e.y + e.h <= 1.000001))
    )
  }, 'Invalid project ranges')
export type Effect = z.infer<typeof effectSchema>
export type Frame = z.infer<typeof frameSchema>
export type Project = z.infer<typeof projectSchema>
export type Segment = z.infer<typeof span>
export const uid = () => crypto.getRandomValues(new Uint32Array(4)).join('-')
export function newProject(frames: number, name: string): Project {
  return {
    version: 1,
    name: name.slice(0, 80),
    frames,
    segments: [{ id: 'clip', start: 0, end: frames }],
    effects: [],
    frame: {
      ratio: '16:9',
      palette: 'Iris',
      color: '#494160',
      padding: 10,
      radius: 16,
      shadow: 55,
      chrome: 'Light',
    },
    muted: false,
    resolution: 1080,
  }
}
export function sample(): Project {
  return {
    ...newProject(SAMPLE_FRAMES, 'Orbit walkthrough'),
    effects: [
      { id: 'chart', kind: 'zoom', start: 36, end: 134, x: 0.66, y: 0.63, scale: 1.65, ease: 21 },
      { id: 'team', kind: 'zoom', start: 200, end: 311, x: 0.48, y: 0.48, scale: 1.5, ease: 22 },
      {
        id: 'first',
        kind: 'caption',
        start: 48,
        end: 124,
        text: 'Explore revenue trends',
        position: 'Bottom',
        size: 4,
        style: 'Dark',
      },
      {
        id: 'second',
        kind: 'caption',
        start: 180,
        end: 287,
        text: 'Meet your newest customers',
        position: 'Bottom',
        size: 4,
        style: 'Dark',
      },
      { id: 'mask', kind: 'redact', start: 171, end: 315, x: 0.454, y: 0.344, w: 0.192, h: 0.063 },
    ],
  }
}
export const lengthOf = (s: Segment) => s.end - s.start
export const duration = (p: Project) => p.segments.reduce((n, s) => n + lengthOf(s), 0)
export const active = (s: Segment, f: number) => s.start <= f && f < s.end
// All ranges are half-open, in source frames. Effects stay attached to the same pixels across a ripple cut.
export function sourceAt(p: Project, f: number) {
  let remaining = Math.max(0, Math.floor(f))
  for (const segment of p.segments) {
    if (remaining < lengthOf(segment)) return segment.start + remaining
    remaining -= lengthOf(segment)
  }
  return p.segments.at(-1)!.end - 1
}
// A removed gap maps to the edit point immediately after it.
export function outputAt(p: Project, source: number) {
  let out = 0
  for (const s of p.segments) {
    if (s.start >= source) break
    out += Math.min(s.end, source) - s.start
  }
  return out
}
export function segmentAt(p: Project, f: number) {
  const src = sourceAt(p, f)
  return p.segments.find((s) => active(s, src))!
}
export function split(p: Project, f: number): Project {
  const s = segmentAt(p, f),
    at = sourceAt(p, f)
  if (s.start === at) return p
  return {
    ...p,
    segments: p.segments.flatMap((seg) =>
      seg === s
        ? [
            { ...s, end: at },
            { ...s, start: at, id: uid() },
          ]
        : [seg],
    ),
  }
}
export function remove(p: Project, id: string) {
  if (p.effects.some((e) => e.id === id)) return { ...p, effects: p.effects.filter((e) => e.id !== id) }
  if (p.segments.length < 2) return p
  return { ...p, segments: p.segments.filter((s) => s.id !== id) }
}
export function trim(p: Project, id: string, edge: 'start' | 'end', value: number): Project {
  const segments = p.segments.slice(),
    i = segments.findIndex((s) => s.id === id)
  const s = segments[i]
  segments[i] =
    edge === 'start'
      ? { ...s, start: clamp(value, segments[i - 1]?.end ?? 0, s.end - 1) }
      : { ...s, end: clamp(value, s.start + 1, segments[i + 1]?.start ?? p.frames) }
  return segments[i][edge] === s[edge] ? p : { ...p, segments }
}
export function updateEffect(p: Project, edited: Effect): Project {
  if (p.effects.includes(edited)) return p
  return { ...p, effects: p.effects.map((e) => (e.id === edited.id ? edited : e)) }
}
export function retime(p: Project, e: Effect, start: number, end: number): Effect {
  const a = clamp(start, 0, duration(p) - 1),
    b = clamp(end, a + 1, duration(p))
  // Multiple source boundaries can project to the same edit point. An edge
  // that did not move must retain its exact source time, even inside a cut.
  const first = a === outputAt(p, e.start) ? e.start : sourceAt(p, a)
  const last = b === outputAt(p, e.end) ? e.end : sourceAt(p, b - 1) + 1
  return first === e.start && last === e.end ? e : { ...e, start: first, end: last }
}
export function timecode(f: number) {
  const n = Math.max(0, Math.floor(f))
  return [Math.floor(n / FPS / 60), Math.floor(n / FPS) % 60, n % FPS]
    .map((x) => String(x).padStart(2, '0'))
    .join(':')
}
export function dimensions(ratio: Frame['ratio'], shortEdge: number) {
  const [w, h] = ratio.split(':').map(Number),
    scale = shortEdge / Math.min(w, h)
  return { width: 2 * Math.round((w * scale) / 2), height: 2 * Math.round((h * scale) / 2) }
}
export function camera(effects: Effect[], f: number) {
  const z = effects.findLast((e) => e.kind === 'zoom' && active(e, f))
  if (!z || z.kind !== 'zoom') return { x: 0, y: 0, scale: 1 }
  const ramp = Math.min(z.ease, Math.floor((lengthOf(z) - 1) / 2))
  const phase = ramp ? smooth(Math.min(f - z.start, z.end - 1 - f) / ramp) : 1
  const scale = 1 + (z.scale - 1) * phase
  const travel = 1 - 1 / z.scale
  return {
    scale,
    x: (clamp(z.x - 0.5 / z.scale, 0, travel) * (1 - 1 / scale)) / travel,
    y: (clamp(z.y - 0.5 / z.scale, 0, travel) * (1 - 1 / scale)) / travel,
  }
}
export function layout(frame: Frame, width: number, height: number, aspect: number) {
  const fit = 1 - frame.padding / 50
  const chrome = frame.chrome === 'None' ? 0 : 0.038
  const w = Math.min(width * fit, (height * fit) / (1 / aspect + chrome))
  const h = w / aspect,
    bar = chrome * w
  return { x: (width - w) / 2, y: (height - h - bar) / 2 + bar, w, h, bar }
}
export function toSource(p: Point, rect: Rect, view: ReturnType<typeof camera>): Point {
  return {
    x: unit((p.x - rect.x) / (rect.w * view.scale) + view.x),
    y: unit((p.y - rect.y) / (rect.h * view.scale) + view.y),
  }
}
export function toScreen(p: Point, rect: Rect, view: ReturnType<typeof camera>): Point {
  return {
    x: rect.x + (p.x - view.x) * rect.w * view.scale,
    y: rect.y + (p.y - view.y) * rect.h * view.scale,
  }
}

// WebM commonly stores millisecond timestamps. At 30 fps, frame 2 lands at
// 0.067 s, just past 2/30. Allow half a tick when looking up a source frame.
export const sampleTime = (frame: number) => frame / FPS + 0.0005
export const countFrames = (seconds: number) => Math.max(1, Math.ceil((seconds - 0.0005) * FPS))

// Keep genuine audio-only sections. Ignore sub-frame encoder delay/padding
// so importing an exported WebM repeatedly doesn't grow its timeline.
export function mediaBounds(
  pictureStart: number,
  pictureEnd: number,
  audio?: { start: number; end: number },
) {
  const start = audio && pictureStart - audio.start > 1 / FPS ? audio.start : pictureStart
  const end = audio && audio.end - pictureEnd > 1 / FPS ? audio.end : pictureEnd
  if (!Number.isFinite(start) || !Number.isFinite(end) || pictureEnd < pictureStart)
    throw new Error('Invalid media timestamps.')
  return { start, frames: countFrames(end - start) }
}
