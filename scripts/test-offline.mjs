// Check the actual HTML as a download in an otherwise empty, offline directory.
import assert from 'node:assert/strict'
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const folder = await mkdtemp(join(tmpdir(), pkg.name + '-'))
const browser = await chromium.launch()
try {
  const path = join(folder, 'download with spaces.html')
  await copyFile('portable/' + pkg.name + '-' + pkg.version + '.html', path)
  const page = await browser.newPage({ offline: true, acceptDownloads: true })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const url = pathToFileURL(path).href
  page.on('request', (req) => {
    if (req.url() !== url && !/^(data|blob):/.test(req.url())) errors.push('Unexpected request')
  })
  await page.addInitScript(() => {
    window.addEventListener('securitypolicyviolation', (e) =>
      console.error('CSP violation: ' + e.violatedDirective),
    )
    for (const method of ['getDisplayMedia', 'getUserMedia']) {
      if (navigator.mediaDevices)
        Object.defineProperty(navigator.mediaDevices, method, {
          value: () => {
            throw new Error('Unexpected capture')
          },
        })
    }
  })
  await page.goto(url)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.locator('.screen canvas').waitFor()
  await button('Export').click()
  await button('PNG poster').click()
  const pending = page.waitForEvent('download')
  await button('Export PNG').click()
  const png = await readFile(await (await pending).path())
  assert.equal(png.toString('ascii', 1, 4), 'PNG')
  assert.equal(png.readUInt32BE(16), 1920)
  assert.equal(png.readUInt32BE(20), 1080)
  await button('Close').click()

  // Edit without pressing Enter. The following drag must see the committed
  // mask boundary even in the separately bundled single-file edition.
  await page.getByRole('button', { name: /^Select redact 1 / }).click()
  await page.getByRole('spinbutton', { name: /^Start/ }).fill('140')
  const block = await page.locator('.caption .effect').first().boundingBox()
  const x = block.x + block.width / 2,
    y = block.y + block.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 21, y, { steps: 5 })
  await page.mouse.up()
  await button('Export').click()
  await button('960 × 540').click()
  const movie = page.waitForEvent('download')
  await button('Export WebM').click()
  const file = await movie
  await button('Close').click()
  await page.evaluate(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.hidden = true
    input.id = 'result'
    document.body.append(input)
  })
  await page.locator('#result').setInputFiles(await file.path())
  const uncovered = await page.evaluate(async () => {
    const video = document.createElement('video')
    const loaded = new Promise((ok, fail) => {
      video.onloadeddata = ok
      video.onerror = fail
    })
    video.src = URL.createObjectURL(document.getElementById('result').files[0])
    await loaded
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 540
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const failures = []
    for (let frame = 140; frame <= 170; frame++) {
      const seeked = new Promise((ok, fail) => {
        video.onseeked = ok
        video.onerror = fail
      })
      video.currentTime = (frame + 0.4) / 30
      await seeked
      ctx.drawImage(video, 0, 0)
      if (Math.max(...ctx.getImageData(515, 230, 1, 1).data.slice(0, 3)) > 48) failures.push(frame)
    }
    URL.revokeObjectURL(video.src)
    return failures
  })
  assert.deepEqual(uncovered, [], 'Unmasked output frames after timing edit and caption drag')

  // Transparency in captured VP9 requires Mediabunny's color/alpha merge worker.
  // Generate the fixture in memory and exercise the real disconnected import.
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d', { alpha: true })
    const stream = canvas.captureStream(30)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' })
    const chunks = []
    recorder.ondataavailable = (event) => chunks.push(event.data)
    const done = new Promise((ok, fail) => {
      recorder.onstop = ok
      recorder.onerror = fail
    })
    recorder.start()
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = '#ed5935'
      ctx.fillRect(i, 0, 250, 180)
      await new Promise((ok) => setTimeout(ok, 40))
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((track) => track.stop())
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  })
  const workers = []
  page.on('worker', (worker) => workers.push(worker.url()))
  await button('Import').click()
  await page
    .getByLabel('Open local file')
    .setInputFiles({ name: 'alpha.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  assert.deepEqual(await page.getByRole('alert').allTextContents(), [])
  assert.equal(await page.getByLabel('Project name').inputValue(), 'alpha')
  await page.locator('.screen canvas').waitFor()
  assert(
    workers.some((url) => url.startsWith('blob:')),
    'Expected an alpha merge worker',
  )
  await button('Export').click()
  await button('960 × 540').click()
  const webm = page.waitForEvent('download')
  await button('Export WebM').click()
  const clip = await readFile(await (await webm).path())
  assert.equal(clip.readUInt32BE(0), 0x1a45dfa3)
  assert.deepEqual(errors, [])
  console.log('PASS standalone HTML on a disconnected file origin')
} finally {
  await browser.close()
  await rm(folder, { recursive: true, force: true })
}
