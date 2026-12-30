import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { parseGPX } from '../src/track.ts'

async function save(page: Page, name: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name, exact: true }).click(),
  ])
  return readFile(await file.path())
}

test('прямая ссылка открывает самый крутой километр, клавиатура и выгрузки используют один участок', async ({
  page,
  baseURL,
}) => {
  const demo = new URL('?scene=fuji&view=splits', baseURL!)
  await page.goto(demo.href)
  const panel = page.getByRole('dialog', { name: 'Разбор маршрута' })
  await expect(panel).toBeVisible()
  await expect(panel.locator('.splitReadout')).toContainText('+37,5%')
  const peak = parseGPX((await save(page, 'Скачать GPX отрезка')).toString())
  expect(peak.distance).toBeCloseTo(1000, 1)
  expect((peak.points.at(-1)!.ele - peak.points[0].ele) / 10).toBeCloseTo(37.53, 1)
  const profile = panel.getByRole('slider')
  await profile.press('Home')
  await profile.press('ArrowRight')
  await expect(panel.locator('.splitRow[aria-pressed=true]')).toHaveAccessibleName(/^Отрезок 2,/)
  const plain = (await save(page, 'Скачать CSV всех отрезков')).toString()
  expect(plain).toContain('Начало (м);Конец (м)')
  expect(plain.trimEnd().split('\r\n').length).toBe(18)
  expect(plain.split('\r\n')[2]).toContain(';1000,00;2000,00;')
  const png = await save(page, 'Карточка PNG')
  expect(png.readUInt32BE(16)).toBe(1800)
  expect(png.readUInt32BE(20)).toBe(2250)
  await panel.locator('.splitLocate').click()
  await expect(page.getByLabel('Позиция на маршруте')).toHaveValue('89')
  await expect(page).toHaveURL(new URL('?scene=fuji', baseURL!).href)
  await page.locator('.inspectTrail').click()
  await page.keyboard.press('Escape')
  await expect(panel).not.toBeVisible()
  await expect(page.locator('.inspectTrail')).toBeFocused()
})

test('на телефоне точные касания профиля, переход на вторую страницу и отсутствие горизонтальной прокрутки', async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  try {
    await page.goto(baseURL!)
    await page.getByRole('button', { name: 'Route breakdown' }).tap()
    await page.getByRole('button', { name: '250 m', exact: true }).tap()
    const profile = page.getByRole('dialog').getByRole('slider')
    for (const n of [10, 60, 69]) {
      await profile.scrollIntoViewIfNeeded()
      const box = (await profile.boundingBox())!
      await page.touchscreen.tap(box.x + (box.width * (n - 0.5) * 250) / 17512.54, box.y + box.height * 0.5)
      await expect(page.locator('.splitRow[aria-pressed=true]')).toHaveAccessibleName(
        new RegExp('^Split ' + n + ','),
      )
    }
    expect(
      await page.locator('dialog').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1)
    await page.getByRole('button', { name: 'Previous splits' }).tap()
    await expect(page.locator('.splitRow[aria-pressed=true]')).toHaveAccessibleName(/^Split 60,/)
  } finally {
    await page.close()
  }
})

test('GPX без высот и с разрывом не получает вымышленного подъёма или координат соседней части', async ({
  page,
  baseURL,
}) => {
  await page.goto(baseURL!)
  const xml =
    '<gpx><trk><name>Test GPX</name><trkseg><trkpt lat="0" lon="11"/><trkpt lat="0" lon="11.001"/></trkseg><trkseg><trkpt lat="0" lon="27"/><trkpt lat="0" lon="27.001"/></trkseg></trk></gpx>'
  await page.locator('.terrain[data-ready=true]').waitFor()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'route.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(xml) })
  await expect(page.locator('h1')).toHaveText('Test GPX')
  await page.locator('.inspectTrail').click()
  await expect(page.locator('.splitEmpty')).toContainText('нет высот')
  await expect(page.locator('.steepest')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('slider').press('End')
  const gpx = (await save(page, 'Скачать GPX отрезка')).toString()
  expect(gpx).not.toMatch(/lon="11|<ele>|Test GPX/)
  expect(parseGPX(gpx).points[0].lon).toBeGreaterThanOrEqual(27)
  const csv = (await save(page, 'Скачать CSV всех отрезков')).toString()
  expect(csv).not.toContain('Test GPX')
  expect(csv).toContain(';;;;;;')
  await expect(page).toHaveURL(baseURL!)
})
