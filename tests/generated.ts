import type { Page } from '@playwright/test'

// Only replace the browser picker. Exercise real MediaRecorder, Web Audio,
// track removal, and asynchronous delivery of the last recording chunk.
export async function syntheticPicker(page: Page, mode: 'motion' | 'still' | 'pending' = 'motion') {
  return page.evaluateHandle((mode) => {
    let resolve!: () => void
    const pending = new Promise<void>((ok) => {
      resolve = ok
    })
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const context = canvas.getContext('2d', { alpha: false })!
    const stream = canvas.captureStream(30)
    const video = stream.getVideoTracks()[0]
    const audio = new AudioContext({ sampleRate: 48000 })
    const dest = audio.createMediaStreamDestination(),
      tone = audio.createOscillator()
    const sound = dest.stream.getAudioTracks()[0]
    stream.addTrack(sound)
    tone.connect(dest)
    let timer: number
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: async () => {
        await audio.resume()
        tone.start()
        let draws = 0
        timer = window.setInterval(() => {
          context.fillStyle = draws++ < 2 ? '#f24f1f' : '#1ba484'
          context.fillRect(0, 0, 320, 180)
          if (mode === 'still' && draws === 5) clearInterval(timer)
        }, 30)
        if (mode === 'pending') await pending
        return stream
      },
    })
    return {
      approve: resolve,
      detach: () => stream.removeTrack(video),
      states: () => [video.readyState, sound.readyState],
      dispose: () => {
        clearInterval(timer)
        video.stop()
        sound.stop()
        return audio.close()
      },
    }
  }, mode)
}

export function guarded(page: Page) {
  return page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
}
