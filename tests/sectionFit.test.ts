import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { extents, home, localProjector, type Camera, type Model, type XYZ } from '../src/model.ts'
import { sectionFit } from '../src/sectionFit.ts'
import { type Field } from '../src/terrain.ts'
import { makeTrack, type Point } from '../src/track.ts'

function matterhorn(): Model {
  const base = new URL('../public/demos/', import.meta.url)
  const { points, ...box }: Omit<Field, 'heights'> & { points: Point[] } = JSON.parse(
    readFileSync(new URL('alps.json', base), 'utf8'),
  )
  const data = readFileSync(new URL('alps.bin', base))
  const heights = new Int16Array(box.size * box.size)
  for (let i = 0; i < heights.length; i++) heights[i] = data.readInt16LE(2 * i)
  return { track: makeTrack('Matterhorn', points), field: { ...box, heights }, demo: 'alps' }
}

const points = [
  { lat: 0.01, lon: 0, ele: 2100 },
  { lat: 0.004, lon: 0.005, ele: 300 },
  { lat: 0, lon: 0.01, ele: 100 },
]
const track = makeTrack('Test', points)
function grid(size: number): Field {
  return { north: 0.01, south: 0, west: 0, east: 0.01, size, heights: new Int16Array(size * size) }
}

// Проверяем пиксельные позиции в итоговом PNG, включая внешнюю обводку
// маркера, как если бы он стоял в каждой из точек трека.
function check(model: Model, cam: Camera, high: number, flat: boolean) {
  const fit = sectionFit(model, cam, high, flat)
  assert.ok(fit.scale > 0 && fit.scale <= 1060)
  const pitch = flat && model.field ? Math.PI / 2 : cam.pitch
  const verify = ([a, b, c]: XYZ, marker = 0) => {
    const x = fit.x + fit.scale * (a * Math.cos(cam.yaw) - c * Math.sin(cam.yaw))
    const y =
      fit.y +
      fit.scale * ((a * Math.sin(cam.yaw) + c * Math.cos(cam.yaw)) * Math.sin(pitch) - high * b * Math.cos(pitch))
    assert.ok(x >= 140 - 1e-6 && x <= 1740 + 1e-6)
    assert.ok(y >= 388 && y <= 1410 + 1e-6)
    assert.ok(y - marker >= 369 && y + marker <= 1439)
    assert.ok(x >= 590 - 1e-6 || y >= 610 - 1e-6)
    assert.ok(x >= 475 - 1e-6 || y >= 700 - 1e-6)
  }
  for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) verify([x, -0.057, z])
  const project = localProjector(model)
  for (const p of model.track.points) verify(project(p), 26)
  return { fit, verify }
}

test('В исходном ракурсе Маттерхорна композиция сохраняется пиксель в пиксель', () => {
  const model = matterhorn()
  assert.deepEqual(check(model, home, 1, false).fit, { x: 995, y: 950, scale: 1060 })
})

test('Без WebGL повёрнутый на 45° квадрат рельефа целиком остаётся в кадре', () => {
  const model = { track, field: grid(3) }
  const cam = { ...home, yaw: Math.PI / 4 }
  const { fit } = check(model, cam, 1.2, true)
  assert.ok(fit.scale > 700 && fit.scale < 725)
  assert.deepEqual(sectionFit(model, { ...cam, pitch: 0.15 }, 0.7, true), fit)
})

test('Проекция высоких краёв, внутренних вершин и дна остаётся в кадре при поворотах', () => {
  const field = grid(13)
  field.heights.forEach((_, i) => {
    field.heights[i] = ((i * 2387) % 3500) - 750
  })
  const { low, scale } = extents(field)
  const n = field.size - 1
  for (let i = 0; i < 16; i++) {
    for (const pitch of [0.15, 0.535, 0.7]) {
      const cam = { ...home, yaw: (Math.PI * i) / 8, pitch }
      const { verify } = check({ track, field }, cam, 1.2, false)
      field.heights.forEach((h, j) =>
        verify([(j % field.size) / n - 0.5, (h - low) * scale, Math.floor(j / field.size) / n - 0.5]),
      )
    }
  }
})

test('Маркер на пике исходной сетки остаётся в кадре, даже если его пропустила сетка 220×220', () => {
  const field = grid(222)
  field.heights[110] = 2300
  const cam = { ...home, pitch: 0.7, yaw: 0 }
  const crossing = makeTrack('Кромка', [points[0]!, { lat: 0.01, lon: 0.01, ele: 100 }])
  const { verify } = check({ track: crossing, field }, cam, 1.2, false)
  const peak = localProjector({ track: crossing, field })({ lat: 0.01, lon: (110 / 221) * 0.01, ele: 2300 })
  verify(peak, 26)
})

test('Автономный профиль без тайлов сохраняет перспективу и высокую вершину даже без WebGL', () => {
  const cam = { ...home, yaw: Math.PI / 4, pitch: 0.7 }
  const projected = check({ track }, cam, 1.2, false)
  const fallback = check({ track }, cam, 1.2, true)
  assert.deepEqual(projected.fit, fallback.fit)
  check({ track: makeTrack('Плоский', points, false) }, cam, 1.2, true)
})
