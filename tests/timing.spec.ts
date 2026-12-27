import type { Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { guarded } from './generated'
import { unpack } from '../src/project.ts'
import { test, expect, click, button, receive, render, verifyDecoded, position, preview } from './helpers'

async function typeStart(page: Page, n = 140) {
  await page.getByRole('button', { name: /^Select redact 1/ }).click()
  const field = page.getByRole('spinbutton', { name: /^Start/ })
  await field.fill(String(n))
  await expect(field).toBeFocused()
}
async function drag(page: Page, selector: string, dx: number) {
  const b = (await page.locator(selector).first().boundingBox())!
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 6 })
  await page.mouse.up()
}
async function saved(page: Page, dialog = false) {
  if (!dialog) await click(page, 'Save project')
  const file = await receive(page, 'Download project')
  return (await unpack(new Blob([await readFile(await file.path())]))).project
}
async function maskStart(page: Page) {
  await page.getByRole('button', { name: /^Select redact 1/ }).click()
  return page.getByRole('spinbutton', { name: /^Start/ }).inputValue()
}

test('a mask start typed before a caption drag covers frames 140–170 in the actual WebM', async ({
  page,
}) => {
  await typeStart(page)
  await drag(page, '.caption .effect', 21)
  await verifyDecoded(
    page,
    await render(page),
    Array.from({ length: 360 }, (_, i) => i),
    140,
    315,
  )
  const p = await saved(page)
  expect(p.effects.find((e) => e.id === 'first')!.start).toBe(54)
  expect(p.effects.find((e) => e.id === 'mask')!.start).toBe(140)
})

test('a clip-edge drag and its undo retain the immediately preceding mask edit', async ({ page }) => {
  await typeStart(page)
  await drag(page, '.clip .grip.end', -21)
  await expect(position(page)).toHaveAttribute('aria-valuemax', '353')
  expect(await maskStart(page)).toBe('140')
  await click(page, 'Undo')
  await expect(position(page)).toHaveAttribute('aria-valuemax', '359')
  expect(await maskStart(page)).toBe('140')
  await click(page, 'Undo')
  expect(await maskStart(page)).toBe('171')
  await click(page, 'Redo')
  expect(await maskStart(page)).toBe('140')
})

test('a gesture on the same effect starts from the newly committed edge', async ({ page }) => {
  await typeStart(page)
  await drag(page, '.redact .effect', 21)
  expect(await maskStart(page)).toBe('146')
  await click(page, 'Undo')
  expect(await maskStart(page)).toBe('140')
})
test('clip in immediately followed by a caption drag uses the new timeline length', async ({ page }) => {
  await click(page, 'Clip')
  await page.getByRole('spinbutton', { name: /^In/ }).fill('60')
  await drag(page, '.caption .effect', 40)
  const p = await saved(page)
  expect(p.segments[0].start).toBe(60)
  expect(p.effects.find((e) => e.id === 'first')!.start).toBe(70)
})
test('keyboard save commits mask timing before opening the dialog', async ({ page }) => {
  await typeStart(page)
  await page.keyboard.press('Control+s')
  const p = await saved(page, true)
  expect(p.effects.find((e) => e.id === 'mask')!.start).toBe(140)
})
test('toolbar save and immediate export include the actively edited mask', async ({ page }) => {
  await typeStart(page)
  const p = await saved(page)
  expect(p.effects.find((e) => e.id === 'mask')!.start).toBe(140)
  await typeStart(page, 135)
  await verifyDecoded(
    page,
    await render(page),
    Array.from({ length: 360 }, (_, i) => i),
    135,
    315,
  )
})
test('focusless button activation can add an effect without losing a pending timing edit', async ({
  page,
}) => {
  await typeStart(page)
  await button(page, 'Add caption').evaluate((b) => (b as HTMLButtonElement).click())
  const p = await saved(page)
  expect(p.effects.filter((e) => e.kind === 'caption')).toHaveLength(3)
  expect(p.effects.find((e) => e.id === 'mask')!.start).toBe(140)
})
test('mask timing survives a tool change, another effect, undo and record setup', async ({ page }) => {
  await typeStart(page)
  await click(page, 'Frame')
  expect(await maskStart(page)).toBe('140')
  await typeStart(page, 130)
  await click(page, 'Add zoom')
  await click(page, 'Undo')
  expect(await maskStart(page)).toBe('130')
  await typeStart(page, 120)
  await click(page, 'Record')
  await expect(page.getByRole('dialog')).toContainText('unsaved')
  await click(page, 'Close')
  expect(await maskStart(page)).toBe('120')
})
test('a preview click starts playback after the field commits', async ({ page }) => {
  await typeStart(page)
  await preview(page).click()
  await expect(button(page, 'Pause')).toBeVisible({ timeout: 1500 })
  await click(page, 'Pause')
  expect(await maskStart(page)).toBe('140')
})
test('an undo toolbar click following a timing input restores the prior revision', async ({ page }) => {
  await click(page, '1:1')
  await typeStart(page)
  await click(page, 'Undo')
  expect(await maskStart(page)).toBe('171')
  await click(page, 'Frame')
  await expect(button(page, '1:1')).toHaveAttribute('aria-pressed', 'true')
  await click(page, 'Redo')
  expect(await maskStart(page)).toBe('140')
})

test('the first pending timing edit can be undone directly from the toolbar', async ({ page }) => {
  await typeStart(page)
  const b = (await button(page, 'Undo').boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  expect(await maskStart(page)).toBe('171')
  await expect(button(page, 'Redo')).toBeEnabled()
  await click(page, 'Redo')
  expect(await maskStart(page)).toBe('140')
})

test('an uncommitted timing input protects its pending edit on reload until undone', async ({ page }) => {
  await typeStart(page)
  expect(await guarded(page)).toBe(true)
  await page.keyboard.press('Enter')
  expect(await guarded(page)).toBe(true)
  await click(page, 'Undo')
  expect(await guarded(page)).toBe(false)
})

test('switching timing fields and saving directly preserves both values', async ({ page }) => {
  await typeStart(page, 141)
  await page.getByRole('spinbutton', { name: /^End/ }).fill('319')
  const p = await saved(page)
  expect(p.effects.find((e) => e.id === 'mask')).toMatchObject({ start: 141, end: 319 })
})
