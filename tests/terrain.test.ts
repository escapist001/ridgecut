import assert from 'node:assert/strict'
import test from 'node:test'
import { boundsFor, fetchTerrain, project, sample, widthMeters } from '../src/terrain.ts'

const origin = boundsFor([{ lat: 0, lon: 0 }])
const near = (x: number, y: number, tolerance = 1e-8) => assert.ok(Math.abs(x - y) < tolerance, `${x} ≠ ${y}`)

test('a square in Mercator includes 20 percent margins on the longer axis', () => {
  const box = boundsFor([
    { lat: 70, lon: 10 },
    { lat: 70, lon: 10.1 },
  ])
  near(project(box, 70, 10).x, 1 / 7)
  near(project(box, 70, 10.1).x, 6 / 7)
  near(project(box, 70, 10.05).y, 0.5)
  const y = (degrees: number) => Math.asinh(Math.tan((degrees * Math.PI) / 180))
  near(y(box.north) - y(box.south), ((box.east - box.west) * Math.PI) / 180)
  near(widthMeters(box), ((0.14 * Math.PI) / 180) * 6378137 * Math.cos((70 * Math.PI) / 180))
})

test('the 2–250 km range never silently crops a route', () => {
  near(widthMeters(origin), 2000)
  const polar = boundsFor([{ lat: 85.051, lon: 2 }])
  assert.ok(polar.north <= 85.051129 && polar.north > 85.051)
  near(widthMeters(polar), 2000, 1e-5)
  near(
    widthMeters(
      boundsFor([
        { lat: 0, lon: 0 },
        { lat: 0, lon: 2 },
      ]),
    ),
    250000,
  )
  assert.throws(
    () =>
      boundsFor([
        { lat: 0, lon: 0 },
        { lat: 0, lon: 3 },
      ]),
    RangeError,
  )
  assert.throws(() => boundsFor([]), RangeError)
  for (const lat of [90, -90, NaN]) assert.throws(() => boundsFor([{ lat, lon: 0 }]), RangeError)
})

test('projection crosses the date line and sampling uses the nearest edge outside the field', () => {
  const box = boundsFor([
    { lat: 0, lon: 179.99 },
    { lat: 0, lon: -179.99 },
  ])
  assert.ok(widthMeters(box) < 3200)
  near(project(box, 0, -180).x, 0.5)
  assert.ok(project(box, 0, -179.99).x > project(box, 0, 179.99).x)
  const field = { ...box, size: 2, heights: new Int16Array([-2, 4, 6, 12]) }
  near(sample(field, box.north, box.west), -2)
  near(sample(field, box.south, box.east), 12)
  near(sample(field, 0, 180), 5)
  near(sample(field, 1, 180), 1)
})

test('tile decoding preserves signed elevation, fractional metres, orientation and seams', async (t) => {
  const requests: string[] = []
  let closed = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.match(url, /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/\d+\/\d+\/\d+\.png$/)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.referrerPolicy, 'no-referrer')
    assert.equal(init.body, undefined)
    requests.push(url)
    return new Response(url)
  })
  // Четыре синтетических тайла вокруг экватора и нулевого меридиана.
  // В каждом метре есть ещё 0,75 м: округление до интерполяции исказит швы.
  Object.assign(globalThis, {
    createImageBitmap: async (blob: Blob) => {
      const [x, y] = (await blob.text()).slice(0, -4).split('/').slice(-2).map(Number)
      const encoded = 32768 - 101 + (x! >= 8192 ? 200 : 0) + (y! >= 8192 ? 400 : 0)
      const data = new Uint8ClampedArray(256 * 256 * 4)
      for (let i = 0; i < data.length; i += 4) data.set([encoded >> 8, encoded & 255, 192, 255], i)
      return {
        width: 256,
        height: 256,
        data,
        close() {
          closed++
        },
      }
    },
    document: {
      createElement() {
        let image: unknown
        return {
          getContext: () => ({
            drawImage: (img: unknown) => {
              image = img
            },
            getImageData: () => image,
          }),
        }
      },
    },
  })
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'createImageBitmap')
  })
  const progress: number[] = []
  const field = await fetchTerrain(origin, new AbortController().signal, (p) => progress.push(p))
  assert.equal(field.size, 512)
  assert.equal(field.heights.length, 512 * 512)
  assert.equal(new Set(requests).size, 4)
  assert.equal(closed, 4)
  assert.deepEqual(progress, [0, 0.25, 0.5, 0.75, 1])
  const h = field.heights
  assert.deepEqual([h[0], h[511], h[h.length - 512], h[h.length - 1]], [-100, 100, 300, 500])
  assert.ok(h[255]! > -100 && h[256]! < 100)
  near(sample(field, 0, 0), 200, 1)

  requests.length = 0
  const crossing = boundsFor([
    { lat: 0, lon: 179 },
    { lat: 0, lon: -179 },
  ])
  await fetchTerrain(crossing, new AbortController().signal, () => {})
  assert.ok(requests.length > 1 && requests.length <= 16)
  assert.equal(new Set(requests).size, requests.length)
  for (const url of requests) {
    const [z, x, y] = url.slice(0, -4).split('/').slice(-3).map(Number)
    assert.ok(z! <= 14 && x! >= 0 && x! < 2 ** z! && y! >= 0 && y! < 2 ** z!)
  }
})

test('cancellation interrupts pending requests and prevents further downloads', async (t) => {
  const abort = new AbortController()
  const signals: AbortSignal[] = []
  t.mock.method(globalThis, 'fetch', (_url: string, { signal }: { signal: AbortSignal }) => {
    signals.push(signal)
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  })
  const pending = fetchTerrain(origin, abort.signal, () => {})
  abort.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(
    fetchTerrain(origin, abort.signal, () => {}),
    { name: 'AbortError' },
  )
  assert.equal(signals.length, 4)
  assert.ok(signals.every((signal) => signal.aborted))
})

test('HTTP and timeout errors reject without fabricating a flat terrain', async (t) => {
  const { signal } = new AbortController()
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  await assert.rejects(
    fetchTerrain(origin, signal, () => {}),
    /503/,
  )
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort(new DOMException('Timeout', 'TimeoutError')))
  await assert.rejects(
    fetchTerrain(origin, signal, () => {}),
    { name: 'TimeoutError' },
  )
})
