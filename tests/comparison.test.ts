import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { crop, makeTrack, parseGPX } from '../src/track.ts'
import { comparisonAxis, profileLines, readPosition, totals } from '../src/comparison.ts'

const point = (lon: number, ele: number) => ({ lat: 0, lon, ele })
const short = makeTrack('A', [point(0, 0), point(1, 100)])
const long = makeTrack('B', [point(0, 200), point(1, 500), point(2, 400)])

test('Проценты сравнивают одинаковую долю пути с учётом обрезки', () => {
  const section = crop(long, 0.25, 0.75)
  const axis = comparisonAxis(short, section, 'progress')
  assert.equal(axis.length, null)
  assert.equal(readPosition(short, axis, 0.5)?.height, 50)
  assert.equal(readPosition(section, axis, 0)?.height, 350)
  assert.equal(readPosition(section, axis, 1)?.height, 450)
  const { distance, ...elevation } = totals(section)
  assert.ok(Math.abs(distance - short.distance) < 1e-6)
  assert.deepEqual(elevation, { ascent: 150, descent: 50, highest: 500 })
  assert.equal(readPosition(long, axis, 0.5)?.height, 500)
})

test('По километрам линия и показания заканчиваются на финише каждого трека', () => {
  const axis = comparisonAxis(short, long, 'km')
  assert.equal(readPosition(short, axis, 0.25)?.distance, readPosition(long, axis, 0.25)?.distance)
  assert.equal(readPosition(short, axis, 0.5)?.height, 100)
  assert.equal(readPosition(long, axis, 0.5)?.height, 500)
  assert.equal(readPosition(short, axis, 0.51), null)
  assert.equal(readPosition(long, axis, 1)?.height, 400)
  assert.match(profileLines(short, axis).line, /L500\.00 /)
  assert.match(profileLines(long, axis).line, /L1000\.00 /)
})

test('В разрыве не появляется перепад, указатель выбирает начало следующего сегмента', () => {
  const gap = makeTrack('G', [
    point(0, -90),
    point(1, -10),
    { ...point(5, 400), breakBefore: true },
    point(6, 250),
  ])
  const axis = comparisonAxis(gap, short, 'progress')
  const { line, fill } = profileLines(gap, axis)
  assert.equal((line.match(/M/g) ?? []).length, 2)
  assert.equal((fill.match(/Z/g) ?? []).length, 2)
  assert.equal(readPosition(gap, axis, 0.5)?.height, 400)
  assert.equal(totals(gap).ascent, 80)
  assert.equal(totals(gap).descent, 150)
  assert.ok(axis.y(-90) < 1 && axis.y(400) > 0)
})

test('Пустой участок не попадает на нулевую высоту и не занижает итоговый набор', () => {
  const mixed = parseGPX(
    '<gpx><trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="1"/></trkseg>' +
      '<trkseg><trkpt lat="0" lon="3"><ele>900</ele></trkpt><trkpt lat="0" lon="4"><ele>950</ele></trkpt></trkseg></trk></gpx>',
  )
  const empty = crop(mixed, 0, 0.5)
  const axis = comparisonAxis(mixed, empty, 'progress')
  assert.ok(axis.min > 0)
  assert.equal(readPosition(mixed, axis, 0.1)?.height, null)
  assert.equal(readPosition(mixed, axis, 0.75)?.height, 925)
  assert.match(profileLines(mixed, axis).line, /^M500\.00 /)
  assert.deepEqual(totals(mixed), { distance: mixed.distance, ascent: null, descent: null, highest: null })
  assert.equal(totals(crop(mixed, 0.5, 1)).ascent, 50)
  assert.deepEqual(profileLines(empty, axis), { line: '', fill: '' })
  assert.equal(comparisonAxis(empty, empty, 'km').empty, true)
})

test('Плоский трек на уровне моря имеет известную высоту и видимую линию', () => {
  const sea = makeTrack('Sea', [point(1, 0), point(2, 0)])
  const axis = comparisonAxis(sea, sea, 'progress')
  assert.equal(axis.y(0), 0.5)
  assert.equal(readPosition(sea, axis, 0)?.height, 0)
  assert.match(profileLines(sea, axis).line, /^M0\.00 100\.00L1000\.00 100\.00$/)
  assert.equal(totals(sea).highest, 0)
})
