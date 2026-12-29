import { SaxesParser } from 'saxes'

export type Point = { lat: number; lon: number; ele: number; breakBefore?: boolean; missingEle?: true }
export type Track = {
  name: string
  points: Point[]
  distances: number[]
  distance: number
  ascent: number
  descent: number
  min: number
  max: number
  hasElevation: boolean
}

type Sample = Omit<Point, 'ele'> & { ele: number | null }
const earth = 6_371_008.8
const rad = Math.PI / 180
const maxPoints = 100_000
const maxBytes = 12 * 1024 * 1024
const tooMany = 'В маршруте больше 100 000 точек. Раздели его на несколько файлов.'
const tooShort = 'Нужны хотя бы две разные точки на одном участке маршрута.'

function nameOf(name: string) {
  const clean = name
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  return Array.from(clean).slice(0, 120).join('') || 'Маршрут GPX'
}

// На переходе через 180° идём короткой дугой, без оборота вокруг Земли.
function longitude(delta: number) {
  return delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta
}

function metres(a: Point, b: Point) {
  const lat = Math.sin(((b.lat - a.lat) * rad) / 2)
  const lon = Math.sin((longitude(b.lon - a.lon) * rad) / 2)
  const h = lat * lat + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * lon * lon
  return 2 * earth * Math.asin(Math.sqrt(Math.min(1, h)))
}

function summary(name: string, points: Point[], distances: number[]): Track {
  let min = Infinity,
    max = -Infinity,
    ascent = 0,
    descent = 0
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    if (p.missingEle) continue
    min = Math.min(min, p.ele)
    max = Math.max(max, p.ele)
    if (!i || p.breakBefore || points[i - 1]!.missingEle) continue
    const change = p.ele - points[i - 1]!.ele
    if (change > 0) ascent += change
    else descent -= change
  }
  const hasElevation = min !== Infinity
  return {
    name,
    points,
    distances,
    distance: distances[distances.length - 1]!,
    ascent,
    descent,
    min: hasElevation ? min : 0,
    max: hasElevation ? max : 0,
    hasElevation,
  }
}

function normalize(name: string, raw: Sample[], useElevation: boolean): Track {
  if (raw.length > maxPoints) throw new RangeError(tooMany)
  const points: Point[] = []
  const distances: number[] = []
  let distance = 0
  for (let start = 0; start < raw.length;) {
    const first = points.length
    let next = start
    do {
      const sample = raw[next++]!
      const { lat, lon } = sample
      if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
        throw new RangeError('Проверь широту и долготу точки ' + next + '.')
      }
      const elevation = useElevation && !sample.missingEle ? sample.ele : null
      if (elevation != null && (!Number.isFinite(elevation) || Math.abs(elevation) > 100_000)) {
        throw new RangeError('Проверь высоту точки ' + next + '.')
      }
      const point: Point = { lat, lon, ele: elevation ?? NaN }
      if (points.length > first) {
        const previous = points[points.length - 1]!
        const length = metres(previous, point)
        if (length < 1e-6) {
          if (Number.isNaN(previous.ele)) previous.ele = point.ele
          continue
        }
        distance += length
      } else if (first) point.breakBefore = true
      points.push(point)
      distances.push(distance)
    } while (next < raw.length && !raw[next]!.breakBefore)
    start = next

    // Одинокую отметку GPS нельзя соединять с соседним участком.
    if (points.length === first + 1) {
      points.pop()
      distances.pop()
      continue
    }

    // Пропуски заполняем по пройденному пути внутри одного участка.
    // На краях берём ближайший замер. Отдельная метка на пустом участке
    // отличает отсутствие данных от реальной отметки на уровне моря.
    let known = -1
    for (let i = first; i < points.length; i++) {
      const elevation = points[i]!.ele
      if (Number.isNaN(elevation)) continue
      if (known < 0) {
        for (let j = first; j < i; j++) points[j]!.ele = elevation
      } else {
        const before = points[known]!.ele
        for (let j = known + 1; j < i; j++) {
          const t = (distances[j]! - distances[known]!) / (distances[i]! - distances[known]!)
          points[j]!.ele = before + (elevation - before) * t
        }
      }
      known = i
    }
    const last = known < 0 ? 0 : points[known]!.ele
    for (let i = Math.max(first, known + 1); i < points.length; i++) {
      points[i]!.ele = last
      if (known < 0) points[i]!.missingEle = true
    }
  }
  if (!distance) throw new RangeError(tooShort)
  return summary(nameOf(name), points, distances)
}

export function makeTrack(name: string, points: Point[], hasElevation = true): Track {
  return normalize(name, points, hasElevation)
}

function decimal(text: string | undefined) {
  const value = text?.trim()
  return value && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) ? Number(value) : NaN
}

export function parseGPX(xml: string): Track {
  if (typeof xml !== 'string' || !xml.length) throw new Error('GPX-файл пуст.')
  if (xml.length > maxBytes || new TextEncoder().encode(xml).length > maxBytes) {
    throw new RangeError('Размер GPX-файла превышает 12 МиБ.')
  }
  if (!xml.trim()) throw new Error('GPX-файл пуст.')
  const tracks: Sample[] = [],
    routes: Sample[] = []
  const parser = new SaxesParser({ xmlns: true })
  const stack: string[] = []
  let namespace = ''
  let newSegment = false
  let point: Sample | undefined
  let text = ''
  let trackName = '',
    routeName = '',
    metadataName = ''
  // Пропускаем расширения целиком. Вложенные точки Garmin и высоты
  // датчиков не должны попасть в геометрию самого маршрута.
  const allowed: Record<string, string[]> = {
    gpx: ['metadata', 'name', 'trk', 'rte'],
    metadata: ['name'],
    trk: ['name', 'trkseg'],
    trkseg: ['trkpt'],
    rte: ['name', 'rtept'],
    trkpt: ['ele'],
    rtept: ['ele'],
  }
  parser.on('doctype', () => {
    throw new RangeError('GPX с объявлением DOCTYPE не поддерживается.')
  })
  parser.on('opentag', (tag) => {
    if (stack.length >= 64) throw new RangeError('Слишком много вложенных элементов в GPX.')
    let key = tag.local
    if (!stack.length) {
      if (key !== 'gpx') throw new RangeError('Выбери файл GPX с маршрутом или треком.')
      namespace = tag.uri
    } else {
      const parent = stack[stack.length - 1]!
      if (tag.uri !== namespace || !allowed[parent]?.includes(key)) key = ''
    }
    stack.push(key)
    if (key === 'name' || key === 'ele') text = ''
    if (key === 'trkseg' || key === 'rte') newSegment = true
    if (key === 'trkpt' || key === 'rtept') {
      if (tracks.length + routes.length >= maxPoints) throw new RangeError(tooMany)
      point = { lat: decimal(tag.attributes.lat?.value), lon: decimal(tag.attributes.lon?.value), ele: null }
      if (newSegment) point.breakBefore = true
      newSegment = false
      ;(key === 'trkpt' ? tracks : routes).push(point)
    }
  })
  function append(value: string) {
    const key = stack[stack.length - 1]
    if (key === 'name' || key === 'ele') {
      text += value
      if (text.length > 4096) throw new RangeError('Слишком длинное название или значение высоты в GPX.')
    }
  }
  parser.on('text', append)
  parser.on('cdata', append)
  parser.on('closetag', () => {
    const key = stack.pop()
    if (key === 'name' && text.trim()) {
      const parent = stack[stack.length - 1]
      if (parent === 'trk') trackName ||= text.trim()
      else if (parent === 'rte') routeName ||= text.trim()
      else metadataName ||= text.trim()
    }
    if (key === 'ele' && point && text.trim()) point.ele = decimal(text)
    if (key === 'trkpt' || key === 'rtept') point = undefined
  })
  try {
    parser.write(xml).close()
  } catch (error) {
    if (error instanceof RangeError) throw error
    throw new Error('Не удалось прочитать XML. Проверь, что GPX-файл загружен целиком.')
  }
  if (!tracks.length && !routes.length) throw new Error('В GPX нет точек трека или маршрута.')
  // В одном файле часто лежат и запланированный маршрут, и фактическая запись.
  return tracks.length
    ? normalize(trackName || metadataName, tracks, true)
    : normalize(routeName || metadataName, routes, true)
}

function fraction(value: number) {
  if (!Number.isFinite(value)) throw new RangeError('Проверь границы участка.')
  return Math.max(0, Math.min(1, value))
}

function between(track: Track, i: number, target: number): Point {
  const a = track.points[i - 1]!,
    b = track.points[i]!
  const start = track.distances[i - 1]!,
    end = track.distances[i]!
  if (target <= start || target >= end) {
    const point = { ...(target <= start ? a : b) }
    // После обрезки первая оставшаяся точка начинает маршрут, даже
    // если до неё в исходной записи был разрыв.
    delete point.breakBefore
    return point
  }
  const t = (target - start) / (end - start)
  const point: Point = {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: longitude(a.lon + longitude(b.lon - a.lon) * t),
    ele: a.ele + (b.ele - a.ele) * t,
  }
  if (a.missingEle && b.missingEle) point.missingEle = true
  return point
}

function locate(track: Track, t: number) {
  const target = fraction(t) * track.distance
  // После пересчёта доли обратно в метры на стыке двух участков иногда
  // остаётся дробь нанометра. Не возвращаем из-за неё отрезанную часть пути.
  const tolerance = 4 * Number.EPSILON * target
  let low = 1,
    high = track.points.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if (track.distances[mid]! <= target + tolerance) low = mid + 1
    else high = mid
  }
  const before = track.distances[low - 1]!,
    after = track.distances[low]!
  const distance =
    Math.abs(before - target) <= tolerance ? before : Math.abs(after - target) <= tolerance ? after : target
  return { index: low, distance }
}

// В начале нового сегмента стоят две разные точки с одним километражем.
// Интерполяция выбирает вторую, а обрезка справа сохраняет первую.
export function isJoin(track: Track, t: number) {
  const { index, distance } = locate(track, t)
  return Boolean(track.points[index - 1]?.breakBefore && track.distances[index - 1] === distance)
}

export function at(track: Track, t: number): Point {
  const { index, distance } = locate(track, t)
  return between(track, index, distance)
}

export function crop(track: Track, start: number, end: number): Track {
  const from = locate(track, start).distance
  const to = locate(track, end).distance
  if (from >= to) throw new RangeError('Начало участка должно быть раньше конца.')
  if (!from && to === track.distance) return track
  const points: Point[] = [],
    distances: number[] = []
  for (let i = 1; i < track.points.length; i++) {
    if (track.points[i]!.breakBefore) continue
    const left = Math.max(from, track.distances[i - 1]!)
    const right = Math.min(to, track.distances[i]!)
    if (left >= right) continue
    if (!points.length || track.points[i - 1]!.breakBefore) {
      const p = between(track, i, left)
      if (points.length) p.breakBefore = true
      points.push(p)
      distances.push(left - from)
    }
    points.push(between(track, i, right))
    distances.push(right - from)
  }
  return summary(track.name, points, distances)
}

// Выбираем точки по площади треугольника в плане и на профиле высоты.
// Так поворот тропы и узкая вершина сохраняются лучше, чем при шаге через N точек.
export function simplify(track: Track, limit: number): Track {
  if (!Number.isFinite(limit) || limit < 2) throw new RangeError('Для маршрута нужны хотя бы две точки.')
  const { points, distances } = track
  if (points.length <= limit) return track
  const ends = [0]
  for (let i = 1; i < points.length; i++) if (points[i]!.breakBefore) ends.push(i)
  ends.push(points.length)
  const required = 2 * (ends.length - 1)
  const budget = Math.max(0, Math.floor(limit) - required)
  const available = points.length - required
  if (available === 0) return track
  const selected: number[] = []
  let used = 0
  for (let s = 1; s < ends.length; s++) {
    const first = ends[s - 1]!,
      last = ends[s]! - 1
    selected.push(first)
    const target = Math.round(((ends[s]! - 2 * s) * budget) / available)
    const buckets = target - used
    used = target
    let prev = first
    for (let j = 0; j < buckets; j++) {
      const begin = first + 1 + Math.floor((j * (last - first - 1)) / buckets)
      const stop = first + 1 + Math.floor(((j + 1) * (last - first - 1)) / buckets)
      const a = points[prev]!,
        b = points[stop]!
      const scale = Math.cos(a.lat * rad)
      const dx = longitude(b.lon - a.lon) * rad * earth * scale
      const dy = (b.lat - a.lat) * rad * earth
      const length = distances[stop]! - distances[prev]!
      let best = begin,
        score = -1
      for (let i = begin; i < stop; i++) {
        const c = points[i]!
        const x = longitude(c.lon - a.lon) * rad * earth * scale
        const y = (c.lat - a.lat) * rad * earth
        const area =
          Math.abs(dx * y - dy * x) +
          Math.abs(length * (c.ele - a.ele) - (distances[i]! - distances[prev]!) * (b.ele - a.ele))
        if (area > score) {
          best = i
          score = area
        }
      }
      selected.push(best)
      prev = best
    }
    selected.push(last)
  }
  // Это выборка для отрисовки. Расстояния и статистику исходного пути сохраняем.
  return { ...track, points: selected.map((i) => points[i]!), distances: selected.map((i) => distances[i]!) }
}
