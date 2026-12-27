import type { Page } from '@playwright/test'
import {
  test,
  expect,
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
} from './helpers'
import { guarded, syntheticPicker } from './generated'
import { readFile } from 'node:fs/promises'
import { BlobSource, EncodedPacketSink, Input, WEBM } from 'mediabunny'
import { bundle, unpack } from '../src/project.ts'
import { newProject, timecode } from '../src/model.ts'

test('sample WebM has all 360 frames and opaque masks throughout both camera ramps', async ({ page }) => {
  const file = await render(page)
  expect(file.suggestedFilename()).toBe('Orbit walkthrough.webm')
  await verifyDecoded(
    page,
    file,
    Array.from({ length: 360 }, (_, f) => f),
  )
  await openFile(page, file)
  await expect(page.locator('.tag')).toHaveCount(0)
  await expect(position(page)).toHaveAttribute('aria-valuemax', '359')
  await seek(page, 176)
  await expect(preview(page)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
test('ripple deletion through a zoomed mask, scrubbing, pause and PNG preserve the active pixels', async ({
  page,
}) => {
  await seek(page, 191)
  await click(page, 'Split')
  await seek(page, 246)
  await click(page, 'Split')
  await click(page, 'Select clip 2')
  await click(page, 'Delete selection')
  await expect(position(page)).toHaveAttribute('aria-valuemax', '304')
  for (const out of [190, 191, 259, 260, 171, 170, 177]) {
    await seek(page, out)
    const src = out >= 191 ? out + 55 : out
    const colors = await samplePixels(page, src)
    if (src >= 171 && src < 315) expect(Math.max(...colors)).toBeLessThan(25)
    else expect(Math.max(...colors)).toBeGreaterThan(180)
  }
  await click(page, 'Play')
  await expect
    .poll(async () => Number(await position(page).getAttribute('aria-valuenow')))
    .toBeGreaterThan(190)
  await click(page, 'Pause')
  const paused = Number(await position(page).getAttribute('aria-valuenow'))
  expect(Math.max(...(await samplePixels(page, paused + 55)))).toBeLessThan(25)
  await seek(page, 192)
  const png = await render(page, true)
  await attach(page, png)
  const pixel = await page.evaluate(
    async ({ x, y }) => {
      const image = await createImageBitmap(document.querySelector<HTMLInputElement>('#decoder')!.files![0])
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return Array.from(ctx.getImageData(x, y, 1, 1).data)
    },
    probes(247, 960, 540).points[1],
  )
  expect(pixel).toEqual([16, 17, 21, 255])
  const file = await render(page)
  await verifyDecoded(
    page,
    file,
    Array.from({ length: 305 }, (_, i) => (i < 191 ? i : i + 55)),
  )
})
test('drag trim, resize, move, undo, redo, draw a mask, click a focus point, save and restore', async ({
  page,
}) => {
  const track = (await position(page).boundingBox())!
  const move = async (selector: string, frames: number) => {
    const box = (await page.locator(selector).first().boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + (frames * track.width) / 360, y, { steps: 6 })
    await page.mouse.up()
  }
  await move('.clip .grip.start', 30)
  await expect(position(page)).toHaveAttribute('aria-valuemax', '329')
  await click(page, 'Undo')
  await expect(position(page)).toHaveAttribute('aria-valuemax', '359')
  await click(page, 'Redo')
  await expect(position(page)).toHaveAttribute('aria-valuemax', '329')
  await click(page, 'Undo')
  await move('.zoom .effect .grip.end', 9)
  await expect(page.getByRole('spinbutton', { name: /End/ })).toHaveValue('143')
  await move('.zoom .effect', 12)
  await expect(page.getByRole('spinbutton', { name: /Start/ })).toHaveValue('48')
  await seek(page, 10)
  await click(page, 'Zoom')
  await click(page, 'Click to add zoom')
  const b = (await preview(page).boundingBox())!
  await page.mouse.click(b.x + b.width * 0.36, b.y + b.height * 0.55)
  await expect(page.getByRole('button', { name: /^Select zoom 3 / })).toBeAttached()
  await expect(button(page, 'Play')).toBeVisible()
  await click(page, 'Redact')
  await click(page, 'Draw new mask')
  await page.mouse.move(b.x + b.width * 0.33, b.y + b.height * 0.41)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.57, b.y + b.height * 0.6)
  await page.mouse.up()
  await expect(page.getByRole('button', { name: /^Select redact 2 / })).toBeAttached()
  await click(page, 'Add caption')
  await page.getByLabel('Caption text').fill('Hello from Frameglint')
  await click(page, 'Frame')
  await click(page, 'Lagoon background')
  await click(page, '9:16')
  await click(page, 'Save project')
  const saved = await receive(page, 'Download project')
  await click(page, '4:3')
  await openFile(page, saved)
  await expect(button(page, '9:16')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Lagoon background')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.timeline')).toContainText('Hello from Frameglint')
})
test('local capture is explicit and recorded audio survives export and project restore', async ({ page }) => {
  // Replace the picker with a generated canvas and a sine tone. Never access user media.
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: async () => {
        document.body.dataset.picked = 'yes'
        const c = document.createElement('canvas')
        c.width = 640
        c.height = 360
        const ctx = c.getContext('2d')!,
          stream = c.captureStream(30)
        const audio = new AudioContext(),
          dest = audio.createMediaStreamDestination(),
          osc = audio.createOscillator()
        osc.connect(dest)
        osc.start()
        stream.addTrack(dest.stream.getAudioTracks()[0])
        let i = 0
        const timer = setInterval(() => {
          ctx.fillStyle = i++ % 2 ? '#f49883' : '#67ccc3'
          ctx.fillRect(0, 0, c.width, c.height)
          if (stream.getVideoTracks()[0].readyState === 'ended') {
            clearInterval(timer)
            void audio.close()
            document.body.dataset.stopped = 'yes'
          }
        }, 30)
        return stream
      },
    })
  })
  await click(page, 'Record')
  await expect(page.locator('body')).not.toHaveAttribute('data-picked', 'yes')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(1480)
  await click(page, 'Stop recording')
  await expect(page.locator('body')).toHaveAttribute('data-stopped', 'yes')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await click(page, 'Audio')
  await expect(button(page, 'Mute preview and export')).toBeVisible()
  await click(page, 'Save project')
  const saved = await receive(page, 'Download project')
  await click(page, 'Import')
  await click(page, 'Open Orbit sample')
  await openFile(page, saved)
  await seek(page, 12)
  await click(page, 'Split')
  await click(page, 'Select clip 1')
  await click(page, 'Delete selection')
  await seek(page, 3)
  await click(page, 'Add mask')
  const end = page.getByRole('spinbutton', { name: /End/ })
  await end.fill('10')
  await end.press('Enter')
  await expect(end).toHaveValue('10')
  const file = await render(page)
  await attach(page, file)
  const masked = await page.evaluate(async () => {
    const clip = document.createElement('video')
    const file = document.querySelector<HTMLInputElement>('#decoder')!.files![0]
    const ready = new Promise<void>((resolve, reject) => {
      clip.onloadeddata = () => resolve()
      clip.onerror = reject
    })
    clip.src = URL.createObjectURL(file)
    await ready
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const covered = []
    for (let i = 0; i < 12; i++) {
      const seek = new Promise<void>((resolve, reject) => {
        clip.onseeked = () => resolve()
        clip.onerror = reject
      })
      clip.currentTime = (i + 0.4) / 30
      await seek
      ctx.drawImage(clip, 0, 0, 300, 150)
      if (Math.max(...ctx.getImageData(149, 72, 1, 1).data.slice(0, 3)) < 50) covered.push(i)
    }
    URL.revokeObjectURL(clip.src)
    return covered
  })
  expect(masked).toEqual([3, 4, 5, 6, 7, 8, 9])
  const decoded = await page.evaluate(async () => {
    const file = document.querySelector<HTMLInputElement>('#decoder')!.files![0]
    const ctx = new OfflineAudioContext(2, 48000, 48000)
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
    return { duration: buffer.duration, level: Math.max(...buffer.getChannelData(0).slice(4000, 16000)) }
  })
  const frames = Number(await position(page).getAttribute('aria-valuemax')) + 1
  expect(decoded.level).toBeGreaterThan(0.1)
  expect(Math.abs(decoded.duration - frames / 30)).toBeLessThan(0.05)
  await click(page, 'Audio')
  await click(page, 'Mute preview and export')
  const muted = await render(page)
  const input = new Input({
    source: new BlobSource(new Blob([await readFile(await muted.path())])),
    formats: [WEBM],
  })
  expect(await input.getPrimaryAudioTrack()).toBeNull()
  input.dispose()
})
test('mobile layout, keyboard editing, a bad project and missing WebCodecs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBe(390)
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(position(page)).toHaveAttribute('aria-valuetext', timecode(31))
  await page.keyboard.press('s')
  await expect(button(page, 'Select clip 2')).toBeAttached()
  await page.keyboard.press('Control+z')
  await expect(button(page, 'Select clip 2')).toHaveCount(0)
  await page.keyboard.press('f')
  await expect(button(page, 'Exit preview')).toBeVisible()
  await page.keyboard.press('Escape')
  await click(page, 'Import')
  await page.getByLabel('Open local file').setInputFiles({
    name: 'broken.frameglint',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('invalid'),
  })
  await expect(page.getByRole('alert')).toContainText('Could not open')
  await click(page, 'Dismiss')
  await page.evaluate(() => {
    Object.defineProperty(window, 'VideoEncoder', { value: undefined })
  })
  await click(page, 'Export')
  await click(page, 'Export WebM')
  await expect(page.getByRole('alert')).toContainText('WebCodecs')
  await click(page, 'PNG poster')
  await receive(page, 'Export PNG')
})
test('capture denial and export cancellation preserve the current edit without a download', async ({
  page,
}) => {
  const downloads: string[] = []
  page.on('download', (d) => downloads.push(d.suggestedFilename()))
  await page.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    })
  })
  await click(page, '9:16')
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(page.getByRole('alert')).toContainText('denied')
  await click(page, 'Close')
  await click(page, 'Export')
  await click(page, 'Export WebM')
  await click(page, 'Cancel')
  await expect(button(page, 'Export WebM')).toBeVisible()
  await click(page, 'Close')
  await expect(button(page, '9:16')).toHaveAttribute('aria-pressed', 'true')
  expect(downloads).toEqual([])
})

test('timeline buttons announce the visible effect and sample links to source', async ({ page }) => {
  const effects = page.locator('.effect.block button').filter({ hasText: /\S/ })
  expect(await effects.count()).toBeGreaterThanOrEqual(5)
  for (const button of await effects.all()) {
    const label = (await button.innerText()).trim()
    expect(await button.getAttribute('aria-label')).toContain(label)
  }
  await expect(page.getByRole('link', { name: /GitHub/ })).toHaveAttribute(
    'href',
    'https://github.com/cobalt-otter/frameglint',
  )
})

async function changeFrame(page: Page, name: RegExp, n: number) {
  const field = page.getByRole('spinbutton', { name })
  await field.fill(String(n))
  await field.press('Enter')
  await expect(field).toHaveValue(String(n))
}
async function dragMask(page: Page, pixels: number[]) {
  const box = (await page.locator('.redact .effect').boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (const dx of pixels) await page.mouse.move(x + dx, y, { steps: 4 })
  await page.mouse.up()
}
test('pinned mask drag cannot unmask restored frames 171–199 in WebM', async ({ page }) => {
  await click(page, 'Clip')
  await changeFrame(page, /^In/, 200)
  await dragMask(page, [-30])
  await click(page, 'Clip')
  await click(page, 'Restore all footage')
  await verifyDecoded(
    page,
    await render(page),
    Array.from({ length: 360 }, (_, i) => i),
  )
})
test('moving a mask back to its initial position leaves history and hidden source edges untouched', async ({
  page,
}) => {
  await click(page, 'Clip')
  await changeFrame(page, /^In/, 200)
  await dragMask(page, [-30])
  await dragMask(page, [50, 0])
  await click(page, 'Undo')
  await expect(position(page)).toHaveAttribute('aria-valuemax', '359')
  await expect(button(page, 'Undo')).toBeDisabled()
})
for (const [trimEdge, trimValue, edge, editValue, start, end] of [
  [/^In/, 200, /^End/, 102, 171, 302],
  [/^Out/, 250, /^Start/, 186, 186, 315],
] as const) {
  test(
    'changing only ' + edge.source + ' preserves opposite hidden mask boundary in restored WebM',
    async ({ page }) => {
      await click(page, 'Clip')
      await changeFrame(page, trimEdge, trimValue)
      await page.getByRole('button', { name: /^Select redact 1 / }).click()
      await changeFrame(page, edge, editValue)
      await click(page, 'Clip')
      await click(page, 'Restore all footage')
      await verifyDecoded(
        page,
        await render(page),
        Array.from({ length: 360 }, (_, i) => i),
        start,
        end,
      )
    },
  )
}
async function saveStillTake(page: Page, ms: number) {
  const picker = await syntheticPicker(page, 'still')
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(ms)
  await click(page, 'Stop recording')
  await picker.evaluate((p) => p.dispose())
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await click(page, 'Save project')
  const saved = await receive(page, 'Download project')
  const { file } = await unpack(new Blob([await readFile(await saved.path())]))
  const input = new Input({ source: new BlobSource(file!), formats: [WEBM] })
  const picture = (await input.getPrimaryVideoTrack())!
  const seconds = (await picture.computeDuration()) - (await picture.getFirstTimestamp())
  const soundEnd = await (await input.getPrimaryAudioTrack())!.computeDuration()
  input.dispose()
  expect(seconds).toBeLessThan(0.65)
  expect(soundEnd).toBeGreaterThan(ms / 1000 - 0.25)
  return { saved, source: file!, seconds }
}
test('a stationary recording holds its final picture and audible tail after save, restore and export', async ({
  page,
}) => {
  const { saved } = await saveStillTake(page, 2400)
  expect(Number(await position(page).getAttribute('aria-valuemax'))).toBeGreaterThan(62)
  await openFile(page, saved)
  await seek(page, 60)
  await expect(preview(page)).toBeVisible()
  const color = await preview(page).evaluate((el) =>
    Array.from((el as HTMLCanvasElement).getContext('2d')!.getImageData(640, 360, 1, 1).data),
  )
  expect(color[1]).toBeGreaterThan(135)
  expect(color[0]).toBeLessThan(70)
  const file = await render(page)
  await attach(page, file)
  const tail = await page.evaluate(async () => {
    const blob = document.querySelector<HTMLInputElement>('#decoder')!.files![0]
    const ctx = new OfflineAudioContext(2, 48000, 48000)
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const video = document.createElement('video')
    const loaded = new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = reject
    })
    video.src = URL.createObjectURL(blob)
    await loaded
    const sought = new Promise<void>((resolve, reject) => {
      video.onseeked = () => resolve()
      video.onerror = reject
    })
    video.currentTime = 2
    await sought
    const c = document.createElement('canvas').getContext('2d')!
    c.drawImage(video, 0, 0, 300, 150)
    URL.revokeObjectURL(video.src)
    return {
      duration: video.duration,
      level: Math.max(...audio.getChannelData(0).slice(96000, 100800)),
      color: Array.from(c.getImageData(150, 75, 1, 1).data),
    }
  })
  expect(tail.duration).toBeGreaterThan(2.1)
  expect(tail.level).toBeGreaterThan(0.1)
  expect(tail.color[1]).toBeGreaterThan(135)
  expect(tail.color[0]).toBeLessThan(70)
  // Browser duration can include the last Opus packet's padding. Count actual
  // pictures to check that a round-trip neither adds nor drops video frames.
  const before = Number(await position(page).getAttribute('aria-valuemax')) + 1
  const input = new Input({
    source: new BlobSource(new Blob([await readFile(await file.path())])),
    formats: [WEBM],
  })
  const packets = new EncodedPacketSink((await input.getPrimaryVideoTrack())!)
  let count = 0
  for await (const packet of packets.packets()) if (packet.type) count++
  input.dispose()
  expect(count).toBe(before)
  expect(Math.abs(tail.duration - count / 30)).toBeLessThan(0.034)
  await openFile(page, file)
  await expect(position(page)).toHaveAttribute('aria-valuemax', String(count - 1))
})
test('recorder failure releases detached tracks and recovers a decodable original without replacing edits', async ({
  page,
}) => {
  const picker = await syntheticPicker(page)
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(1400)
  await picker.evaluate((p) => p.detach())
  await expect(page.getByRole('alert')).toBeVisible()
  expect.soft(await picker.evaluate((p) => p.states())).toEqual(['ended', 'ended'])
  expect.soft(await guarded(page)).toBe(true)
  await picker.evaluate((p) => p.dispose())
  await expect(button(page, 'Download original')).toBeVisible()
  const take = await receive(page, 'Download original')
  await attach(page, take)
  const size = await page.evaluate(async () => {
    const clip = document.createElement('video')
    const loaded = new Promise<void>((resolve, reject) => {
      clip.onloadeddata = () => resolve()
      clip.onerror = reject
    })
    clip.src = URL.createObjectURL(document.querySelector<HTMLInputElement>('#decoder')!.files![0])
    await loaded
    URL.revokeObjectURL(clip.src)
    return [clip.videoWidth, clip.videoHeight]
  })
  expect(size).toEqual([320, 180])
  expect(await guarded(page)).toBe(true)
  await click(page, 'Dismiss recording')
  await expect(page.getByLabel('Project name')).toHaveValue('Orbit walkthrough')
  expect(await guarded(page)).toBe(false)
})
test('an active recording protects a clean sample from reload', async ({ page }) => {
  const picker = await syntheticPicker(page)
  expect(await guarded(page)).toBe(false)
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  expect(await guarded(page)).toBe(true)
  const dialog = page.waitForEvent('dialog', { timeout: 3000 })
  const reload = page.evaluate(() => location.reload()).catch(() => null)
  const prompt = await dialog
  await prompt.dismiss()
  await reload
  expect(prompt.type()).toBe('beforeunload')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await click(page, 'Stop recording')
  await picker.evaluate((p) => p.dispose())
})
test('late picker approval after pagehide closes both tracks and never starts recording', async ({
  page,
}) => {
  const picker = await syntheticPicker(page, 'pending')
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Choose a source')
  await picker.evaluate((p) => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    p.approve()
  })
  await expect.poll(() => picker.evaluate((p) => p.states())).toEqual(['ended', 'ended'])
  await expect(button(page, 'Stop recording')).toHaveCount(0)
  await picker.evaluate((p) => p.dispose())
})
test.describe('blocked downloads', () => {
  test.use({ acceptDownloads: false })
  test('a requested project download cannot clear unsaved protection', async ({ page }) => {
    await click(page, '9:16')
    await click(page, 'Save project')
    await receive(page, 'Download project')
    await expect(page.getByTitle('Unsaved project')).toBeAttached()
    expect(await guarded(page)).toBe(true)
    await click(page, 'Import')
    await expect(page.getByRole('dialog')).toContainText('unsaved')
  })
})
test('dialog dismissal restores keyboard focus to the invoker', async ({ page }) => {
  const opener = button(page, 'Export')
  await opener.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(opener).toBeFocused()
})
test('the static distribution includes the full original MIT notice', async ({ page }) => {
  const response = await page.request.get('./LICENSE.txt')
  expect(await response.text()).toEqual(await readFile('LICENSE', 'utf8'))
})

test('only explicit confirmation of a downloaded project marks that revision saved', async ({ page }) => {
  await click(page, '1:1')
  await click(page, 'Save project')
  await receive(page, 'Download project')
  await expect(button(page, 'Mark saved')).toBeVisible()
  await click(page, 'Mark saved')
  expect(await guarded(page)).toBe(false)
  await click(page, '9:16')
  await click(page, 'Save project')
  await receive(page, 'Download project')
  await click(page, '4:3')
  await expect(button(page, 'Mark saved')).toHaveCount(0)
  expect(await guarded(page)).toBe(true)
})

test('an unsupported recorder audio track remains recoverable as original media', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(window, 'AudioDecoder', { value: undefined }))
  const picker = await syntheticPicker(page)
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(650)
  await click(page, 'Stop recording')
  await picker.evaluate((p) => p.dispose())
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await click(page, 'Audio')
  await expect(page.getByRole('complementary')).toContainText('silent')
  await expect(button(page, 'Download original')).toBeVisible()
  const file = await receive(page, 'Download original')
  const input = new Input({
    source: new BlobSource(new Blob([await readFile(await file.path())])),
    formats: [WEBM],
  })
  expect(await input.getPrimaryAudioTrack()).not.toBeNull()
  input.dispose()
})

test('a project saved against a shorter picture track allows raw recovery without applying stale edits', async ({
  page,
}) => {
  const { source, seconds } = await saveStillTake(page, 1150)
  const old = newProject(Math.max(1, Math.ceil((seconds - 0.0005) * 30)), 'Old recording')
  const file = bundle(old, source)
  await click(page, 'Import')
  await click(page, 'Open Orbit sample')
  await click(page, '1:1')
  await click(page, 'Import')
  await page.getByLabel('Open local file').setInputFiles({
    name: 'old.frameglint',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await file.arrayBuffer()),
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(button(page, 'Download original')).toBeVisible()
  const recovered = await receive(page, 'Download original')
  expect(await readFile(await recovered.path())).toEqual(Buffer.from(await source.arrayBuffer()))
  await click(page, 'Dismiss recording')
  await expect(page.getByLabel('Project name')).toHaveValue('Orbit walkthrough')
  await expect(button(page, '1:1')).toHaveAttribute('aria-pressed', 'true')
})
test('a canceled drag discards temporary mask movement', async ({ page }) => {
  const box = (await page.locator('.redact .effect').boundingBox())!
  await page.mouse.move(box.x + 50, box.y + 8)
  await page.mouse.down()
  await page.mouse.move(box.x + 160, box.y + 8, { steps: 3 })
  await page.locator('.track').dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  await expect(button(page, 'Undo')).toBeDisabled()
  await expect(page.getByRole('spinbutton', { name: /Start/ })).toHaveValue('171')
})
test('recording failure before the first timeslice still recovers the final chunk', async ({ page }) => {
  const picker = await syntheticPicker(page)
  await click(page, 'Record')
  await click(page, 'Choose screen')
  await expect(button(page, 'Stop recording')).toBeVisible()
  await page.waitForTimeout(540)
  await picker.evaluate((p) => p.detach())
  await expect(button(page, 'Download original')).toBeVisible()
  const file = await receive(page, 'Download original')
  const source = await readFile(await file.path())
  expect(source.readUInt32BE(0)).toEqual(0x1a45dfa3)
  await picker.evaluate((p) => p.dispose())
})
