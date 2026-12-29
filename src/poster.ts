import type { Note } from './notes.ts'
import { type Camera, type Model, type Style, dist, meters, regions, clamp } from './model.ts'
import type { Relief } from './relief.ts'
import { simplify } from './track.ts'

export const formats = ['4:5', '1:1', '9:16', '16:9'] as const
export const designs = ['atlas', 'magazine', 'gallery'] as const
export type Format = (typeof formats)[number]
export type Design = (typeof designs)[number]
export type PosterProps = {
  notes: Note[]
  model: Model
  heading: string
  cam: Camera
  high: number
  line: string
  en: boolean
  theme: Style
  view: Pick<Relief, 'draw' | 'flat'>
}

export function dimensions(format: Format, video = false) {
  const short = video ? 1080 : 2160
  const [x, y] = format.split(':').map(Number)
  return { width: (short * x) / Math.min(x, y), height: (short * y) / Math.min(x, y) }
}

const sans = '"Manrope Variable", sans-serif'
const mono = '"JetBrains Mono Variable", monospace'
const serif = 'Georgia, "Times New Roman", serif'
type PrintOptions = PosterProps & { design?: Design; byline?: string }

export function compose(canvas: HTMLCanvasElement, props: PrintOptions, video: boolean, orbit: boolean) {
  const { model, cam, high, line, en, theme, view, design = 'atlas' } = props
  const track = simplify(model.track, 1500)
  const c = canvas.getContext('2d', { alpha: false })!
  // Одинаковая сетка для превью, PNG и видео. Видеокарта получает реальные
  // размеры слоя, чтобы на большом постере были видны мелкие детали рельефа.
  const unit = Math.min(canvas.width, canvas.height) / 1000
  const w = canvas.width / unit,
    h = canvas.height / unit,
    land = w > h
  const title = props.heading.trim() || 'Ridgecut'
  const byline = props.byline?.trim()
  const l = (ru: string, eng: string) => (en ? eng : ru)
  const region = model.demo
    ? regions[model.demo][en ? 1 : 0].toLocaleUpperCase() + '   /   ' + l('ДЕМО', 'DEMO')
    : l('МОЙ МАРШРУТ', 'MY ROUTE')
  const credit = !model.field
    ? 'GPX'
    : model.demo === 'alps'
      ? 'Adapted from Copernicus EU-DEM · Mapzen'
      : model.demo
        ? 'Terrain · Mapzen, USGS'
        : 'Terrain · Mapzen / AWS Terrain Tiles'
  const values = [
    [l('Дистанция', 'Distance'), dist(track.distance, en)],
    [l('Набор высоты', 'Ascent'), track.hasElevation ? meters(track.ascent, en) : '—'],
    [l('Спуск', 'Descent'), track.hasElevation ? meters(track.descent, en) : '—'],
  ]
  const ink = theme === 'ink' ? '#f7faff' : '#1a252b'
  const side = theme === 'ink' ? '#aabed2' : '#56666a'
  const bg = c.createLinearGradient(0, 0, canvas.width, canvas.height)
  bg.addColorStop(0, theme === 'ink' ? '#172734' : theme === 'atlas' ? '#fff9eb' : '#fafcfc')
  bg.addColorStop(1, theme === 'ink' ? '#0c1826' : theme === 'atlas' ? '#ede7d7' : '#e0e7e9')

  function label(
    text: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    max: number,
    align: CanvasTextAlign = 'left',
    font = sans,
  ) {
    c.font = weight + ' ' + size + 'px ' + font
    c.fillStyle = color
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillText(text, x, y, max)
  }
  function rule(x: number, y: number, width: number, color: string, thickness = 1.35) {
    c.fillStyle = color
    c.fillRect(x, y, width, thickness)
  }
  function wordmark(x: number, y: number, color: string) {
    c.save()
    c.translate(x, y)
    c.fillStyle = color
    c.fill(mark)
    c.restore()
    label('Ridgecut', x + 51, y - 1, 27, 800, color, 170)
  }
  const mark = new Path2D('M0 13 16 -14l5 8-12 19zM14 13 28 -10l14 23H32l-4-7-5 7z')

  // Переносим длинное название по ближайшему пробелу. Для непрерывных
  // строк границу считаем по символам, чтобы не разрезать суррогатную пару.
  function heading(
    x: number,
    y: number,
    width: number,
    limit: number,
    color: string,
    align: CanvasTextAlign = 'left',
  ) {
    const gallery = design === 'gallery',
      cover = design === 'magazine'
    const text = cover ? title.toUpperCase() : title
    const weight = gallery ? 400 : 800,
      font = gallery ? serif : sans
    c.font = weight + ' 100px ' + font
    const size = Math.min(limit, (100 * width) / Math.max(1, c.measureText(text).width))
    if (size >= Math.min(42, limit * 0.62)) {
      label(text, x, y, size, weight, color, width, align, font)
      return
    }
    const letters = Array.from(text)
    const middle = Math.ceil(letters.length / 2)
    let split = middle
    for (let i = 0; i < middle * 0.4; i++) {
      if (letters[middle + i] === ' ') {
        split = middle + i
        break
      }
      if (letters[middle - i] === ' ') {
        split = middle - i
        break
      }
    }
    const height = Math.min(43, limit * 0.5)
    label(
      letters.slice(0, split).join('').trim(),
      x,
      y - height * 0.53,
      height,
      weight,
      color,
      width,
      align,
      font,
    )
    label(
      letters.slice(split).join('').trim(),
      x,
      y + height * 0.53,
      height,
      weight,
      color,
      width,
      align,
      font,
    )
  }

  // Профиль строим один раз на всю запись, кадры отличаются только
  // пройденным расстоянием. Разрывы GPX сохраняем и на печатной версии.
  const profile = new Path2D()
  const bounds =
    design === 'magazine'
      ? [48, land ? h - 65 : h - 153, w - 96, land ? 51 : 31]
      : design === 'gallery'
        ? [land ? w * 0.64 : w * 0.3, land ? 698 : h - 82, land ? w * 0.26 : w * 0.4, land ? 38 : 25]
        : [land ? w * 0.39 : 60, land ? 768 : h - 223, land ? w * 0.61 - 60 : w - 120, 76]
  const [left, base, length, height] = bounds
  track.points.forEach((p, i) => {
    const x = left + (length * track.distances[i]) / track.distance
    const y = base - (p.missingEle ? 0 : (p.ele - track.min) / Math.max(1, track.max - track.min)) * height
    if (!i || p.breakBefore) profile.moveTo(x, y)
    else profile.lineTo(x, y)
  })
  function graph(progress: number, muted: string, color: string, stroke: number) {
    c.save()
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.strokeStyle = muted
    c.lineWidth = 2
    c.stroke(profile)
    c.beginPath()
    c.rect(left - 3, 0, length * progress + 6, h)
    c.clip()
    c.strokeStyle = color
    c.lineWidth = stroke
    c.stroke(profile)
    c.restore()
  }

  return (t: number) => {
    const travel = video ? clamp((t - 0.05) / 0.9) : 1
    const camera = { ...cam, zoom: 1, yaw: orbit && video ? cam.yaw - Math.cos(t * Math.PI) * 0.34 : cam.yaw }
    const notes = props.notes.filter((n) => !video || n.at <= travel)
    const current = dist(track.distance * travel, en)
    const captions = notes.map((n, i) => i + 1 + ' · ' + n.title)
    c.save()
    c.fillStyle = design === 'magazine' ? '#fb613d' : design === 'gallery' ? '#faf7ee' : bg
    c.fillRect(0, 0, canvas.width, canvas.height)
    c.scale(unit, unit)

    function scene(x: number, top: number, bottom: number, width: number) {
      const pitch = view.flat && model.field ? Math.PI / 2 : camera.pitch
      const scale = Math.min(
        width / Math.SQRT2,
        (bottom - top) / (1.413 * Math.sin(pitch) + 0.34 * high * Math.cos(pitch)),
      )
      const y = (top + bottom) / 2 + scale * 0.077 * high * Math.cos(pitch)
      c.save()
      c.resetTransform()
      view.draw(c, {
        notes,
        x: x * unit,
        y: y * unit,
        scale: scale * unit,
        cam: camera,
        t: travel,
        ratio: 1.32 * unit,
        zoomY: high,
        line,
        en,
      })
      c.restore()
    }
    function places(x: number, y: number, width: number, color: string, stack = false, center = false) {
      if (video) {
        if (captions.length)
          label(
            captions.at(-1)!,
            center ? x + width / 2 : x,
            y,
            23,
            700,
            color,
            width,
            center ? 'center' : 'left',
          )
        return
      }
      const column = stack ? width : width / Math.max(1, captions.length)
      captions.forEach((name, i) => {
        const offset = stack ? 0 : i * column
        label(
          name,
          x + offset + (center ? column / 2 : 0),
          y + (stack ? i * 31 : 0),
          19,
          670,
          color,
          column - 12,
          center ? 'center' : 'left',
        )
      })
    }
    function footer(x: number, y: number, color: string) {
      label(credit, x, y, 15, 500, color, Math.min(w * 0.55, 520), 'left', mono)
      label(
        byline || 'ridgecut  /  ' + (model.demo ? 'demo' : 'gpx'),
        w - x,
        y,
        byline ? 19 : 14,
        byline ? 650 : 550,
        color,
        w * 0.39,
        'right',
        byline ? sans : mono,
      )
    }

    if (design === 'magazine') {
      const carbon = '#1b1b1a',
        sand = '#fff4d8'
      const edge = 48,
        panel = land ? h - 144 : h - 193
      const x = land ? w * 0.691 : w / 2,
        top = land ? 84 : Math.min(236, h * 0.197),
        bottom = panel - 50
      const radius = Math.min((bottom - top) * 0.455, land ? 330 : w * 0.355)
      c.fillStyle = '#ffdc8a'
      c.beginPath()
      c.arc(x, (top + bottom) / 2 - radius * 0.075, radius, 0, Math.PI * 2)
      c.fill()
      scene(x, top, bottom, land ? w * 0.55 : w - 68)
      wordmark(edge, 49, carbon)
      label(region, w - edge, 49, 18, 700, carbon, w * 0.61, 'right', mono)
      rule(edge, 77, w - 2 * edge, carbon, 2.7)
      if (land) {
        heading(edge, 205, w * 0.36, 138, carbon)
        rule(edge, 321, w * 0.153, carbon, 9)
        values.forEach(([key, value], i) => {
          label(key.toUpperCase(), edge, 394 + 123 * i, 18, 750, carbon, w * 0.3, 'left', mono)
          label(i === 0 && video ? current : value, edge, 444 + 123 * i, 55, 800, carbon, w * 0.3)
        })
      } else {
        heading(edge, (76 + top) / 2, w - edge * 2, top - 83, carbon)
      }
      places(edge, panel - 25, w - 2 * edge, carbon)
      rule(0, panel, w, carbon, h - panel)
      graph(travel, '#afa89b', '#ff845d', 4)
      if (!land) {
        values.forEach(([key, value], i) => {
          const dx = edge + (i * (w - 2 * edge)) / 3
          label(key.toUpperCase(), dx, h - 118, 16, 650, sand, 285, 'left', mono)
          label(i === 0 && video ? current : value, dx, h - 79, 43, 800, sand, 285)
        })
      }
      footer(edge, h - 25, sand)
    } else if (design === 'gallery') {
      const black = '#242f2c',
        faded = '#535e55',
        gold = '#9c7d41'
      const edge = 48,
        frameW = land ? w * 0.54 : w - 2 * edge,
        frameH = land ? h - 183 : h - 409
      const mid = land ? w * 0.77 : w / 2
      const area = land ? w * 0.34 : w - edge * 2
      c.strokeStyle = gold
      c.lineWidth = 1.5
      c.strokeRect(edge, edge, frameW, frameH)
      // Короткие засечки на полях оставляем вне изображения, чтобы
      // при повороте камеры они не пересекали маршрут.
      for (let i = 1; i < 20; i++) {
        const d = i % 5 === 0 ? 13 : 5
        rule(edge, edge + (i * frameH) / 20, d, gold)
        rule(edge + frameW - d, edge + (i * frameH) / 20, d, gold)
      }
      scene(edge + frameW / 2, edge + 27, edge + frameH - 33, frameW - 68)
      const titleY = land ? 334 : h - 267
      label(region, mid, titleY - 65, 17, 550, faded, area, 'center', mono)
      heading(mid, titleY, area, land ? 84 : 82, black, 'center')
      places(mid - area / 2, titleY + 67, area, black, land, true)
      const row = land ? 552 : h - 157
      values.forEach(([key, value], i) => {
        const x = mid + ((i - 1) * area) / 3
        label(key, x, row - 12, land ? 17 : 18, 560, faded, area * 0.3, 'center')
        label(
          i === 0 && video ? current : value,
          x,
          row + 20,
          land ? 30 : 32,
          660,
          black,
          area * 0.3,
          'center',
        )
        if (i !== 0) rule(x - area / 6, row - 18, 1.3, '#b5ac93', 47)
      })
      graph(travel, '#c6c0ad', '#856730', 2.4)
      label(credit, edge, h - 48, 15, 500, faded, w * 0.5, 'left', mono)
      label(byline || 'Ridgecut', w - edge, h - 48, 23, 400, black, w * 0.4, 'right', serif)
    } else {
      const pad = 60,
        right = w - pad
      const yLabel = land ? 158 : h * 0.126,
        floor = h - 135
      const divider = theme === 'ink' ? '#405163' : '#bfcbcf'
      scene(
        land ? w * 0.68 : w / 2,
        land ? 100 : yLabel + 94,
        land ? 686 : base - 90,
        land ? w * 0.561 : w * 0.929,
      )
      wordmark(pad, 51, ink)
      label(region, right, 52, 17, 550, side, w * 0.58, 'right', mono)
      rule(pad, 86, w - 2 * pad, divider)
      heading(pad, yLabel, land ? w * 0.335 : w - 2 * pad, land ? 72 : Math.min(89, (70 * h) / w), ink)
      places(pad, land ? 221 : yLabel + 74, land ? w * 0.294 : w - 2 * pad, ink, land)
      values.forEach(([key, value], i) => {
        const x = land ? pad : pad + (i * (w - 2 * pad)) / 3
        const y = land ? 330 + 154 * i : floor
        label(key, x, y, land ? 23 : 20, 620, side, w * 0.27)
        label(value, x, y + 44, land ? 46 : 37, 750, ink, w * 0.27)
      })
      graph(travel, side, line, 4.5)
      if (video) label(current, right, base - 97, 24, 700, ink, w * 0.4, 'right', mono)
      rule(pad, h - 54, w - 2 * pad, divider)
      footer(pad, h - 28, side)
    }
    c.restore()
  }
}
