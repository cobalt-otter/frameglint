import type { Page, Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import {
  BlobSource,
  BufferTarget,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Output,
  WEBM,
  WebMOutputFormat,
} from 'mediabunny'
import { newProject } from '../src/model.ts'
import { bundle, unpack } from '../src/project.ts'
import {
  test,
  expect,
  button,
  click,
  position,
  preview,
  seek,
  receive,
  render,
  attach,
  openFile,
} from './helpers'

async function frameCount(page: Page) {
  return Number(await position(page).getAttribute('aria-valuemax')) + 1
}
async function previewColor(page: Page) {
  await expect(preview(page)).toBeVisible()
  return preview(page).evaluate((el) =>
    Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(640, 360, 1, 1).data),
  )
}
function red(rgb: number[]) {
  expect(rgb[0]).toBeGreaterThan(180)
  expect(rgb[1]).toBeLessThan(95)
}
async function movieColors(page: Page, file: Download, frames: number[]) {
  await attach(page, file)
  return page.evaluate(async (frames) => {
    const clip = document.createElement('video')
    const ready = new Promise<void>((ok, fail) => {
      clip.onloadeddata = () => ok()
      clip.onerror = fail
    })
    clip.src = URL.createObjectURL(document.querySelector<HTMLInputElement>('#decoder')!.files![0])
    await ready
    const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const colors = []
    for (const frame of frames) {
      const seeked = new Promise<void>((ok, fail) => {
        clip.onseeked = () => ok()
        clip.onerror = fail
      })
      clip.currentTime = (frame + 0.35) / 30
      await seeked
      c.drawImage(clip, 0, 0, 300, 150)
      colors.push(Array.from(c.getImageData(150, 75, 1, 1).data))
    }
    URL.revokeObjectURL(clip.src)
    return { duration: clip.duration, colors }
  }, frames)
}

// No real picker or input devices. The canvas publishes only five pictures,
// finishing in red, then remains still while capture is deliberately left on.
async function silentRecording(page: Page, ms: number, browserStop = false) {
  const handle = await page.evaluateHandle(() => {
    let started = 0
    const surface = document.createElement('canvas')
    surface.width = 320
    surface.height = 180
    const c = surface.getContext('2d', { alpha: false })!
    const stream = surface.captureStream(0)
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: async () => {
        started = performance.now()
        let count = 0
        const interval = setInterval(() => {
          count++
          c.fillStyle = count === 5 ? '#ec3422' : '#15b642'
          c.fillRect(0, 0, 320, 180)
          track.requestFrame()
          if (count === 5) clearInterval(interval)
        }, 40)
        return stream
      },
    })
    return {
      stop: (browserStop: boolean) => {
        const elapsed = performance.now() - started
        if (browserStop) track.dispatchEvent(new Event('ended'))
        else document.querySelector<HTMLButtonElement>('dialog button.danger')!.click()
        return elapsed
      },
    }
  })
  await click(page, 'Record')
  await page.getByRole('checkbox').uncheck()
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(ms)
  const elapsed = await handle.evaluate((capture, stop) => capture.stop(stop), browserStop)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  return elapsed
}
test('silent sparse capture holds red until Stop, survives project restore and exports the full take', async ({
  page,
}) => {
  const elapsed = await silentRecording(page, 2400)
  const frames = await frameCount(page)
  await click(page, 'Save project')
  const saved = await receive(page, 'Download project')
  const { file: raw } = await unpack(new Blob([await readFile(await saved.path())]))
  const input = new Input({ source: new BlobSource(raw!), formats: [WEBM] })
  const picture = (await input.getPrimaryVideoTrack())!
  const seconds = (await picture.computeDuration()) - (await picture.getFirstTimestamp())
  expect(seconds).toBeLessThan(0.65)
  expect(await input.getPrimaryAudioTrack()).toBeNull()
  input.dispose()
  expect.soft(Math.abs(frames - (elapsed * 30) / 1000)).toBeLessThan(1.2)
  await openFile(page, saved)
  expect(await frameCount(page)).toBe(frames)
  await page.keyboard.press('End')
  await expect(position(page)).toHaveAttribute('aria-valuenow', String(frames - 1))
  red(await previewColor(page))
  const video = await render(page)
  const { duration, colors } = await movieColors(page, video, [1, 30, 60, frames - 1])
  expect(Math.abs(duration - elapsed / 1000)).toBeLessThan(0.045)
  expect(colors[0][1]).toBeGreaterThan(130)
  colors.slice(1).forEach(red)
  await openFile(page, video)
  expect(await frameCount(page)).toBe(frames)
  // A raw file is still byte-for-byte the browser's recording. Importing
  // those bytes alone cannot inherit elapsed timing from a prior document.
  await openFile(page, saved)
  await click(page, 'Audio')
  const original = await receive(page, 'Download original')
  expect(await readFile(await original.path())).toEqual(Buffer.from(await raw!.arrayBuffer()))
  await openFile(page, original)
  expect(await frameCount(page)).toBe(Math.max(1, Math.ceil((seconds - 0.0005) * 30)))
})
test('browser stop preserves stationary duration, edits, and raw timing across two saves', async ({
  page,
}) => {
  const elapsed = await silentRecording(page, 1050, true)
  const total = await frameCount(page)
  expect(Math.abs(total - (elapsed * 30) / 1000)).toBeLessThan(1.2)
  await seek(page, 11)
  await click(page, 'Split')
  await click(page, 'Delete selection')
  expect(await frameCount(page)).toBe(11)
  for (let i = 0; i < 2; i++) {
    await click(page, 'Save project')
    const file = await receive(page, 'Download project')
    await openFile(page, file)
    expect(await frameCount(page)).toBe(11)
  }
  await click(page, 'Clip')
  await click(page, 'Restore all footage')
  expect(await frameCount(page)).toBe(total)
  await seek(page, total - 1)
  red(await previewColor(page))
})

// Build a tiny WebM whose red last packet starts between two 30 fps ticks,
// independently of headless timing. The green frame at time zero lasts 144 ms.
async function latePicture(page: Page) {
  const data = await page.evaluate(async () => {
    const surface = document.createElement('canvas')
    surface.width = 320
    surface.height = 180
    const ctx = surface.getContext('2d', { alpha: false })!
    const chunks: number[][] = []
    let error: Error | undefined
    const enc = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength)
        chunk.copyTo(data)
        chunks.push(Array.from(data))
      },
      error: (e) => {
        error = e
      },
    })
    enc.configure({ codec: 'vp8', width: 320, height: 180, bitrate: 500000, framerate: 30 })
    for (const [i, color] of ['#15b642', '#ec3422'].entries()) {
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 320, 180)
      const frame = new VideoFrame(surface, { timestamp: i * 144000 })
      enc.encode(frame, { keyFrame: true })
      frame.close()
    }
    await enc.flush()
    enc.close()
    if (error) throw error
    return chunks
  })
  const target = new BufferTarget(),
    output = new Output({ format: new WebMOutputFormat(), target })
  const source = new EncodedVideoPacketSource('vp8')
  output.addVideoTrack(source)
  await output.start()
  for (const [i, chunk] of data.entries()) {
    await source.add(new EncodedPacket(Uint8Array.from(chunk), 'key', i * 0.144, i ? 0 : 0.144), {
      decoderConfig: { codec: 'vp8', codedWidth: 320, codedHeight: 180 },
    })
  }
  await output.finalize()
  return Buffer.from(target.buffer!)
}
test('a zero-duration late packet is visible in the final output frame without growing an imported WebM', async ({
  page,
}) => {
  const bytes = await latePicture(page)
  const input = new Input({ source: new BlobSource(new Blob([bytes])), formats: [WEBM] })
  const track = (await input.getPrimaryVideoTrack())!
  const last = await new EncodedPacketSink(track).getPacket(Infinity)
  expect([last!.timestamp, last!.duration]).toEqual([0.144, 0])
  input.dispose()
  await click(page, 'Import')
  await page
    .getByLabel('Open local file')
    .setInputFiles({ buffer: bytes, name: 'late.webm', mimeType: 'video/webm' })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await frameCount(page)).toBe(5)
  await seek(page, 4)
  red(await previewColor(page))
  const file = await render(page)
  const { duration, colors } = await movieColors(page, file, [0, 3, 4])
  expect(duration).toBeCloseTo(5 / 30, 2)
  expect(colors[0][1]).toBeGreaterThan(130)
  expect(colors[1][1]).toBeGreaterThan(130)
  red(colors[2])
})

test('saved capture timing cannot override an inconsistent underlying recording length', async ({ page }) => {
  const bytes = await latePicture(page)
  const inconsistent = bundle(newProject(73, 'Bad timing'), new Blob([bytes]), {
    elapsedMs: 2408,
    encodedFrames: 4,
  })
  await click(page, '4:3')
  await click(page, 'Import')
  await page.getByLabel('Open local file').setInputFiles({
    name: 'inconsistent.frameglint',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await inconsistent.arrayBuffer()),
  })
  await expect(page.getByRole('alert')).toContainText('length differs')
  await expect(page.getByLabel('Project name')).toHaveValue('Orbit walkthrough')
  await expect(button(page, '4:3')).toHaveAttribute('aria-pressed', 'true')
})
