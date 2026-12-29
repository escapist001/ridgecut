import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { project, sample, widthMeters, type Field } from '../src/terrain.ts'
import { parseGPX, type Point } from '../src/track.ts'

const demos = [
  { id: 'alps', size: 1024, width: 16_100, count: 367, min: 1578, max: 4353 },
  { id: 'fuji', size: 512, width: 16_800, count: 353, min: 443, max: 3758 },
  { id: 'canyon', size: 512, width: 19_300, count: 415, min: 712, max: 2484 },
]

function readDemo(id: string) {
  const base = new URL('../public/demos/', import.meta.url)
  const metadata = readFileSync(new URL(id + '.json', base), 'utf8')
  const { points, ...box }: Omit<Field, 'heights'> & { points: Point[] } = JSON.parse(metadata)
  const bytes = readFileSync(new URL(id + '.bin', base))
  assert.equal(bytes.length, box.size * box.size * 2)
  const heights = new Int16Array(box.size * box.size)
  for (let i = 0; i < heights.length; i++) heights[i] = bytes.readInt16LE(i * 2)
  return { field: { ...box, heights }, points }
}

for (const demo of demos) {
  test(demo.id + ' matches its grid dimensions, extent and elevation profile', () => {
    const { field, points } = readDemo(demo.id)
    const { size, heights, north, west, south, east } = field
    assert.equal(size, demo.size)
    assert.equal(points.length, demo.count)
    assert.ok(-180 <= west && west < east && east <= 180)
    assert.ok(-85.05113 <= south && south < north && north <= 85.05113)
    assert.ok(Math.abs(widthMeters(field) - demo.width) < 0.001)
    assert.equal(
      heights.reduce((a, b) => Math.min(a, b)),
      demo.min,
    )
    assert.equal(
      heights.reduce((a, b) => Math.max(a, b)),
      demo.max,
    )
    assert.equal(sample(field, north, west), heights[0])
    assert.equal(sample(field, north, east), heights[size - 1])
    assert.equal(sample(field, south, west), heights[heights.length - size])
    assert.equal(sample(field, south, east), heights.at(-1))

    for (const [i, { lat, lon, ele }] of points.entries()) {
      const { x, y } = project(field, lat, lon)
      assert.ok(x > 0 && x < 1 && y > 0 && y < 1, 'Point ' + i + ' outside grid')
      // В JSON высоты округлены до дециметров, координаты — до девяти знаков.
      assert.ok(Math.abs(sample(field, lat, lon) - ele) < 0.051, 'Profile mismatch at point ' + i)
    }
  })
}

test('sample GPX imports the full Fuji demo without personal metadata or dates', () => {
  const xml = readFileSync(new URL('../public/sample.gpx', import.meta.url), 'utf8')
  assert.doesNotMatch(xml, /<(author|email|time)\b/i)
  assert.match(xml, /synthetic track.*do not use for navigation/i)
  const track = parseGPX(xml)
  assert.equal(track.name, 'Fuji · Demo')
  assert.ok(track.hasElevation)
  assert.deepEqual(track.points, readDemo('fuji').points)
})
