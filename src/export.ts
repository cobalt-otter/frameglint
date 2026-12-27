import { canvas } from './art'
import { dimensions, duration, FPS, sourceAt, type Project } from './model'
import { audioSlice, sourceFrames, type Media } from './media'
import { renderer } from './render'

export async function poster(p: Project, media: Media, at: number) {
  const { width, height } = dimensions(p.frame.ratio, p.resolution)
  const surface = canvas(width, height),
    f = sourceAt(p, at)
  await document.fonts.ready
  for await (const frame of media.sequence([f])) {
    renderer(surface)(p, f, frame)
    break
  }
  return new Promise<Blob>((resolve, reject) =>
    surface.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed.')))),
  )
}
export async function video(p: Project, media: Media, signal: AbortSignal, progress: (n: number) => void) {
  if (!window.VideoEncoder)
    throw new Error(
      'WebCodecs encoding is unavailable. Use desktop Chromium on HTTPS or localhost, or save a PNG.',
    )
  const {
    Output,
    WebMOutputFormat,
    BufferTarget,
    CanvasSource,
    AudioBufferSource,
    canEncodeAudio,
    getFirstEncodableVideoCodec,
    QUALITY_HIGH,
  } = await import('mediabunny')
  const { width, height } = dimensions(p.frame.ratio, p.resolution)
  const surface = canvas(width, height),
    draw = renderer(surface)
  const codec = await getFirstEncodableVideoCodec(['vp9', 'vp8'], { width, height, frameRate: FPS })
  if (!codec)
    throw new Error('VP9 and VP8 are unavailable at this size. Try a lower resolution or desktop Chromium.')
  const sound = p.muted ? undefined : media.audio
  if (
    sound &&
    !(await canEncodeAudio('opus', {
      sampleRate: sound.sampleRate,
      numberOfChannels: sound.numberOfChannels,
    }))
  )
    throw new Error('Opus encoding unavailable. Mute audio to export a silent video or use desktop Chromium.')
  const output = new Output({ format: new WebMOutputFormat(), target: new BufferTarget() })
  const frames = new CanvasSource(surface, { codec, bitrate: QUALITY_HIGH, keyFrameInterval: 1 })
  const audio = sound ? new AudioBufferSource({ codec: 'opus', bitrate: 128000 }) : null
  output.addVideoTrack(frames, { frameRate: FPS })
  if (audio) output.addAudioTrack(audio)
  await document.fonts.ready
  const total = duration(p)
  try {
    await output.start()
    let i = 0
    for await (const source of media.sequence(sourceFrames(p))) {
      signal.throwIfAborted()
      draw(p, sourceAt(p, i), source)
      await frames.add(i / FPS, 1 / FPS)
      if (audio && sound && i % 15 === 0) await audio.add(audioSlice(sound, p, i, Math.min(15, total - i)))
      i++
      if (i % 5 === 0 || i === total) progress(i)
    }
    if (i !== total) throw new Error('Incomplete video. Check the source recording.')
    signal.throwIfAborted()
    await output.finalize()
    signal.throwIfAborted()
    return new Blob([output.target.buffer!], { type: 'video/webm' })
  } catch (e) {
    if (output.state === 'started') await output.cancel()
    throw e
  }
}
