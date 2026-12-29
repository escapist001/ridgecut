import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { trimmed } from '../src/model.ts'
import { within } from '../src/notes.ts'
import { decodeProject, encodeProject, type Project } from '../src/project.ts'
import { boundsFor, type Field } from '../src/terrain.ts'
import { makeTrack, type Point } from '../src/track.ts'

function fixture(): Project {
  const track = makeTrack('Переход', [
    { lat: 50, lon: 179.99, ele: -25.375 },
    { lat: 50.005, lon: -179.999, ele: 0 },
    { lat: 50.01, lon: -179.991, ele: 0, missingEle: true, breakBefore: true },
    { lat: 50.02, lon: -179.98, ele: 0, missingEle: true },
  ])
  return {
    full: { track },
    clip: [0.2, 0.8],
    places: [
      { at: 0, title: 'Старт' },
      { at: 0.5, title: 'Тропа' },
      { at: 1, title: 'Финиш' },
    ],
    name: 'Мой маршрут ⛰',
    cam: { yaw: -9.12345, pitch: 0.15, zoom: 2.1 },
    theme: 'ink',
    line: '#aB107C',
    high: 1.7,
    t: 0.6,
    speed: 4,
  }
}

function grid(points: Point[]): Field {
  return { ...boundsFor(points), size: 2, heights: new Int16Array([-48, 0, 713, 1288]) }
}

test('a project keeps both sides of the trim, segment breaks and hidden notes offline', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const original = fixture()
  const file = encodeProject(original)
  const copy = await decodeProject(file)
  assert.deepEqual(copy, original)
  assert.deepEqual(
    within(copy.places, copy.clip, copy.full.track).map((n) => n.title),
    ['Тропа'],
  )
  assert.equal(trimmed(copy.full, 0, 1).track.points.length, 4)
  assert.equal(copy.full.track.hasElevation, true)
  assert.equal(copy.full.track.points[2]!.missingEle, true)
  assert.deepEqual(await encodeProject(copy).arrayBuffer(), await file.arrayBuffer())
})

test('a local field for a trimmed section remains separate from the full route', async () => {
  const p = fixture()
  const section = trimmed(p.full, ...p.clip)
  p.cached = { range: p.clip, field: grid(section.track.points) }
  const copy = await decodeProject(encodeProject(p))
  assert.deepEqual(copy, p)
  assert.equal(copy.full.field, undefined)
  assert.ok(copy.cached!.field.east > 180)
  copy.cached!.field.heights.fill(0)
  assert.equal(p.cached.field.heights[0], -48)
})

test('the 1024² Matterhorn field is embedded once, without fetching a demo by name', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const base = new URL('../public/demos/', import.meta.url)
  const { points, ...box } = JSON.parse(readFileSync(new URL('alps.json', base), 'utf8'))
  const bytes = readFileSync(new URL('alps.bin', base))
  const heights = new Int16Array(bytes.length / 2)
  for (let i = 0; i < heights.length; i++) heights[i] = bytes.readInt16LE(i * 2)
  const field = { ...box, heights }
  const p = fixture()
  p.full = { demo: 'alps', track: makeTrack('Matterhorn', points), field }
  p.cached = { range: [0, 1], field }
  p.clip = [0, 1]
  p.name = ''
  const file = encodeProject(p)
  assert.ok(file.size > bytes.length && file.size < bytes.length + 20000)
  const copy = await decodeProject(file)
  assert.deepEqual(copy, p)
  assert.equal(copy.full.field, copy.cached!.field)
})

test('view limits, all playback speeds and custom colours survive saving', async () => {
  for (const speed of [0.5, 1, 2, 4]) {
    const p = fixture()
    p.speed = speed
    p.cam = { pitch: 1.52, zoom: 0.6, yaw: Math.PI * 80 }
    p.clip = [0.99, 1]
    p.t = speed < 1 ? 0 : 1
    p.high = 0.5
    p.theme = speed === 2 ? 'natural' : 'atlas'
    p.line = speed === 1 ? '#ffffff' : '#000000'
    p.full.field = grid(p.full.track.points)
    assert.deepEqual(await decodeProject(encodeProject(p)), p)
  }
})

test('rejects oversize, wrong version, truncation, surplus bytes and damaged terrain', async () => {
  class Oversized extends Blob {
    get size() {
      return 8 * 1024 * 1024 + 1
    }
    async arrayBuffer(): Promise<ArrayBuffer> {
      return assert.fail('Size must be checked before reading')
    }
  }
  const p = fixture()
  p.full.field = grid(p.full.track.points)
  const file = encodeProject(p)
  const bytes = new Uint8Array(await file.arrayBuffer())
  await assert.rejects(decodeProject(new Oversized()), RangeError)
  await assert.rejects(decodeProject(new Blob(['Not a project file'])), RangeError)
  await assert.rejects(decodeProject(file.slice(0, -1)), RangeError)
  await assert.rejects(decodeProject(new Blob([file, '!'])), RangeError)
  bytes[8] = 2
  await assert.rejects(decodeProject(new Blob([bytes])), /version/)
  bytes[8] = 1
  bytes[bytes.length - 1] = 0
  await assert.rejects(decodeProject(new Blob([bytes])), RangeError)
})

// Подменяем содержимое вместе с контрольной суммой. Проверки метаданных
// и координат должны работать и для файла, который собрали вручную.
async function forged(changes: Record<string, unknown>, edit?: (points: DataView) => void) {
  const source = new Uint8Array(await encodeProject(fixture()).arrayBuffer())
  const offset = 16 + new DataView(source.buffer).getUint16(10, true)
  const m = JSON.parse(new TextDecoder().decode(source.subarray(16, offset)))
  const json = new TextEncoder().encode(JSON.stringify({ ...m, ...changes }))
  const bytes = new Uint8Array(16 + json.length + source.length - offset)
  bytes.set(source.subarray(0, 10))
  bytes.set(json, 16)
  bytes.set(source.subarray(offset), 16 + json.length)
  const header = new DataView(bytes.buffer)
  header.setUint16(10, json.length, true)
  edit?.(new DataView(bytes.buffer, 16 + json.length))
  let a = 1,
    b = 0
  for (const v of bytes.subarray(16)) {
    a = (a + v) % 65521
    b = (a + b) % 65521
  }
  header.setUint32(12, b * 65536 + a, true)
  return new Blob([bytes])
}

test('rejects forged metadata even if its checksum is valid', async () => {
  assert.deepEqual(await decodeProject(await forged({})), fixture())
  for (const changes of [
    { theme: 'invalid' },
    { line: 'url(https://example.com)' },
    { line: '#abc' },
    { cam: { pitch: 2, zoom: 1, yaw: 0 } },
    { speed: 10 },
    { high: 0 },
    { t: -1 },
    { clip: [1, 0] },
    { clip: [0, 0.00001] },
    { name: 'a'.repeat(61) },
    { count: 100001 },
    { places: [...fixture().places, { at: 0.4, title: 'Лишняя' }] },
    { places: [{ at: 3, title: 'Вне трека' }] },
    { places: [{ at: 0, title: 'x'.repeat(29) }] },
    { demo: '../arbitrary' },
    { demo: 'fuji' },
    { url: 'https://example.com' },
    { cached: { range: [0, 1], field: 'full' } },
    { field: { west: 1, east: 2, north: 2, south: 1, size: 65536 } },
  ])
    await assert.rejects(decodeProject(await forged(changes)), RangeError)
})

test('revalidates point coordinates and segment flags before building the route', async () => {
  for (const mutate of [
    (v: DataView) => v.setFloat64(0, 91, true),
    (v: DataView) => v.setFloat64(8, Infinity, true),
    (v: DataView) => v.setFloat64(16, NaN, true),
    (v: DataView) => v.setUint8(24, 255),
    (v: DataView) => v.setUint8(49, 1),
  ])
    await assert.rejects(decodeProject(await forged({}, mutate)), RangeError)
})
