import { type Track, type Point, at, crop, makeTrack } from './track.ts'
import { type Field, sample, project, widthMeters } from './terrain.ts'
export const demoIds = ['alps', 'fuji', 'canyon'] as const
export type Demo = (typeof demoIds)[number]
export type Model = { track: Track; field?: Field; demo?: Demo }
export type Style = 'natural' | 'atlas' | 'ink'
export type Camera = { yaw: number; pitch: number; zoom: number }
export const home: Camera = { yaw: 0.64, pitch: 0.535, zoom: 1 }
export const accent = '#ff4919'
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const titles = {
  alps: ['Маттерхорн', 'Matterhorn'],
  fuji: ['Фудзи', 'Mount Fuji'],
  canyon: ['Гранд-Каньон', 'Grand Canyon'],
}
export const regions = {
  alps: ['Швейцария / Италия', 'Switzerland / Italy'],
  fuji: ['Япония', 'Japan'],
  canyon: ['Аризона, США', 'Arizona, USA'],
}
export async function getDemo(demo: Demo): Promise<Model> {
  const url = './demos/' + demo
  const [json, data] = await Promise.all([fetch(url + '.json'), fetch(url + '.bin')])
  if (!json.ok || !data.ok) throw Error('demo')
  const { points, ...box } = await json.json()
  const field = { ...box, heights: new Int16Array(await data.arrayBuffer()) }
  if (field.heights.length !== field.size ** 2) throw Error('size')
  return { demo, track: makeTrack(titles[demo][1], points), field }
}
export function attachField(model: Model, field: Field): Model {
  const t = model.track
  if (t.hasElevation && !t.points.some((p) => p.missingEle)) return { ...model, field }
  const track = makeTrack(
    t.name,
    t.points.map((p) => {
      if (t.hasElevation && !p.missingEle) return p
      const { missingEle: _, ...known } = p
      return { ...known, ele: sample(field, p.lat, p.lon) }
    }),
  )
  return { ...model, field, track }
}
export function trimmed(model: Model, a: number, b: number): Model {
  return a === 0 && b === 1 ? model : { ...model, track: crop(model.track, a, b) }
}
export function extents(field: Field) {
  let low = Infinity,
    high = -Infinity
  for (const h of field.heights) {
    low = Math.min(low, h)
    high = Math.max(high, h)
  }
  const delta = Math.max(high - low, 1)
  const width = widthMeters(field)
  return { low, high, delta, width, scale: Math.min(0.33 / delta, 1.42 / width) }
}
export type XYZ = [number, number, number]
export function localProjector(model: Model) {
  const f = model.field
  if (f) {
    const { low, scale } = extents(f)
    return (pt: Point): XYZ => {
      const { x, y } = project(f, pt.lat, pt.lon)
      return [x - 0.5, (sample(f, pt.lat, pt.lon) - low) * scale, y - 0.5]
    }
  }
  // Для автономного просмотра разворачиваем долготу вокруг первой точки.
  const origin = model.track.points[0]
  const factor = Math.max(0.00001, Math.cos((origin.lat * Math.PI) / 180))
  const xy = (p: Point) => ({ x: (((p.lon - origin.lon + 540) % 360) - 180) * factor, z: origin.lat - p.lat })
  let l = Infinity,
    r = -Infinity,
    t = Infinity,
    b = -Infinity
  for (const p of model.track.points) {
    const { x, z } = xy(p)
    l = Math.min(l, x)
    r = Math.max(r, x)
    t = Math.min(t, z)
    b = Math.max(b, z)
  }
  const length = Math.max(r - l, b - t, 0.000001) * 1.21
  const h = Math.min(0.27 / Math.max(1, model.track.max - model.track.min), 3 / (111195 * length))
  return (pt: Point): XYZ => {
    const { x, z } = xy(pt)
    return [
      (x - (l + r) * 0.5) / length,
      pt.missingEle ? 0 : (pt.ele - model.track.min) * h,
      (z - (b + t) * 0.5) / length,
    ]
  }
}
export function profile(track: Track, n = 440) {
  const { min, max } = track
  return Array.from({ length: n + 1 }, (_, i) => (at(track, i / n).ele - min) / Math.max(1, max - min))
}
export function dist(m: number, en = false) {
  return (m / 1000).toFixed(2).replace('.', en ? '.' : ',') + (en ? ' km' : ' км')
}
export function meters(m: number, en = false) {
  return Math.round(m).toLocaleString('ru-RU') + (en ? ' m' : ' м')
}
