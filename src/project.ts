import type { Camera, Model, Style } from './model.ts'
import type { Note, Range } from './notes.ts'
import { widthMeters, type Field } from './terrain.ts'
import { makeTrack, type Point } from './track.ts'

export type Project = {
  full: Model
  clip: Range
  places: Note[]
  name: string
  cam: Camera
  theme: Style
  line: string
  high: number
  t: number
  speed: number
  cached?: { range: Range; field: Field }
}

type Grid = Omit<Field, 'heights'>
type Manifest = Omit<Project, 'full' | 'cached'> & {
  track: string
  count: number
  demo?: Model['demo']
  field?: Grid
  cached?: { range: Range; field: Grid | 'full' }
}

// Версия 1, little-endian. За сигнатурой идут версия (u16), длина JSON (u16)
// и Adler-32 (u32). Затем метаданные UTF-8, точки и сетки высот Int16.
// В JSON нет больших массивов, ссылок на файлы или адресов тайлов.
const signature = new TextEncoder().encode('RIDGECUT')
const header = 16
const version = 1
const maxBytes = 8 * 1024 * 1024
const maxManifest = 8192
const pointBytes = 25
const maxLatitude = Math.atan(Math.sinh(Math.PI)) / (Math.PI / 180)

function check(valid: unknown): asserts valid {
  if (!valid) throw new RangeError('Invalid Ridgecut project')
}

function record(value: unknown, keys: string) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  const allowed = keys.split(' ')
  check(Object.keys(value).every((key) => allowed.includes(key)))
  return value as Record<string, unknown>
}

function number(value: unknown, min: number, max: number) {
  check(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max)
  return value
}

function text(value: unknown, limit: number, empty = false) {
  check(typeof value === 'string' && Array.from(value).length <= limit)
  check((empty || value.trim()) && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value))
  return value
}

function range(value: unknown): Range {
  check(Array.isArray(value) && value.length === 2)
  const a = number(value[0], 0, 1)
  const b = number(value[1], 0, 1)
  check(b - a >= 0.01 - 1e-12)
  return [a, b]
}

function grid(value: unknown): Grid {
  const d = record(value, 'west east north south size')
  const size = number(d.size, 2, 1024)
  // Квадрат трека через линию перемены дат может выходить за ±180°.
  const west = number(d.west, -360, 360)
  const east = number(d.east, -360, 360)
  const north = number(d.north, -maxLatitude, maxLatitude)
  const south = number(d.south, -maxLatitude, maxLatitude)
  check(Number.isInteger(size) && north - south > 1e-7 && east - west > 1e-7)
  const result = { west, east, north, south, size }
  check(widthMeters(result) <= 250001)
  return result
}

function manifest(value: unknown): Manifest {
  const m = record(value, 'track count demo field clip places name cam theme line high t speed cached')
  const count = number(m.count, 2, 100000)
  check(Number.isInteger(count))
  const cam = record(m.cam, 'yaw pitch zoom')
  const { theme, line, speed, demo } = m
  check(theme === 'natural' || theme === 'atlas' || theme === 'ink')
  check(typeof line === 'string' && /^#[a-f0-9]{6}$/i.test(line))
  check(speed === 0.5 || speed === 1 || speed === 2 || speed === 4)
  check(demo === undefined || demo === 'alps' || demo === 'fuji' || demo === 'canyon')
  check(Array.isArray(m.places) && m.places.length <= 3)
  const places = m.places.map((item) => {
    const note = record(item, 'at title')
    return { at: number(note.at, 0, 1), title: text(note.title, 28) }
  })
  check(new Set(places.map((note) => note.at)).size === places.length)
  const field = m.field === undefined ? undefined : grid(m.field)
  check(!demo || field)
  let cached: Manifest['cached']
  if (m.cached !== undefined) {
    const entry = record(m.cached, 'field range')
    check(entry.field !== 'full' || field)
    cached = { range: range(entry.range), field: entry.field === 'full' ? 'full' : grid(entry.field) }
  }
  return {
    track: text(m.track, 120),
    count,
    demo,
    field,
    cached,
    clip: range(m.clip),
    places,
    name: text(m.name, 60, true),
    cam: {
      yaw: number(cam.yaw, -Number.MAX_VALUE, Number.MAX_VALUE),
      pitch: number(cam.pitch, 0.15, 1.52),
      zoom: number(cam.zoom, 0.6, 2.1),
    },
    theme,
    line,
    high: number(m.high, 0.5, 1.7),
    t: number(m.t, 0, 1),
    speed,
  }
}

function gridBytes(f?: Grid | 'full') {
  return !f || f === 'full' ? 0 : f.size * f.size * 2
}

function fileSize(m: Manifest, jsonLength: number) {
  check(jsonLength > 0 && jsonLength <= maxManifest)
  return header + jsonLength + pointBytes * m.count + gridBytes(m.field) + gridBytes(m.cached?.field)
}

// Контрольная сумма ловит обрыв или порчу координат и высот. Структуру
// и диапазоны значений проверяем отдельно даже при совпадении суммы.
function checksum(bytes: Uint8Array) {
  let a = 1,
    b = 0
  for (let i = header; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65521
    b = (b + a) % 65521
  }
  return b * 65536 + a
}

function describe(field: Field) {
  const { west, east, north, south, size, heights } = field
  check(heights instanceof Int16Array && heights.length === size * size)
  return { west, east, north, south, size }
}

export function encodeProject(p: Project): Blob {
  const { full, cached, clip, places, name, cam, theme, line, high, t, speed } = p
  const { track, field, demo } = full
  const m = manifest({
    track: track.name,
    count: track.points.length,
    demo,
    field: field && describe(field),
    cached: cached && {
      range: cached.range,
      field: cached.field === field ? 'full' : describe(cached.field),
    },
    clip,
    places,
    name,
    cam,
    theme,
    line,
    high,
    t,
    speed,
  })
  const json = new TextEncoder().encode(JSON.stringify(m))
  const bytes = new Uint8Array(fileSize(m, json.length))
  const view = new DataView(bytes.buffer)
  bytes.set(signature)
  view.setUint16(8, version, true)
  view.setUint16(10, json.length, true)
  bytes.set(json, header)
  let offset = header + json.length
  for (const point of track.points) {
    view.setFloat64(offset, number(point.lat, -90, 90), true)
    view.setFloat64(offset + 8, number(point.lon, -180, 180), true)
    view.setFloat64(offset + 16, number(point.ele, -100000, 100000), true)
    view.setUint8(offset + 24, (point.breakBefore ? 1 : 0) | (point.missingEle ? 2 : 0))
    offset += pointBytes
  }
  function writeGrid(f: Field) {
    for (const h of f.heights) {
      view.setInt16(offset, h, true)
      offset += 2
    }
  }
  if (field) writeGrid(field)
  if (cached && cached.field !== field) writeGrid(cached.field)
  view.setUint32(12, checksum(bytes), true)
  return new Blob([bytes], { type: 'application/octet-stream' })
}

export async function decodeProject(file: Blob): Promise<Project> {
  check(file.size >= header && file.size <= maxBytes)
  const bytes = new Uint8Array(await file.arrayBuffer())
  check(bytes.length === file.size && signature.every((v, i) => bytes[i] === v))
  const view = new DataView(bytes.buffer)
  if (view.getUint16(8, true) !== version) throw new RangeError('Unsupported Ridgecut project version')
  const length = view.getUint16(10, true)
  check(length <= maxManifest && header + length <= bytes.length)
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(header, header + length))
  const m = manifest(JSON.parse(json))
  check(fileSize(m, length) === bytes.length && view.getUint32(12, true) === checksum(bytes))

  let offset = header + length
  const points: Point[] = []
  for (let i = 0; i < m.count; i++) {
    const point: Point = {
      lat: view.getFloat64(offset, true),
      lon: view.getFloat64(offset + 8, true),
      ele: number(view.getFloat64(offset + 16, true), -100000, 100000),
    }
    const flags = view.getUint8(offset + 24)
    check(flags <= 3 && (i > 0 || !(flags & 1)))
    if (flags & 1) point.breakBefore = true
    if (flags & 2) point.missingEle = true
    // В нормализованном треке высота отсутствует только у целого отрезка.
    if (point.missingEle) check(point.ele === 0)
    if (i && !point.breakBefore) check(point.missingEle === points[i - 1]!.missingEle)
    points.push(point)
    offset += pointBytes
  }
  // Расстояния и статистику вычисляем заново по полному маршруту.
  // Пересчёт не должен выбросить одиночную точку или склеить дубликаты.
  const track = makeTrack(m.track, points)
  check(track.points.length === m.count)
  function readGrid(box: Grid): Field {
    const heights = new Int16Array(box.size * box.size)
    for (let i = 0; i < heights.length; i++) {
      heights[i] = view.getInt16(offset, true)
      offset += 2
    }
    return { ...box, heights }
  }
  const full: Model = { track }
  if (m.field) full.field = readGrid(m.field)
  if (m.demo) full.demo = m.demo
  const { clip, places, name, cam, theme, line, high, t, speed } = m
  const result: Project = { full, clip, places, name, cam, theme, line, high, t, speed }
  if (m.cached) {
    const { range, field } = m.cached
    result.cached = { range, field: field === 'full' ? full.field! : readGrid(field) }
  }
  return result
}
