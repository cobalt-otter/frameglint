import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  active,
  camera,
  clamp,
  countFrames,
  dimensions,
  duration,
  layout,
  mediaBounds,
  newProject,
  outputAt,
  projectSchema,
  remove,
  retime,
  sample,
  sampleTime,
  sourceAt,
  split,
  timecode,
  toScreen,
  toSource,
  trim,
  type Effect,
} from '../src/model.ts'
import { bundle, unpack } from '../src/project.ts'

test('split uses an exclusive out, ripple-delete removes exactly the middle range', () => {
  const original = newProject(150, 'Test')
  const pieces = split(split(original, 30), 90)
  assert.deepEqual(
    pieces.segments.map((s) => [s.start, s.end]),
    [
      [0, 30],
      [30, 90],
      [90, 150],
    ],
  )
  assert.equal(split(pieces, 90), pieces)
  assert.equal(split(pieces, 0), pieces)
  const p = remove(pieces, pieces.segments[1].id)
  assert.equal(duration(p), 90)
  assert.deepEqual(
    [0, 29, 30, 89, 90].map((f) => sourceAt(p, f)),
    [0, 29, 90, 149, 149],
  )
  assert.deepEqual(
    [0, 29, 30, 68, 89, 90, 91, 150].map((f) => outputAt(p, f)),
    [0, 29, 30, 30, 30, 30, 31, 90],
  )
  assert.equal(remove(original, 'clip'), original)
})
test('trim allows one frame and can never overlap the next or previous source range', () => {
  const p = split(newProject(10, 'Trim'), 5)
  const id = p.segments[1].id
  const q = trim(trim(p, 'clip', 'end', -1), id, 'start', -1)
  assert.deepEqual(
    q.segments.map((s) => [s.start, s.end]),
    [
      [0, 1],
      [1, 10],
    ],
  )
  assert.deepEqual(trim(q, 'clip', 'end', 10), q)
  assert.equal(trim(q, id, 'start', 18).segments[1].start, 9)
  assert.equal(trim(q, id, 'end', -1).segments[1].end, 2)
})
test('every kept frame is invertible through nonuniform cuts and trims', () => {
  let p = newProject(400, 'Inverse')
  for (let f = 1; f < 400; f += 7) p = split(p, f)
  const keep = p.segments.filter((_, i) => i % 3 === 0)
  p = { ...p, segments: keep }
  for (let i = 0; i < duration(p); i++) assert.equal(outputAt(p, sourceAt(p, i)), i)
  for (let i = 0; i < p.frames; i++)
    assert.equal(
      sourceAt(p, outputAt(p, i)) === i,
      keep.some((s) => active(s, i)),
    )
})
test('redactions follow original pixels, stay enabled through cuts and use half-open bounds', () => {
  const s = sample()
  const parts = split(split(s, 190), 237)
  const p = remove(parts, parts.segments[1].id)
  const mask = p.effects.find((e) => e.kind === 'redact')!
  assert.equal(outputAt(p, mask.end), 268)
  for (let f = 0; f < duration(p); f++) assert.equal(active(mask, sourceAt(p, f)), f >= 171 && f < 268)
  const t = retime(p, mask, 188, 192)
  assert.deepEqual([t.start, t.end], [188, 239])
  assert.equal(retime(p, mask, 0, 190).end, 190)
  assert.equal(retime(p, mask, 190, 191).start, 237)
})
test('camera easing and clamping never expose pixels beyond the source', () => {
  const z: Effect = { kind: 'zoom', id: 'z', x: 1, y: 0, scale: 4, ease: 12, start: 5, end: 105 }
  assert.equal(camera([z], 5).scale, 1)
  assert.equal(camera([z], 11).scale, 2.5)
  assert.equal(camera([z], 17).scale, 4)
  assert.equal(camera([z], 104).scale, 1)
  assert.equal(camera([z], 105).scale, 1)
  for (let f = 0; f < 120; f++) {
    const view = camera([z], f)
    assert.ok(view.x >= 0 && view.x + 1 / view.scale <= 1.0000001)
    assert.equal(view.y, 0)
  }
  assert.equal(camera([{ ...z, start: 0, end: 1 }], 0).scale, 4)
})
test('projection and targeting agree on corners under zoom for every aspect ratio', () => {
  const p = sample()
  for (const ratio of ['16:9', '4:3', '1:1', '4:5', '9:16'] as const) {
    const { width, height } = dimensions(ratio, 540)
    assert.equal((width % 2) + (height % 2), 0)
    assert.equal(Math.min(width, height), 540)
    const rect = layout(p.frame, width, height, 1.7)
    assert.ok(rect.y - rect.bar > 0 && rect.y + rect.h < height)
    for (let f = 0; f < 360; f++) {
      const view = camera(p.effects, f)
      for (const point of [
        { x: 0.454, y: 0.344 },
        { x: 0.646, y: 0.407 },
        { x: 0.51, y: 0.48 },
      ]) {
        const screen = toScreen(point, rect, view)
        const real = toSource(screen, rect, view)
        assert.ok(Math.abs(point.x - real.x) + Math.abs(point.y - real.y) < 1e-10)
      }
    }
  }
})
test('WebM millisecond rounding never drops or duplicates a 30 fps frame', () => {
  for (let f = 1; f <= 18000; f++) {
    const actual = Math.round((f * 1000) / 30) / 1000
    assert.ok(actual <= sampleTime(f) && sampleTime(f - 1) < actual)
    assert.equal(countFrames(actual), f)
  }
  assert.equal(timecode(1829), '01:00:29')
  assert.equal(clamp(8, 0, 5), 5)
})
test('self-contained project round-trip includes original bytes, unicode and masks', async () => {
  const sampleProject = sample()
  assert.deepEqual(await unpack(bundle(sampleProject)), { project: sampleProject, file: undefined })
  const project = { ...sampleProject, name: '试用 🎬' }
  const file = new Blob([new Uint8Array([0, 1, 250, 255])])
  const bytes = bundle(project, file)
  const restored = await unpack(bytes)
  assert.deepEqual(restored.project, project)
  assert.deepEqual(await restored.file!.arrayBuffer(), await file.arrayBuffer())
  await assert.rejects(unpack(bytes.slice(0, -1)))
  await assert.rejects(unpack(new Blob(['wrong header'])))
})
test('reject malformed ranges, unknown formats, unsafe sizes and invalid colors', () => {
  const p = sample()
  for (const delta of [
    { version: 2 },
    { frames: Infinity },
    { frames: 18001 },
    { segments: [] },
    { segments: [...p.segments, { id: 's', start: 2, end: 8 }] },
    { effects: [{ ...p.effects[0], start: 4, end: 4 }] },
    { effects: [{ ...p.effects[4], w: 1 }] },
    { effects: [p.effects[1], p.effects[1]] },
    { frame: { ...p.frame, color: 'url(https://invalid.example/)' } },
    { resolution: 999999 },
  ])
    assert.equal(projectSchema.safeParse({ ...p, ...delta }).success, false)
})

test('retiming preserves mask edges hidden by head and tail trims, including pinned moves', () => {
  const original = sample()
  const mask = original.effects.find((e) => e.kind === 'redact')!
  const head = trim(original, 'clip', 'start', 200)
  const tail = trim(original, 'clip', 'end', 240)
  assert.equal(retime(head, mask, -10, 115), mask)
  assert.equal(retime(tail, mask, 171, 250), mask)
  assert.deepEqual(retime(head, mask, 0, 109), { ...mask, end: 309 })
  assert.deepEqual(retime(tail, mask, 191, 240), { ...mask, start: 191 })
  assert.deepEqual(retime(head, mask, 3, 118), { ...mask, start: 203, end: 318 })
})

test('editing only one endpoint leaves the opposite source edge inside a removed range', () => {
  const original = sample()
  const pieces = split(split(split(split(original, 155), 195), 292), 330)
  const p = { ...pieces, segments: [pieces.segments[0], pieces.segments[2], pieces.segments[4]] }
  const mask = p.effects.find((e) => e.kind === 'redact')!
  assert.deepEqual(retime(p, mask, 155, 247), { ...mask, end: 287 })
  assert.deepEqual(retime(p, mask, 150, 252), { ...mask, start: 150 })
  assert.equal(retime(p, mask, 155, 252), mask)
})

test('timeline keeps real audio before or after video without accumulating small codec padding', () => {
  assert.deepEqual(mediaBounds(0, 1, { start: -0.006, end: 1.013 }), { start: 0, frames: 30 })
  assert.deepEqual(mediaBounds(0.2, 0.2, { start: 0, end: 2.4 }), { start: 0, frames: 72 })
  assert.deepEqual(mediaBounds(4, 4.102, { start: 4, end: 6.407 }), { start: 4, frames: 73 })
  assert.deepEqual(mediaBounds(2, 6), { start: 2, frames: 120 })
})

test('capture timing survives a project round trip separately from the unchanged recording bytes', async () => {
  const file = new Blob([new Uint8Array([1, 2, 3, 4])])
  const project = newProject(73, 'Stationary take')
  const capture = { elapsedMs: 2408, encodedFrames: 5 }
  const restored = await unpack(bundle(project, file, capture))
  assert.deepEqual(restored.capture, capture)
  assert.deepEqual(await restored.file!.arrayBuffer(), await file.arrayBuffer())
  assert.deepEqual(restored.project, project)
})
test('reject inconsistent or unbounded capture metadata and forbid attaching it to the sample', () => {
  const file = new Blob(['test'])
  const project = newProject(73, 'Stationary take')
  for (const timing of [
    { elapsedMs: 2408, encodedFrames: 0 },
    { elapsedMs: 2408, encodedFrames: 74 },
    { elapsedMs: 600001, encodedFrames: 5 },
    { elapsedMs: 241, encodedFrames: 5 },
    { elapsedMs: 2408.1, encodedFrames: 5 },
  ])
    assert.throws(() => bundle(project, file, timing))
  assert.throws(() => bundle(sample(), undefined, { elapsedMs: 12000, encodedFrames: 5 }))
})
