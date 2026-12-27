import { z } from 'zod'
import { projectSchema, countFrames, FPS, MAX_FRAMES, type Project, SAMPLE_FRAMES } from './model.ts'

const magic = 'FRAMEGLINT/1\n'
// A recorder can stop emitting packets long before the user ends a take.
// Store its clock alongside the project, never inside the original bytes.
const captureTiming = z.object({
  elapsedMs: z
    .int()
    .min(1)
    .max((MAX_FRAMES / FPS) * 1000),
  encodedFrames: z.int().min(1).max(MAX_FRAMES),
})
export type CaptureTiming = z.infer<typeof captureTiming>
export function captureFrames(timing: CaptureTiming) {
  return Math.max(timing.encodedFrames, countFrames(timing.elapsedMs / 1000))
}
const header = z
  .object({
    project: projectSchema,
    source: z.enum(['orbit', 'video']),
    size: z.int().min(0),
    capture: captureTiming.optional(),
  })
  .refine(
    ({ capture, source, project }) =>
      !capture || (source === 'video' && captureFrames(capture) === project.frames),
    'Inconsistent capture timing',
  )
const prefixBytes = magic.length + 4
const limit = 4 * 1024 * 1024
export function bundle(project: Project, file?: Blob, capture?: CaptureTiming) {
  const meta = new TextEncoder().encode(
    JSON.stringify(
      header.parse({ project, source: file ? 'video' : 'orbit', size: file?.size ?? 0, capture }),
    ),
  )
  const length = new ArrayBuffer(4)
  new DataView(length).setUint32(0, meta.length)
  return new Blob([magic, length, meta, file ?? ''], { type: 'application/octet-stream' })
}
export async function unpack(file: Blob) {
  const prefix = await file.slice(0, prefixBytes).arrayBuffer()
  if (prefix.byteLength !== prefixBytes || new TextDecoder().decode(prefix.slice(0, magic.length)) !== magic)
    throw new Error('Not a Frameglint v1 project.')
  const n = new DataView(prefix).getUint32(magic.length),
    offset = prefixBytes + n
  if (n > limit || offset > file.size) throw new Error('Damaged project header.')
  let result
  try {
    result = header.parse(JSON.parse(await file.slice(prefixBytes, offset).text()))
  } catch {
    throw new Error('Invalid or unsupported project data.')
  }
  if (
    result.size !== file.size - offset ||
    (result.source === 'orbit' ? result.size !== 0 || result.project.frames !== SAMPLE_FRAMES : !result.size)
  )
    throw new Error('Project media is missing or incomplete.')
  return {
    project: result.project,
    file: result.source === 'video' ? file.slice(offset) : undefined,
    ...(result.capture ? { capture: result.capture } : {}),
  }
}
export function download(blob: Blob, name: string, ext: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = (name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'Frameglint') + '.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
