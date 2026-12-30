import test from 'node:test'
import assert from 'node:assert/strict'
import { makeTrack, parseGPX } from '../src/track.ts'
import { routeFile } from '../src/gpxOut.ts'
import { splitTrack } from '../src/splits.ts'
import { slope, spanText, labelDistance, findSplit, direction } from '../src/splitVisual.ts'

const track = makeTrack('Section', [
  { lat: 0, lon: 0, ele: 20 },
  { lat: 0, lon: 0.011, ele: 20 },
])
const rows = splitTrack(track, 250)

test('на границе выбираем следующий отрезок, в самом конце — последний', () => {
  assert.equal(findSplit(rows, -1), 0)
  assert.equal(findSplit(rows, 249.99), 0)
  assert.equal(findSplit(rows, 250), 1)
  assert.equal(findSplit(rows, track.distance), rows.length - 1)
  assert.equal(findSplit(rows, track.distance + 1), rows.length - 1)
})
test('читаемые перепады, ровный участок, метры и локализация', () => {
  assert.equal(slope(114.53, false), '+114,5%')
  assert.equal(slope(-14.53, true), '-14.5%')
  assert.equal(slope(null, true), '—')
  assert.equal(slope(-0.0001, false), '0,0%')
  assert.equal(direction(rows[0]), direction({ ...rows[0], grade: null }))
  assert.equal(
    spanText({ ...rows[0], start: 1000, end: 1000.27, length: 0.27 }, false),
    '1000,00 – 1000,27 м',
  )
  assert.equal(labelDistance(0.003, true), '<0.01 m')
})
test('последний отрезок длиной меньше миллиметра по-прежнему можно открыть в GPX', async () => {
  const tiny = makeTrack('short', [
    { lat: 0, lon: 35, ele: 120 },
    { lat: 0, lon: 35.00000000009, ele: 120 },
  ])
  const result = parseGPX(await routeFile(tiny).text())
  assert.equal(result.points.length, 2)
  assert.ok(result.distance > 0)
})
