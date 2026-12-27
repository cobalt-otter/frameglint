import { test as base, expect, type Page, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { BlobSource, EncodedPacketSink, Input, WEBM } from 'mediabunny'
import { camera, layout, sample, toScreen } from '../src/model.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const click = (page: Page, name: string) => button(page, name).click()
const position = (page: Page) => page.getByRole('slider', { name: 'Playhead' })
const preview = (page: Page) => page.locator('.screen canvas')
export { expect }
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.addInitScript(() => {
      // Even a regression must not open a real system picker.
      for (const method of ['getDisplayMedia', 'getUserMedia'])
        if (navigator.mediaDevices)
          Object.defineProperty(navigator.mediaDevices, method, {
            configurable: true,
            value: async () => {
              console.error('Unexpected screen capture request')
              throw new Error('Unexpected capture')
            },
          })
      window.addEventListener('securitypolicyviolation', (event) =>
        console.error('CSP violation: ' + event.violatedDirective),
      )
    })
    page.on('request', (req) => {
      if (!/^(http:\/\/127\.0\.0\.1:4389\/frameglint\/|blob:|data:)/.test(req.url())) errors.push(req.url())
    })
    await page.goto('./')
    await expect(preview(page)).toBeVisible()
    await use(page)
    expect(errors).toEqual([])
  },
})
async function seek(page: Page, frame: number) {
  const box = (await position(page).boundingBox())!
  const total = Number(await position(page).getAttribute('aria-valuemax')) + 1
  await page.mouse.click(box.x + (box.width * frame) / total + 0.3, box.y + box.height / 2)
  await expect(position(page)).toHaveAttribute('aria-valuenow', String(frame))
}
async function receive(page: Page, action: string) {
  const waiting = page.waitForEvent('download')
  await click(page, action)
  return waiting
}
async function openFile(page: Page, file: Download) {
  await click(page, 'Import')
  await page.getByLabel('Open local file').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: await readFile(await file.path()),
  })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
}
async function render(page: Page, poster = false) {
  await click(page, 'Export')
  await click(page, '960 × 540')
  if (poster) await click(page, 'PNG poster')
  const file = await receive(page, poster ? 'Export PNG' : 'Export WebM')
  await click(page, 'Close')
  return file
}
// Hand a downloaded file to Chromium's native media element for independent decoding.
async function attach(page: Page, file: Download) {
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.hidden = true
    input.id = 'decoder'
    document.querySelector('#decoder')?.remove()
    document.body.append(input)
  })
  await page.locator('#decoder').setInputFiles(await file.path())
}
function probes(src: number, width: number, height: number, output = src) {
  const p = sample(),
    view = camera(p.effects, src),
    rect = layout(p.frame, width, height, 1440 / 820)
  const points = [
    { x: 0.46, y: 0.35 },
    { x: 0.55, y: 0.37 },
    { x: 0.64, y: 0.4 },
  ].map((pt) => toScreen(pt, rect, view))
  return { output, src, points }
}
async function samplePixels(page: Page, src: number) {
  const { points } = probes(src, 1280, 720)
  return preview(page).evaluate((el, points) => {
    const ctx = (el as HTMLCanvasElement).getContext('2d')!
    return points.map(({ x, y }) => Math.max(...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)))
  }, points)
}
async function verifyDecoded(page: Page, file: Download, frames: number[], start = 171, end = 315) {
  await attach(page, file)
  const checks = frames
    .map((src, out) => probes(src, 960, 540, out))
    .filter(({ src }) => src >= start - 1 && src <= end)
  const result = await page.evaluate(
    async ({ checks, start, end }) => {
      const blob = document.querySelector<HTMLInputElement>('#decoder')!.files![0]
      const video = document.createElement('video')
      video.muted = true
      const loaded = new Promise<void>((ok, fail) => {
        video.onloadeddata = () => ok()
        video.onerror = fail
      })
      video.src = URL.createObjectURL(blob)
      await loaded
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      const errors: number[] = []
      for (const { output, src, points } of checks) {
        const sought = new Promise<void>((ok, fail) => {
          video.onseeked = () => ok()
          video.onerror = fail
        })
        video.currentTime = (output + 0.4) / 30
        await sought
        ctx.drawImage(video, 0, 0)
        const colors = points.map(({ x, y }) => Math.max(...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)))
        if (src >= start && src < end ? colors.some((n) => n > 48) : colors.every((n) => n < 150))
          errors.push(src)
      }
      URL.revokeObjectURL(video.src)
      return { errors, width: canvas.width, height: canvas.height, duration: video.duration }
    },
    { checks, start, end },
  )
  expect(result.errors).toEqual([])
  expect([result.width, result.height]).toEqual([960, 540])
  expect(result.duration).toBeCloseTo(frames.length / 30, 2)
  const input = new Input({
    source: new BlobSource(new Blob([await readFile(await file.path())])),
    formats: [WEBM],
  })
  const track = (await input.getPrimaryVideoTrack())!
  const sink = new EncodedPacketSink(track)
  let n = 0
  for await (const packet of sink.packets()) {
    expect(Math.abs(packet.timestamp - n / 30)).toBeLessThan(0.00051)
    n++
  }
  expect(n).toBe(frames.length)
  input.dispose()
}

export {
  button,
  click,
  position,
  preview,
  seek,
  receive,
  openFile,
  render,
  attach,
  probes,
  samplePixels,
  verifyDecoded,
}
