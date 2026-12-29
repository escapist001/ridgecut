import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (where: Page | Locator, name: string) => where.getByRole('button', { name, exact: true })
const stage = (page: Page) => page.locator('canvas[data-ready="true"]')
const position = (page: Page) => page.getByLabel('Позиция на маршруте', { exact: true })

async function fitsWindow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.documentElement
        return root.scrollWidth - root.clientWidth
      }),
    )
    .toBeLessThanOrEqual(1)
}

async function range(input: Locator) {
  await expect(input).toHaveAttribute('type', 'range')
  await expect(input).toHaveAttribute('min', '0')
  await expect(input).toHaveAttribute('max', '1000')
}

async function openStudio(page: Page, baseURL: string | undefined) {
  // APP_URL может вести в подкаталог GitHub Pages.
  await page.goto(baseURL!)
  await expect(page.locator('h1')).toHaveText('Маттерхорн')
  await expect(stage(page)).toBeVisible()
  await fitsWindow(page)
}

async function chooseFuji(page: Page) {
  const selector = button(page, 'Выбрать маршрут')
  const dialog = page.getByRole('dialog')
  await selector.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('h1')).toHaveText('Маттерхорн')
  await selector.click()
  await dialog.getByRole('button', { name: /Фудзи/ }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('h1')).toHaveText('Фудзи')
  await expect(stage(page)).toBeVisible()
}

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((error) => error.message)).toEqual([])
})

test('на компьютере можно сменить маршрут, запустить и остановить воспроизведение', async ({
  page,
  baseURL,
}) => {
  await openStudio(page, baseURL)
  await chooseFuji(page)
  const timeline = position(page)
  await range(timeline)
  await timeline.press('Home')
  await expect(timeline).toHaveValue('0')
  await button(page, 'Воспроизвести').click()
  const pause = button(page, 'Пауза')
  await expect(pause).toBeVisible()
  await expect(timeline).not.toHaveValue('0')
  await pause.click()
  await expect(button(page, 'Воспроизвести')).toBeVisible()
  await timeline.press('End')
  await expect(timeline).toHaveValue('1000')
})

test('обрезка обоих концов обратима, Escape отменяет редактирование', async ({ page, baseURL }) => {
  await openStudio(page, baseURL)
  const dialog = page.getByRole('dialog')
  const undo = button(page, 'Вернуть весь трек')
  const start = dialog.getByLabel('Начало', { exact: true })
  const end = dialog.getByLabel('Конец', { exact: true })
  await button(page, 'Обрезать').click()
  await range(start)
  await range(end)
  await start.press('PageUp')
  await expect(start).not.toHaveValue('0')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(undo).toBeHidden()
  await button(page, 'Обрезать').click()
  await expect(start).toHaveValue('0')
  await expect(end).toHaveValue('1000')
  await start.press('PageUp')
  await end.press('PageDown')
  await expect(start).not.toHaveValue('0')
  await expect(end).not.toHaveValue('1000')
  await button(dialog, 'Применить').click()
  await expect(dialog).toBeHidden()
  await expect(stage(page)).toBeVisible()
  await undo.click()
  await expect(undo).toBeHidden()
  await expect(stage(page)).toBeVisible()
})

test('импорт GPX локален, повреждённый файл не заменяет открытый маршрут', async ({
  page,
  context,
  baseURL,
}) => {
  await openStudio(page, baseURL)
  const origin = new URL(page.url()).origin
  const unexpected: string[] = []
  // Разрешаем догрузить воркер и его модули. Любую попытку отправить
  // данные или запросить тайлы до согласия блокируем прямо в тесте.
  await context.route(/^https?:\/\//, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (
      url.origin === origin &&
      request.method() === 'GET' &&
      /\.(?:[cm]?js|css|woff2?|svg|png|ico|wasm)$/i.test(url.pathname) &&
      !url.search
    ) {
      await route.continue()
    } else {
      unexpected.push(request.method() + ' ' + url.origin + url.pathname)
      await route.abort()
    }
  })
  const upload = (xml: string) =>
    page.locator('input[type="file"]').setInputFiles({
      name: 'local.gpx',
      mimeType: 'application/gpx+xml',
      buffer: Buffer.from(xml),
    })
  await upload(
    '<gpx version="1.1" creator="Ridgecut test"><trk><name>Контрольный хребет</name><trkseg>' +
      '<trkpt lat="45.001" lon="7.001"><ele>1400</ele></trkpt>' +
      '<trkpt lat="45.008" lon="7.014"><ele>1510</ele></trkpt>' +
      '<trkpt lat="45.012" lon="7.027"><ele>1465</ele></trkpt>' +
      '</trkseg></trk></gpx>',
  )
  await expect(page.locator('h1')).toHaveText('Контрольный хребет')
  await expect(stage(page)).toBeVisible()
  await expect(button(page, 'Загрузить рельеф')).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
  expect(unexpected).toEqual([])

  await upload('<gpx><trk><trkseg><trkpt lat="45.0"')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('h1')).toHaveText('Контрольный хребет')
  await expect(stage(page)).toBeVisible()
  expect(unexpected).toEqual([])
})

test('экспорт по умолчанию скачивает полноразмерный PNG-постер', async ({ page, baseURL }) => {
  await openStudio(page, baseURL)
  await button(page, 'Экспорт').click()
  const dialog = page.getByRole('dialog')
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 30_000 }),
    button(dialog, 'Скачать PNG').click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.png$/i)
  const png = await readFile(await download.path())
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(png.toString('ascii', 12, 16)).toBe('IHDR')
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1600)
  expect(png.readUInt32BE(20)).toBeGreaterThan(0)
})

test.describe('экран 390 px и сокращённая анимация', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })

  test('сцена остаётся управляемой, диалог закрывается по Escape, язык меняется', async ({
    page,
    baseURL,
  }) => {
    await openStudio(page, baseURL)
    await expect(button(page, 'Воспроизвести')).toBeVisible()
    await chooseFuji(page)
    await fitsWindow(page)
    await button(page, 'Экспорт').click()
    const dialog = page.getByRole('dialog')
    await expect(button(dialog, 'Скачать PNG')).toBeVisible()
    await fitsWindow(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await button(page, 'EN').click()
    await expect(button(page, 'Export')).toBeVisible()
    await expect(stage(page)).toBeVisible()
    await fitsWindow(page)
  })
})

test('подписи следуют за выбранным отрезком, ночной рельеф сохраняется', async ({ page, baseURL }) => {
  await openStudio(page, baseURL)
  const dialog = page.getByRole('dialog')
  await button(page, 'Вид карты').click()
  await button(dialog, 'Ночь').click()
  await expect(button(dialog, 'Ночь')).toHaveAttribute('aria-pressed', 'true')
  await button(dialog, 'Готово').click()
  await expect(stage(page)).toBeVisible()
  await expect(button(page, 'Вид карты')).toHaveText('Ночь')
  await position(page).press('Home')
  await button(page, 'Отметки').click()
  await dialog.getByRole('textbox').fill('Лагерь')
  await button(dialog, 'Сохранить').click()
  await expect(page.locator('.pinTick')).toHaveCount(1)
  await button(page, 'Обрезать').click()
  await dialog.getByLabel('Начало', { exact: true }).press('PageUp')
  await button(dialog, 'Применить').click()
  await expect(page.locator('.pinTick')).toHaveCount(0)
  await button(page, 'Вернуть весь трек').click()
  await expect(page.locator('.pinTick')).toHaveCount(1)
  await button(page, 'Отметки').click()
  await button(dialog, 'Удалить Лагерь').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.pinTick')).toHaveCount(0)
})

test('без WebGL можно импортировать файл и пользоваться картой', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (type: string, ...args: unknown[]) {
        if (type.startsWith('webgl')) return null
        return Reflect.apply(original, this, [type, ...args])
      },
    })
  })
  await openStudio(page, baseURL)
  await position(page).press('End')
  await expect(position(page)).toHaveValue('1000')
  await page.locator('input[type=file]').setInputFiles('public/sample.gpx')
  await expect(page.locator('h1')).toHaveText('Fuji · Demo')
  await expect(button(page, 'Загрузить рельеф')).toBeVisible()
  await button(page, 'Загрузить рельеф').click()
  await expect(button(page, 'Получить высоты')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Загрузить рельеф')).toBeVisible()
})

test('ссылка открывает вид каньона, импорт очищает адрес', async ({ page, baseURL }) => {
  await page.goto(new URL('?scene=canyon&look=atlas', baseURL!).href)
  await expect(page.locator('h1')).toHaveText('Гранд-Каньон')
  await expect(stage(page)).toBeVisible()
  await expect(button(page, 'Вид карты')).toHaveText('Атлас')
  await page.locator('input[type=file]').setInputFiles('public/sample.gpx')
  await expect(page.locator('h1')).toHaveText('Fuji · Demo')
  await expect(page).toHaveURL(new URL('.', baseURL!).href)
})

test('проект можно открыть после перезагрузки и сохранить сокращённый GPX отдельно', async ({
  page,
  baseURL,
}) => {
  await openStudio(page, baseURL)
  const dialog = page.getByRole('dialog')
  await page.locator('input[type=file]').setInputFiles('public/sample.gpx')
  await expect(page.locator('h1')).toHaveText('Fuji · Demo')
  await button(page, 'Обрезать').click()
  await dialog.getByLabel('Начало', { exact: true }).press('PageUp')
  await button(dialog, 'Применить').click()
  await button(page, 'Отметки').click()
  await dialog.getByRole('textbox').fill('Лагерь')
  await button(dialog, 'Сохранить').click()
  await expect(page.locator('.pinTick')).toHaveCount(1)
  const length = await page.locator('.info dd').first().textContent()
  await button(page, 'Проект').click()
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByText('Сохранить проект', { exact: false }).first().click(),
  ])
  expect(saved.suggestedFilename()).toBe('map.ridgecut')
  const bytes = await readFile(await saved.path())
  await page.reload()
  await expect(stage(page)).toBeVisible()
  const inp = page.locator('input[type=file]')
  await inp.setInputFiles({ name: 'editable.ridgecut', mimeType: 'application/octet-stream', buffer: bytes })
  await expect(page.locator('h1')).toHaveText('Fuji · Demo')
  await expect(page.locator('.pinTick')).toHaveCount(1)
  await expect(page.locator('.info dd').first()).toHaveText(length!)
  await expect(button(page, 'Вернуть весь трек')).toBeVisible()
  await button(page, 'Проект').click()
  const [shared] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByText('Скачать участок GPX', { exact: false }).first().click(),
  ])
  const xml = await readFile(await shared.path(), 'utf8')
  expect(xml).not.toMatch(/Fuji|Лагерь|<name>|<time>/)
  await inp.setInputFiles({
    name: 'broken.ridgecut',
    mimeType: 'application/octet-stream',
    buffer: bytes.subarray(0, 12),
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('h1')).toHaveText('Fuji · Demo')
  await inp.setInputFiles({ name: 'short.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(xml) })
  await expect(button(page, 'Вернуть весь трек')).toBeHidden()
  await expect(page.locator('.pinTick')).toHaveCount(0)
  await expect(page.locator('.info dd').first()).toHaveText(length!)
})
test('два профиля на телефоне, можно загрузить второй трек', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openStudio(page, baseURL)
  await button(page, 'Проект').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Сравнить маршруты', { exact: false }).first().click()
  const pos = dialog.getByLabel('Позиция сравнения', { exact: true })
  await expect(pos).toBeVisible()
  await pos.press('End')
  await expect(pos).toHaveValue('1000')
  await button(dialog, 'км').click()
  await dialog.locator('input[type=file]').setInputFiles('public/sample.gpx')
  await expect(dialog.getByLabel('Второй маршрут', { exact: true })).toHaveValue('gpx')
  await expect(dialog.getByRole('table')).toBeVisible()
  await fitsWindow(page)
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
  await page.keyboard.press('Escape')
  await expect(page.locator('h1')).toHaveText('Маттерхорн')
})
