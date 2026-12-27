// Capture ownership lasts through the final dataavailable/stop events. The
// stream's live track list can change, so retain every originally granted track.
type Events = {
  stopping: () => void
  elapsed: (seconds: number) => void
  complete: (file: File, elapsedMs: number, problem?: string) => void
  empty: (reason: string) => void
}

export function startRecording(stream: MediaStream, events: Events) {
  const original = stream.getTracks()
  const video = stream.getVideoTracks()[0]
  const parts: Blob[] = []
  let problem: string | undefined
  let timer: number | undefined
  let disposed = false
  function release() {
    window.clearInterval(timer)
    for (const track of new Set([...original, ...stream.getTracks()])) track.stop()
  }
  try {
    if (!video || video.readyState === 'ended') throw new Error('The shared source is no longer available.')
    const mimeType = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4',
    ].find((m) => MediaRecorder.isTypeSupported(m))
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 10_000_000 })
    const start = performance.now()
    // Freeze the clock at the first stop signal, before the encoder drains.
    let elapsedMs: number | undefined
    function freezeDuration() {
      return (elapsedMs ??= Math.max(1, Math.round(performance.now() - start)))
    }
    function stop(reason?: string) {
      freezeDuration()
      if (reason) problem ??= reason
      if (recorder.state !== 'inactive') {
        if (!disposed) events.stopping()
        recorder.stop()
      }
      release()
    }
    const ended = () => stop()
    video.addEventListener('ended', ended, { once: true })
    recorder.ondataavailable = (e) => {
      if (!disposed && e.data.size) parts.push(e.data)
    }
    recorder.onerror = () => {
      freezeDuration()
      problem = 'Recording stopped unexpectedly. The recovered file may be incomplete.'
      if (!disposed) events.stopping()
      // Browser errors are followed by a final chunk and stop. Keep listening.
      release()
    }
    recorder.onstop = () => {
      video.removeEventListener('ended', ended)
      release()
      if (disposed) return
      if (!parts.length) {
        events.empty('No recording data was received. Please try another take.')
        return
      }
      const type = parts[0].type || recorder.mimeType || mimeType || 'video/webm'
      const file = new File(parts, 'Screen recording.' + (type.startsWith('video/mp4') ? 'mp4' : 'webm'), {
        type,
      })
      events.complete(file, freezeDuration(), problem)
    }
    recorder.start(1000)
    timer = window.setInterval(() => {
      const seconds = (performance.now() - start) / 1000
      events.elapsed(seconds)
      if (seconds >= 595) stop()
    }, 200)
    return {
      stop,
      dispose() {
        disposed = true
        stop()
      },
    }
  } catch (error) {
    release()
    throw error
  }
}
