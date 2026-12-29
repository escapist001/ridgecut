export type Field = {
  west: number
  south: number
  east: number
  north: number
  size: number
  heights: Int16Array
}

type Bounds = Omit<Field, 'size' | 'heights'>
const radians = Math.PI / 180
const circle = 2 * Math.PI
const globe = 6378137 * circle
const latitude = (y: number) => Math.atan(Math.sinh((0.5 - y) * circle)) / radians
const pole = latitude(0)
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
const mercator = (lat: number) => 0.5 - Math.asinh(Math.tan(clamp(lat, -pole, pole) * radians)) / circle
const worldAt = (y: number) => globe / Math.cosh((0.5 - y) * circle)
const unwrap = (lon: number, near: number) => lon - 360 * Math.round((lon - near) / 360)

export function widthMeters(box: Bounds) {
  const y = (mercator(box.north) + mercator(box.south)) / 2
  return ((box.east - box.west) / 360) * worldAt(y)
}

export function boundsFor(points: { lat: number; lon: number }[]): Bounds {
  if (!points.length) throw new RangeError('Empty route')
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { lat, lon } of points) {
    if (!Number.isFinite(lat) || Math.abs(lat) > pole || !Number.isFinite(lon) || Math.abs(lon) > 180) {
      throw new RangeError('Route outside Web Mercator')
    }
    // Маршрут через 180° остаётся одним квадратом. Оборачиваем номера тайлов
    // при запросе, иначе короткий переход охватил бы почти всю планету.
    const x = unwrap(lon, points[0]!.lon) / 360
    const y = mercator(lat)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const span = Math.max(right - left, bottom - top)
  const meters = clamp(span * 1.4 * worldAt(cy), 2000, 250000)
  let side = meters / worldAt(cy)
  // У северной и южной кромки карты сдвигаем весь квадрат внутрь.
  // Смена центральной широты меняет и число метров на пиксель.
  for (let i = 0; i < 16 && (cy < side / 2 || cy > 1 - side / 2); i++) {
    side = meters / worldAt(clamp(cy, side / 2, 1 - side / 2))
  }
  if (side + 1e-12 < span) throw new RangeError('Route exceeds 250 km')
  const y = clamp(cy, side / 2, 1 - side / 2)
  return {
    west: (cx - side / 2) * 360,
    east: (cx + side / 2) * 360,
    north: latitude(y - side / 2),
    south: latitude(y + side / 2),
  }
}

export function project(box: Bounds, lat: number, lon: number) {
  const north = mercator(box.north)
  const longitude = unwrap(lon, (box.west + box.east) / 2)
  return {
    x: clamp((longitude - box.west) / (box.east - box.west), 0, 1),
    y: clamp((mercator(lat) - north) / (mercator(box.south) - north), 0, 1),
  }
}

function interpolate(data: Int16Array | Float32Array, width: number, x: number, y: number) {
  const col = Math.floor(x),
    row = Math.floor(y)
  const a = row * width + col
  const b = col + 1 < width ? a + 1 : a
  const offset = a + width < data.length ? width : 0
  const u = x - col
  const top = data[a]! * (1 - u) + data[b]! * u
  const bottom = data[a + offset]! * (1 - u) + data[b + offset]! * u
  return top + (bottom - top) * (y - row)
}

export function sample(field: Field, lat: number, lon: number) {
  const { x, y } = project(field, lat, lon)
  return interpolate(field.heights, field.size, x * (field.size - 1), y * (field.size - 1))
}

const tile = 256
const size = 512

function plan(box: Bounds) {
  const { west, south, east, north } = box
  if (
    ![west, south, east, north].every(Number.isFinite) ||
    east <= west ||
    east - west > 360 ||
    north <= south ||
    north > pole ||
    south < -pole
  )
    throw new RangeError('Invalid terrain bounds')
  // В PNG высота задана в центре пикселя. Учитываем соседей для
  // интерполяции у швов, в том числе если граница точно на стыке тайлов.
  for (let z = 14; z >= 0; z--) {
    const pixels = tile * 2 ** z
    const x0 = (west / 360 + 0.5) * pixels - 0.5
    const x1 = (east / 360 + 0.5) * pixels - 0.5
    const y0 = clamp(mercator(north) * pixels - 0.5, 0, pixels - 1)
    const y1 = clamp(mercator(south) * pixels - 0.5, 0, pixels - 1)
    const left = Math.floor(x0 / tile),
      top = Math.floor(y0 / tile)
    const cols = Math.floor(Math.ceil(x1) / tile) - left + 1
    const rows = Math.floor(Math.ceil(y1) / tile) - top + 1
    if (cols * rows <= 16) return { z, left, top, rows, cols, x0, x1, y0, y1 }
  }
  throw new RangeError('Invalid terrain bounds')
}

async function loadTile(z: number, x: number, y: number, signal: AbortSignal) {
  const n = 2 ** z
  const col = ((x % n) + n) % n
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${col}/${y}.png`
  const response = await fetch(url, {
    signal,
    mode: 'cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error(`Terrain tile HTTP ${response.status}`)
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' })
  try {
    signal.throwIfAborted()
    if (image.width !== tile || image.height !== tile) throw new Error('Invalid terrain tile')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = tile
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    ctx.drawImage(image, 0, 0)
    return ctx.getImageData(0, 0, tile, tile).data
  } finally {
    image.close()
  }
}

export async function fetchTerrain(
  bounds: Bounds,
  signal: AbortSignal,
  onProgress: (value: number) => void,
): Promise<Field> {
  signal.throwIfAborted()
  const { z, left, top, cols, rows, x0, x1, y0, y1 } = plan(bounds)
  const count = cols * rows,
    width = cols * tile
  const mosaic = new Float32Array(width * rows * tile)
  const cancel = new AbortController()
  const active = AbortSignal.any([signal, cancel.signal, AbortSignal.timeout(25000)])
  let next = 0,
    completed = 0

  async function worker() {
    while (next < count) {
      active.throwIfAborted()
      const index = next++
      const x = index % cols,
        y = Math.floor(index / cols)
      const rgba = await loadTile(z, left + x, top + y, active)
      active.throwIfAborted()
      // Террариум хранит метры в R и G, дробную часть в B. Округление
      // откладываем до пересчёта всей сетки, чтобы не получить ступени на швах.
      for (let row = 0; row < tile; row++) {
        let out = (y * tile + row) * width + x * tile
        let p = row * tile * 4
        for (let col = 0; col < tile; col++, p += 4) {
          if (!rgba[p + 3]) throw new Error('Missing terrain data')
          mosaic[out++] = rgba[p]! * 256 + rgba[p + 1]! + rgba[p + 2]! / 256 - 32768
        }
      }
      onProgress(++completed / count)
    }
  }

  onProgress(0)
  try {
    await Promise.all(Array.from({ length: Math.min(count, 4) }, worker))
    active.throwIfAborted()
  } finally {
    cancel.abort()
  }

  const heights = new Int16Array(size * size)
  for (let row = 0; row < size; row++) {
    const y = y0 - top * tile + ((y1 - y0) * row) / (size - 1)
    for (let col = 0; col < size; col++) {
      const x = x0 - left * tile + ((x1 - x0) * col) / (size - 1)
      heights[row * size + col] = Math.min(32767, Math.round(interpolate(mosaic, width, x, y)))
    }
  }
  return { ...bounds, size, heights }
}
