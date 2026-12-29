import type { Note } from './notes.ts'
import { type Camera, type Model, type Style, dist, meters, regions, clamp } from './model.ts'
import type { Relief } from './relief.ts'
import { simplify } from './track.ts'
export const formats = ['4:5', '1:1', '9:16', '16:9'] as const
export type Format = (typeof formats)[number]
export type PosterProps = {
  notes: Note[]
  model: Model
  heading: string
  cam: Camera
  high: number
  line: string
  en: boolean
  theme: Style
  view: Relief
}
export function dimensions(format: Format, video = false) {
  const short = video ? 1080 : 2160
  const [x, y] = format.split(':').map(Number)
  return { width: (short * x) / Math.min(x, y), height: (short * y) / Math.min(x, y) }
}
function labelColor(theme: Style) {
  return theme === 'ink' ? '#f7faff' : '#1a252b'
}
export function compose(canvas: HTMLCanvasElement, props: PosterProps, video: boolean, orbit: boolean) {
  const { model, cam, high, line, en, theme, view } = props
  const track = simplify(model.track, 1500)
  const c = canvas.getContext('2d', { alpha: false })!
  const w = canvas.width,
    h = canvas.height,
    land = w > h,
    unit = Math.min(w, h) / 1000
  const u = (n: number) => unit * n
  const ink = labelColor(theme)
  const side = theme === 'ink' ? '#aabed2' : '#56666a'
  const l = (ru: string, eng: string) => (en ? eng : ru)
  const pad = u(60),
    right = w - pad
  const yLabel = land ? u(158) : h * 0.126
  const floor = h - u(135),
    base = land ? u(768) : floor - u(88)
  const left = land ? w * 0.39 : pad
  const bodyW = right - left
  const title = props.heading.trim() || 'Ridgecut'
  const label = (
    txt: string,
    x: number,
    y: number,
    size: number,
    weight = 650,
    color = ink,
    mono = false,
    max = w - pad * 2,
    align: CanvasTextAlign = 'left',
  ) => {
    c.font =
      weight +
      ' ' +
      u(size) +
      'px "' +
      (mono ? 'JetBrains Mono Variable' : 'Manrope Variable') +
      '", sans-serif'
    c.fillStyle = color
    c.textAlign = align
    c.textBaseline = 'middle'
    c.fillText(txt, x, y, max)
  }
  const rule = (y: number, x = pad, end = right) => {
    c.strokeStyle = theme === 'ink' ? '#405163' : '#bfcbcf'
    c.lineWidth = u(1.35)
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(end, y)
    c.stroke()
  }
  const values = [
    [l('Дистанция', 'Distance'), dist(track.distance, en)],
    [l('Набор высоты', 'Ascent'), track.hasElevation ? meters(track.ascent, en) : '—'],
    [l('Спуск', 'Descent'), track.hasElevation ? meters(track.descent, en) : '—'],
  ]
  const trace = new Path2D()
  track.points.forEach((p, i) => {
    const x = left + (bodyW * track.distances[i]) / track.distance,
      y = base - ((p.missingEle ? 0 : p.ele - track.min) / Math.max(track.max - track.min, 1)) * u(76)
    if (!i || p.breakBefore) trace.moveTo(x, y)
    else trace.lineTo(x, y)
  })
  const terrainTop = land ? u(100) : yLabel + u(94)
  const terrainBottom = land ? u(750) : base - u(90)
  const extent = terrainBottom - terrainTop
  const cx = land ? w * 0.68 : w * 0.5
  const scale = Math.min(land ? w * 0.397 : w * 0.657, extent / (0.57 + 0.55 * Math.sin(cam.pitch)))
  const cy = (terrainTop + terrainBottom) * 0.5 + scale * 0.048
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
  const bg = c.createLinearGradient(0, 0, w, h)
  bg.addColorStop(0, theme === 'ink' ? '#172734' : theme === 'atlas' ? '#fff9eb' : '#fafcfc')
  bg.addColorStop(1, theme === 'ink' ? '#0c1826' : theme === 'atlas' ? '#ede7d7' : '#e0e7e9')
  return (t: number) => {
    c.fillStyle = bg
    c.fillRect(0, 0, w, h)
    const travel = video ? clamp((t - 0.05) / 0.9) : 1
    const camera = { ...cam, zoom: 1, yaw: orbit && video ? cam.yaw - Math.cos(t * Math.PI) * 0.34 : cam.yaw }
    const notes = props.notes.filter((n) => !video || n.at <= travel)
    view.draw(c, {
      notes,
      x: cx,
      y: cy,
      scale,
      cam: camera,
      t: travel,
      ratio: u(1.32),
      zoomY: high,
      line,
      en,
    })
    c.save()
    c.translate(pad, u(51))
    c.scale(unit, unit)
    c.fillStyle = ink
    c.fill(new Path2D('M0 13 16 -14l5 8-12 19zM14 13 28 -10l14 23H32l-4-7-5 7z'))
    c.restore()
    label('Ridgecut', pad + u(51), u(50), 27, 820)
    label(region, right, u(52), 17, 550, side, true, w * 0.58, 'right')
    rule(u(86))
    const maxTitle = land ? w * 0.335 : w - 2 * pad
    let size = land ? 72 : Math.min(89, (70 * h) / w)
    c.font = '780 ' + u(size) + 'px "Manrope Variable"'
    if (c.measureText(title).width > maxTitle)
      size = Math.max(40, (size * maxTitle) / c.measureText(title).width)
    if (size <= 40 && c.measureText(title).width > maxTitle) {
      const words = Array.from(title),
        mid = Math.ceil(words.length / 2)
      label(words.slice(0, mid).join(''), pad, yLabel - u(21), size, 780, ink, false, maxTitle)
      label(words.slice(mid).join(''), pad, yLabel + u(22), size, 780, ink, false, maxTitle)
    } else label(title, pad, yLabel, size, 780, ink, false, maxTitle)
    if (video && notes.length) {
      const active = notes.at(-1)!
      label(
        notes.length + '  /  ' + active.title,
        pad,
        land ? u(223) : yLabel + u(75),
        25,
        720,
        ink,
        false,
        land ? w * 0.29 : w - 2 * pad,
      )
    } else if (!video) {
      notes.forEach((note, i) =>
        label(
          i + 1 + ' · ' + note.title,
          land ? pad : pad + (i * (w - 2 * pad)) / 3,
          land ? u(205 + 31 * i) : yLabel + u(74),
          19,
          670,
          ink,
          false,
          land ? w * 0.294 : w * 0.278,
        ),
      )
    }
    values.forEach(([key, value], i) => {
      const x = land ? pad : pad + (i * (w - 2 * pad)) / 3
      const y = land ? u(330 + 154 * i) : floor
      label(key, x, y, land ? 23 : 20, 620, side)
      label(value, x, y + u(44), land ? 46 : 37, 750, ink, false, land ? w * 0.27 : w * 0.28)
    })
    c.save()
    c.lineJoin = 'round'
    c.lineCap = 'round'
    c.strokeStyle = side
    c.lineWidth = u(2)
    c.stroke(trace)
    c.beginPath()
    c.rect(left - u(2), 0, bodyW * travel + u(4), h)
    c.clip()
    c.strokeStyle = line
    c.lineWidth = u(4.5)
    c.stroke(trace)
    c.restore()
    if (video)
      label(dist(track.distance * travel, en), right, base - u(97), 24, 700, ink, true, w * 0.4, 'right')
    rule(h - u(54))
    label(credit, pad, h - u(28), 14, 500, side, true, w * 0.62)
    label(
      'ridgecut  /  ' + (model.demo ? 'demo' : 'gpx'),
      right,
      h - u(28),
      14,
      550,
      side,
      true,
      w * 0.29,
      'right',
    )
  }
}
