import {
  FPS,
  MAX_FRAMES,
  SAMPLE_FRAMES,
  clamp,
  countFrames,
  mediaBounds,
  sampleTime,
  sourceAt,
  type Project,
} from './model'
import { captureFrames, type CaptureTiming } from './project'
import { orbit } from './sample'
import type { InputAudioTrack } from 'mediabunny'

export type Surface = HTMLCanvasElement | OffscreenCanvas
export interface Media {
  frames: number
  aspect: number
  file?: Blob
  capture?: CaptureTiming
  audio?: AudioBuffer
  audioWarning?: string
  extension?: string
  pictureFrames?: number
  sequence: (frames: Iterable<number>) => AsyncGenerator<Surface, void>
  dispose: () => void
}
export function demo(): Media {
  return {
    frames: SAMPLE_FRAMES,
    aspect: 1440 / 820,
    dispose() {},
    async *sequence(frames) {
      const draw = orbit()
      for (const f of frames) yield draw(f)
    },
  }
}
export function* range(start: number, end: number) {
  for (let i = start; i < end; i++) yield i
}
export function* sourceFrames(p: Project) {
  for (const s of p.segments) yield* range(s.start, s.end)
}

async function decodeAudio(track: InputAudioTrack, start: number, frames: number) {
  const { AudioBufferSink } = await import('mediabunny')
  const channels = await track.getNumberOfChannels(),
    rate = await track.getSampleRate()
  if (channels > 2 || rate > 96000 || !(await track.canDecode())) throw new Error('Unsupported audio.')
  const decoded = new AudioBuffer({
    numberOfChannels: channels,
    length: Math.ceil((frames * rate) / FPS),
    sampleRate: rate,
  })
  const sink = new AudioBufferSink(track)
  let hasSamples = false
  for await (const { buffer, timestamp } of sink.buffers(undefined, start + frames / FPS)) {
    const offset = Math.round((timestamp - start) * rate)
    if (offset >= decoded.length || offset + buffer.length <= 0) continue
    if (buffer.sampleRate !== rate || buffer.numberOfChannels !== channels)
      throw new Error('Audio format changed.')
    hasSamples = true
    for (let i = 0; i < channels; i++) {
      const data = buffer.getChannelData(i).subarray(Math.max(0, -offset), decoded.length - offset)
      decoded.getChannelData(i).set(data, Math.max(0, offset))
    }
  }
  if (!hasSamples) throw new Error('No audio samples decoded.')
  if (rate === 48000) return decoded
  const ctx = new OfflineAudioContext(channels, frames * 1600, 48000)
  const source = ctx.createBufferSource()
  source.buffer = decoded
  source.connect(ctx.destination)
  source.start()
  return ctx.startRendering()
}
const silentWarning =
  'Unsupported audio track. Preview and video exports will be silent. Download the original in Audio to keep the sound.'

export async function openVideo(
  file: Blob,
  timing?: { elapsedMs: number; encodedFrames?: number },
): Promise<Media> {
  if (!window.VideoDecoder)
    throw new Error(
      'This browser lacks WebCodecs video decoding. Try a current desktop Chromium browser on HTTPS or localhost.',
    )
  const { Input, BlobSource, CanvasSink, EncodedPacketSink, MP4, QTFF, WEBM, MATROSKA } =
    await import('mediabunny')
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, WEBM, MATROSKA] })
  try {
    const video = await input.getPrimaryVideoTrack()
    if (!video || !(await video.canDecode()))
      throw new Error('Cannot decode this video. Try a WebM or MP4 supported by your browser.')
    const pictureStart = await video.getFirstTimestampOrNull()
    if (pictureStart === null) throw new Error('No video frames in this file.')
    const pictureEnd = await video.computeDuration()
    let track: InputAudioTrack | null = null
    let audioTimes: { start: number; end: number } | undefined
    let audioWarning: string | undefined
    try {
      track = await input.getPrimaryAudioTrack()
      if (track) {
        const start = await track.getFirstTimestampOrNull()
        const end = await track.computeDuration()
        if (start === null || !Number.isFinite(start) || !Number.isFinite(end) || end <= start)
          throw new Error('Invalid audio timing.')
        audioTimes = { start, end }
      }
    } catch {
      track = null
      audioWarning = silentWarning
    }
    const { start, frames: encodedFrames } = mediaBounds(pictureStart, pictureEnd, audioTimes)
    if (timing?.encodedFrames !== undefined && timing.encodedFrames !== encodedFrames) {
      throw new Error('The recording length differs from the saved source. Check the project file.')
    }
    const capture = timing ? { elapsedMs: timing.elapsedMs, encodedFrames } : undefined
    const frames = capture ? captureFrames(capture) : encodedFrames
    if (frames > MAX_FRAMES) throw new Error('Choose a video up to ten minutes, including audio.')
    const last = await new EncodedPacketSink(video).getPacket(Infinity, { metadataOnly: true })
    if (!last) throw new Error('No final video packet in this file.')
    const format = await input.getFormat()
    const width = await video.getDisplayWidth(),
      height = await video.getDisplayHeight()
    if (!width || !height || width * height > 4096 * 2304) throw new Error('Choose footage up to 4K.')
    const result: Media = {
      file,
      capture,
      extension: format === MP4 ? 'mp4' : format === QTFF ? 'mov' : format === WEBM ? 'webm' : 'mkv',
      audioWarning,
      pictureFrames: countFrames(pictureEnd - pictureStart),
      frames,
      aspect: width / height,
      dispose() {
        input.dispose()
      },
      async *sequence(indices) {
        const sink = new CanvasSink(video, { poolSize: 2 })
        // Request each held image once. Long stationary recordings can have
        // thousands of output frames after the final encoded video packet.
        const times: number[] = [],
          counts: number[] = []
        for (const f of indices) {
          // A final update may arrive between the last 30 fps tick and
          // Stop. Show it on the final source frame without adding a tick
          // to an ordinary import or changing a clip trimmed before the end.
          const finalUpdate = f === frames - 1 && (capture !== undefined || last.duration === 0)
          const time = start + sampleTime(f)
          const t = clamp(finalUpdate ? Math.max(time, last.timestamp) : time, pictureStart, pictureEnd)
          if (t === times.at(-1)) counts[counts.length - 1]++
          else {
            times.push(t)
            counts.push(1)
          }
        }
        let i = 0
        for await (const frame of sink.canvasesAtTimestamps(times)) {
          if (!frame) throw new Error('No video frame at the requested timestamp.')
          const count = counts[i++]
          for (let n = 0; n < count; n++) yield frame.canvas
        }
      },
    }
    // Reject bad media before replacing the current document.
    for await (const first of result.sequence([0])) {
      result.aspect = first.width / first.height
      break
    }
    try {
      if (track) result.audio = await decodeAudio(track, start, frames)
    } catch {
      result.audioWarning = silentWarning
    }
    return result
  } catch (error) {
    input.dispose()
    throw error
  }
}

// A single preview consumer. Adjacent steps reuse the decoder. Distant seeks begin a new sequence.
export class PreviewReader {
  private stream?: ReturnType<Media['sequence']>
  private last = -1
  private image?: Surface
  private media: Media
  constructor(media: Media) {
    this.media = media
  }
  async get(frame: number) {
    if (this.last === frame && this.image) return this.image
    if (!this.stream || frame < this.last || frame > this.last + 6) {
      await this.close()
      this.stream = this.media.sequence(range(frame, this.media.frames))
      this.last = frame - 1
    }
    while (this.last < frame) {
      const result = await this.stream.next()
      if (result.done) throw new Error('Video ended early.')
      this.image = result.value
      this.last++
    }
    return this.image!
  }
  async close() {
    await this.stream?.return()
    this.stream = undefined
    this.last = -1
    this.image = undefined
  }
}
export function audioSlice(data: AudioBuffer, p: Project, from: number, count: number) {
  const samples = data.sampleRate / FPS
  const result = new AudioBuffer({
    numberOfChannels: data.numberOfChannels,
    sampleRate: data.sampleRate,
    length: count * samples,
  })
  for (let i = 0; i < count; i++) {
    const offset = sourceAt(p, from + i) * samples
    for (let ch = 0; ch < data.numberOfChannels; ch++) {
      result.getChannelData(ch).set(data.getChannelData(ch).subarray(offset, offset + samples), i * samples)
    }
  }
  return result
}
