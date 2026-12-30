import { sectionFit } from './sectionFit.ts'
import type { Split } from './splits.ts'
import type { Track } from './track.ts'
import type { Camera, Model } from './model.ts'
import { dist, meters } from './model.ts'
import type { Relief } from './relief.ts'

export const upColor = '#ff6737',
  downColor = '#70dfd5'
export function direction(row: Split) {
  return row.grade === null || Math.abs(row.grade) < 0.05 ? '#bccbd8' : row.grade < 0 ? downColor : upColor
}
export function slope(value: number | null, en: boolean) {
  if (value === null) return '—'
  const rounded = Number(value.toFixed(1))
  return (rounded > 0 ? '+' : '') + rounded.toFixed(1).replace('.', en ? '.' : ',') + '%'
}
export function labelDistance(m: number, en: boolean) {
  if (m >= 1000) return dist(m, en)
  if (m > 0 && m < 0.01) return en ? '<0.01 m' : '<0,01 м'
  if (m > 0 && m < 1) return m.toFixed(2).replace('.', en ? '.' : ',') + (en ? ' m' : ' м')
  return meters(m, en)
}
export function spanText(row: Split, en: boolean) {
  const small = row.length < 100
  if (row.length < 0.01) return labelDistance(row.start, en) + ' + ' + labelDistance(row.length, en)
  const number = (m: number) =>
    small
      ? m.toFixed(row.length < 1 ? 2 : 0).replace('.', en ? '.' : ',')
      : (m / 1000).toFixed(2).replace('.', en ? '.' : ',')
  return number(row.start) + ' – ' + number(row.end) + (small ? (en ? ' m' : ' м') : en ? ' km' : ' км')
}
export function findSplit(rows: Split[], x: number) {
  let lo = 0,
    hi = rows.length - 1
  while (lo < hi) {
    const i = (lo + hi) >>> 1
    if (rows[i].end <= x) lo = i + 1
    else hi = i
  }
  return lo
}

type Ctx = CanvasRenderingContext2D
// Один и тот же профиль печатается на карточке и ведёт за собой выделение в окне.
export function drawOverview(
  c: Ctx,
  track: Track,
  rows: Split[],
  current: Split,
  width: number,
  height: number,
) {
  const unit = width / track.distance,
    start = current.start * unit,
    end = current.end * unit
  const ink = direction(current),
    floor = height - 14
  c.save()

  const y = (v: number) => floor - 4 - ((v - track.min) / Math.max(1, track.max - track.min)) * (floor - 13)
  c.fillStyle = ink + '21'
  c.fillRect(start, 0, Math.max(1, end - start), height)
  c.beginPath()
  for (let n = 0; n < 5; n++) {
    c.moveTo((n * width) / 4, 0)
    c.lineTo((n * width) / 4, floor)
  }
  c.strokeStyle = '#acc9d348'
  c.setLineDash([2, 4])
  c.lineWidth = 1
  c.stroke()
  c.setLineDash([])
  const edge = new Path2D(),
    fill = new Path2D()
  let active = false,
    last = 0
  if (track.hasElevation) {
    for (const [i, p] of track.points.entries()) {
      const x = track.distances[i] * unit
      if (p.breakBefore || p.missingEle) {
        if (active) fill.lineTo(last, floor)
        active = false
      }
      if (p.missingEle) continue
      const Y = y(p.ele)
      if (!active) {
        edge.moveTo(x, Y)
        fill.moveTo(x, floor)
        active = true
      } else edge.lineTo(x, Y)
      fill.lineTo(x, Y)
      last = x
    }
    if (active) fill.lineTo(last, floor)
    const fog = c.createLinearGradient(0, 0, 0, floor)
    fog.addColorStop(0, '#d7e6ea58')
    fog.addColorStop(1, '#d7e6ea09')
    c.fillStyle = fog
    c.fill(fill)
    c.strokeStyle = '#d5e0e5'
    c.lineJoin = 'round'
    c.lineWidth = 1.6
    c.stroke(edge)
    c.save()
    c.beginPath()
    c.rect(start, 0, Math.max(1, end - start), floor)
    c.clip()
    c.fillStyle = ink + '84'
    c.fill(fill)
    c.strokeStyle = ink
    c.lineWidth = 2.6
    c.stroke(edge)
    c.restore()
  }
  // Сохраняем видимую границу каждого отрезка, пока хватает разрешения.
  let prev = -1
  for (const row of rows) {
    const right = row.end * unit
    if (Math.floor(right) === prev) continue
    const span = row.length * unit
    c.fillStyle = direction(row)
    c.globalAlpha = row.grade === null ? 0.38 : 0.38 + 0.62 * Math.min(1, Math.abs(row.grade) / 24)
    c.fillRect(row.start * unit, height - 9, Math.max(1, span - (span > 3 ? 1.7 : 0)), 7)
    prev = Math.floor(right)
  }
  c.globalAlpha = 1
  c.fillStyle = ink
  c.fillRect(start, height - 10, Math.max(2, end - start), 9)
  for (const x of [start, end]) {
    c.fillStyle = '#f6f7ed'
    c.fillRect(Math.max(0, Math.min(width - 1.6, x - 0.8)), 1, 1.6, height - 1)
    c.fillRect(Math.max(0, Math.min(width - 5, x - 2.5)), 0, 5, 4)
  }
  c.restore()
}

type Sheet = {
  model: Model
  heading: string
  track: Track
  section: Track
  rows: Split[]
  row: Split
  label: string
  view: Relief
  cam: Camera
  high: number
  en: boolean
}
export function renderSheet({
  model,
  heading,
  track,
  section,
  rows,
  row,
  label,
  view,
  cam,
  high,
  en,
}: Sheet) {
  const sheet = document.createElement('canvas')
  sheet.width = 1800
  sheet.height = 2250
  const c = sheet.getContext('2d')!
  const l = (ru: string, eng: string) => (en ? eng : ru)
  const paper = '#14242c',
    white = '#f4f7f1',
    gray = '#aec6cc',
    ink = direction(row)
  const txt = (
    value: string,
    x: number,
    y: number,
    size: number,
    color = white,
    width = 1550,
    mono = false,
    align: CanvasTextAlign = 'left',
  ) => {
    c.fillStyle = color
    c.font =
      (mono ? '540 ' : '780 ') + size + 'px "' + (mono ? 'JetBrains Mono Variable' : 'Manrope Variable') + '"'
    c.textAlign = align
    c.textBaseline = 'middle'
    c.letterSpacing = (mono ? 0.015 : -0.035) * size + 'px'
    const w = c.measureText(value).width
    if (w > width) {
      let short = Array.from(value)
      while (short.length > 1 && c.measureText(short.join('') + '…').width > width) short.pop()
      value = short.join('') + '…'
    }
    c.fillText(value, x, y, width)
  }
  const grad = c.createRadialGradient(1030, 895, 80, 900, 963, 1060)
  grad.addColorStop(0, '#375567')
  grad.addColorStop(1, paper)
  c.fillStyle = grad
  c.fillRect(0, 0, 1800, 2250)
  c.fillStyle = '#9fb9c335'
  for (let i = 40; i < 1800; i += 40) for (let j = 360; j < 1510; j += 40) c.fillRect(i, j, 3, 3)
  c.fillStyle = ink
  c.fillRect(95, 94, 23, 37)
  txt('Ridgecut', 142, 110, 50)
  txt(
    model.demo
      ? l('ДЕМО  /  РАЗБОР МАРШРУТА', 'DEMO  /  ROUTE BREAKDOWN')
      : l('РАЗБОР МАРШРУТА', 'ROUTE BREAKDOWN'),
    1705,
    114,
    31,
    gray,
    1040,
    true,
    'right',
  )
  txt(heading, 90, 246, 116, white, 1620)
  c.fillStyle = '#7798a2'
  c.fillRect(95, 350, 1610, 2)
  // Карточка показывает весь видимый трек даже при увеличенном масштабе редактора.
  c.save()
  c.beginPath()
  c.rect(0, 369, 1800, 1070)
  c.clip()
  const framing = { ...cam, zoom: 1, pitch: Math.min(cam.pitch, 0.7) }
  const zoomY = Math.min(high, 1.2)
  view.draw(c, {
    ...sectionFit(model, framing, zoomY, view.flat),
    cam: framing,
    zoomY,
    t: (row.start + row.end) / 2 / track.distance,
    highlight: section,
    line: ink,
    en,
    ratio: 2.55,
  })
  c.restore()
  txt(label.toLocaleUpperCase(), 95, 432, 30, gray, 950, true)
  txt(slope(row.grade, en), 88, 545, 143, ink, 740)
  txt(spanText(row, en), 96, 664, 35, white, 750, true)
  c.fillStyle = paper
  c.fillRect(0, 1450, 1800, 800)
  c.save()
  c.translate(96, 1502)
  c.scale(2.5, 2.5)
  drawOverview(c, track, rows, row, 643, 121)
  c.restore()
  txt('0', 96, 1846, 30, gray, 200, true)
  txt(labelDistance(track.distance, en), 1704, 1846, 30, gray, 600, true, 'right')
  const series = [
    [l('ДЛИНА', 'DISTANCE'), labelDistance(row.length, en)],
    [l('НАБОР', 'ASCENT'), row.gain === null ? '—' : meters(row.gain, en)],
    [l('СПУСК', 'DESCENT'), row.loss === null ? '—' : meters(row.loss, en)],
    [
      l('ПЕРЕПАД', 'CHANGE'),
      row.delta === null ? '—' : (Math.round(row.delta) > 0 ? '+' : '') + meters(row.delta, en),
    ],
  ]
  series.forEach(([key, value], i) => {
    txt(key, 96 + i * 410, 1956, 31, gray, 370, true)
    txt(value, 96 + i * 410, 2032, 65, white, 371)
  })
  c.fillStyle = '#7798a2'
  c.fillRect(95, 2125, 1610, 2)
  const credit = !model.field
    ? 'GPX'
    : model.demo === 'alps'
      ? 'Adapted from Copernicus EU-DEM · Mapzen'
      : model.demo
        ? 'Terrain · Mapzen, USGS'
        : 'Terrain · Mapzen / AWS Terrain Tiles'
  txt(credit, 96, 2184, 25, gray, 1500, true)
  return sheet
}
