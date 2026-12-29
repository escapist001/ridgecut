import assert from 'node:assert/strict'
import test from 'node:test'
import { at, crop, makeTrack, parseGPX, simplify, type Point } from '../src/track.ts'

function near(value: number, expected: number, tolerance = 1e-6) {
  assert.ok(Math.abs(value - expected) < tolerance, String(value) + ' ≠ ' + expected)
}

const point = (lon: number, ele = 0): Point => ({ lat: 0, lon, ele })
const gpx = (body: string) => '<gpx><trk><trkseg>' + body + '</trkseg></trk></gpx>'
const segment = '<trkpt lat="0" lon="0"/><trkpt lat="0" lon="1"/>'

test('namespaced tracks take priority over planned routes, waypoints and sensor extensions', () => {
  const track = parseGPX(
    '\uFEFF<?xml version="1.0"?><g:gpx xmlns:g="http://www.topografix.com/GPX/1/1" xmlns:ext="urn:ext">' +
      '<g:metadata><g:name>File</g:name></g:metadata><g:wpt lat="55" lon="10"/>' +
      '<g:rte><g:rtept lat="55" lon="15"/><g:rtept lat="60" lon="20"/></g:rte>' +
      '<g:trk><g:name>  High  &amp; <![CDATA[Low]]> </g:name><g:trkseg>' +
      '<g:trkpt lat="0" lon="0"><g:ele>120.5</g:ele><g:extensions><ext:ele>950</ext:ele></g:extensions></g:trkpt>' +
      '<g:trkpt lat="0" lon="1"><g:ele>95</g:ele></g:trkpt></g:trkseg></g:trk></g:gpx>',
  )
  assert.equal(track.name, 'High & Low')
  assert.deepEqual(track.points, [point(0, 120.5), point(1, 95)])
  near(track.distance, 111_195.08, 0.01)
  assert.equal(track.descent, 25.5)
  assert.equal(track.ascent, 0)
  assert.equal(track.min, 95)
  assert.equal(track.max, 120.5)
  assert.ok(track.hasElevation)
})

test('routes without height have a flat, explicitly unknown profile', () => {
  const track = parseGPX(
    '<gpx><metadata><name>Test route</name></metadata><rte>' +
      '<rtept lat="0" lon="20"/><rtept lat="0" lon="21"><ele/></rtept></rte></gpx>',
  )
  assert.equal(track.name, 'Test route')
  assert.equal(track.hasElevation, false)
  assert.equal(track.ascent + track.descent, 0)
  assert.deepEqual(
    track.points,
    [20, 21].map((lon) => ({ ...point(lon), missingEle: true })),
  )
  assert.ok(at(track, 0).missingEle)
  assert.ok(at(track, 0.5).missingEle)
  assert.ok(at(track, 1).missingEle)
  const flat = makeTrack('Flat', [point(0, 23), point(1, 40)], false)
  assert.equal(flat.hasElevation, false)
  assert.equal(flat.min, 0)
  assert.equal(flat.max, 0)
  assert.ok(flat.points.every((p) => p.missingEle))
  assert.equal(
    parseGPX(gpx('<trkpt lat="0" lon="0"><ele>0</ele></trkpt><trkpt lat="0" lon="1"/>')).hasElevation,
    true,
  )
})

test('trimming a mixed GPX recomputes coverage without confusing unknown altitude and zero', () => {
  const track = parseGPX(
    '<gpx><trk><trkseg><trkpt lat="0" lon="10"><ele>1500</ele></trkpt>' +
      '<trkpt lat="0" lon="11"><ele>1600</ele></trkpt></trkseg>' +
      '<trkseg>' +
      segment +
      '</trkseg></trk></gpx>',
  )
  assert.ok(track.hasElevation)
  assert.deepEqual([track.min, track.max, track.ascent, track.descent], [1500, 1600, 100, 0])
  assert.equal(at(track, 0.25).missingEle, undefined)
  assert.ok(at(track, 0.5).missingEle)
  assert.ok(at(track, 0.75).missingEle)
  const unknown = crop(track, 0.6, 0.9)
  assert.equal(unknown.hasElevation, false)
  assert.ok(unknown.points.every((p) => p.missingEle))
  assert.deepEqual([unknown.min, unknown.max, unknown.ascent, unknown.descent], [0, 0, 0, 0])
  assert.equal(makeTrack('Unknown', unknown.points).hasElevation, false)
  assert.equal(crop(track, 0.5, 1).hasElevation, false)
  const mixed = crop(track, 0.25, 0.75)
  assert.equal(mixed.hasElevation, true)
  assert.deepEqual([mixed.min, mixed.max, mixed.ascent], [1550, 1600, 50])
  assert.ok(mixed.points.at(-1)!.missingEle)
  const known = makeTrack(
    'Sea level',
    unknown.points.map(({ lat, lon }) => ({ lat, lon, ele: 0 })),
  )
  assert.equal(known.hasElevation, true)
  assert.equal(at(known, 0.5).missingEle, undefined)
})

test('missing elevations use cumulative distance, extending the nearest reading at the ends', () => {
  const track = parseGPX(
    gpx(
      '<trkpt lat="0" lon="0"/><trkpt lat="0" lon="1"><ele>-20</ele></trkpt>' +
        '<trkpt lat="0" lon="2"/><trkpt lat="0" lon="5"><ele>100</ele></trkpt>' +
        '<trkpt lat="0" lon="8"/>',
    ),
  )
  near(track.points[2]!.ele, 10)
  assert.equal(track.points[0]!.ele, -20)
  assert.equal(track.points.at(-1)!.ele, 100)
  assert.ok(track.points.every((p) => !p.missingEle))
  near(track.ascent, 120)
  near(at(track, 0.5).ele, 70)
})

test('adjacent duplicate fixes collapse, real returns and separate recordings remain', () => {
  const track = parseGPX(
    gpx(
      '<trkpt lat="0" lon="0"/><trkpt lat="0" lon="0"><ele>9</ele></trkpt>' +
        '<trkpt lat="0" lon="1"><ele>14</ele></trkpt><trkpt lat="0" lon="0"><ele>4</ele></trkpt>',
    ),
  )
  assert.deepEqual(track.points, [point(0, 9), point(1, 14), point(0, 4)])
  assert.equal(track.ascent, 5)
  assert.equal(track.descent, 10)
  const source = [point(1), point(1), point(2), { ...point(2, 900), breakBefore: true }, point(3, 900)]
  const copy = structuredClone(source)
  const split = makeTrack('Two', source)
  assert.deepEqual(source, copy)
  assert.equal(split.points.length, 4)
  assert.ok(split.points[2]!.breakBefore)
  assert.equal(split.ascent, 0)
})

test('recording gaps and isolated fixes contribute no distance or elevation change', () => {
  const track = parseGPX(
    '<gpx><trk><trkseg>' +
      segment +
      '</trkseg>' +
      '<trkseg><trkpt lat="40" lon="50"><ele>8000</ele></trkpt></trkseg>' +
      '<trkseg><trkpt lat="0" lon="50"><ele>1000</ele></trkpt><trkpt lat="0" lon="51"><ele>950</ele></trkpt></trkseg>' +
      '</trk><trk><trkseg>' +
      segment +
      '</trkseg></trk></gpx>',
  )
  assert.deepEqual(
    track.points.map((p) => p.lon),
    [0, 1, 50, 51, 0, 1],
  )
  assert.deepEqual(
    track.points.map((p) => Boolean(p.breakBefore)),
    [false, false, true, false, true, false],
  )
  assert.equal(track.distances[1], track.distances[2])
  assert.equal(track.distances[3], track.distances[4])
  near(track.distance, 333_585.24, 0.01)
  assert.equal(track.ascent, 0)
  assert.equal(track.descent, 50)
  assert.equal(track.max, 1000)
  near(at(track, 0.5).lon, 50.5)
})

test('cropping on either side of a gap never includes a point from the discarded section', () => {
  const track = makeTrack('Gap', [
    point(0, 10),
    point(1, 30),
    { ...point(50, 90), breakBefore: true },
    point(51, 80),
  ])
  assert.equal(at(track, 0.5).lon, 50)
  assert.deepEqual(crop(track, 0, 0.5).points, [point(0, 10), point(1, 30)])
  assert.deepEqual(crop(track, 0.5, 1).points, [point(50, 90), point(51, 80)])
  const middle = crop(track, 0.25, 0.75)
  near(middle.distance, track.distance / 2)
  near(middle.points[0]!.lon, 0.5)
  near(middle.points.at(-1)!.lon, 50.5)
  near(middle.ascent, 10)
  near(middle.descent, 5)
  assert.ok(middle.points[2]!.breakBefore)
  assert.equal(middle.distances[1], middle.distances[2])
  assert.equal(middle.distances[0], 0)
})

test('a measured boundary survives conversion into a fraction without leaking the previous segment', () => {
  const track = makeTrack('Two regions', [
    { lat: 30, lon: 1, ele: 2 },
    { lat: 31, lon: 1 + 1 / 300, ele: 3 },
    { lat: 10, lon: 20, ele: 40, breakBefore: true },
    { lat: 11, lon: 20 + 1 / 500, ele: 50 },
  ])
  const split = track.distances[1]! / track.distance
  assert.equal(at(track, split).lon, 20)
  assert.equal(crop(track, 0, split).points.length, 2)
  assert.equal(crop(track, split, 1).points.length, 2)
  assert.equal(crop(track, split, 1).points[0]!.lon, 20)
})

test('interpolation and trimming cross the date line by the short arc', () => {
  const track = makeTrack('Ocean', [point(179, 0), point(-179, 200)])
  near(track.distance, 222_390.16, 0.01)
  near(Math.abs(at(track, 0.5).lon), 180)
  const part = crop(track, 0.25, 0.75)
  assert.deepEqual(
    part.points.map((p) => p.lon),
    [179.5, -179.5],
  )
  near(part.points[0]!.ele, 50)
  near(part.points[1]!.ele, 150)
  assert.equal(at(track, -1).lon, 179)
  assert.equal(at(track, 2).lon, -179)
  assert.throws(() => at(track, NaN), RangeError)
  assert.throws(() => crop(track, 0.5, 0.5), RangeError)
  assert.throws(() => crop(track, 0.8, 0.2), RangeError)
})

test('render sampling protects endpoints, sharp summits, gaps and measured statistics', () => {
  const path = Array.from({ length: 101 }, (_, i) => point(i / 100, i === 47 ? 800 : 2))
  const track = makeTrack('Peak', path)
  const small = simplify(track, 3)
  assert.deepEqual(small.points, [path[0], path[47], path[100]])
  assert.equal(small.distances[1], track.distances[47])
  assert.equal(small.distance, track.distance)
  assert.equal(small.ascent, track.ascent)
  assert.equal(small.descent, track.descent)
  const split = makeTrack('Split', [...path, { ...point(20), breakBefore: true }, point(21)])
  assert.deepEqual(
    simplify(split, 2).points.map((p) => p.lon),
    [0, 1, 20, 21],
  )
  const reduced = simplify(split, 12)
  assert.equal(reduced.points.length, 12)
  assert.equal(reduced.points.at(-2)?.breakBefore, true)
  assert.equal(reduced.distances.at(-1), split.distance)
  assert.equal(track.points.length, 101)
  assert.throws(() => simplify(track, 1), RangeError)
})

test('rejects broken XML, invalid positions, unsafe declarations and tracks without usable edges', () => {
  for (const xml of [
    '',
    '<gpx>',
    '<html/>',
    '<gpx><wpt lat="0" lon="1"/></gpx>',
    '<!DOCTYPE gpx>' + gpx(segment),
    gpx('<trkpt lat="" lon="1"/>' + segment),
    gpx('<trkpt lon="15"/>' + segment),
    gpx('<trkpt lat="91" lon="0"/>' + segment),
    gpx('<trkpt lat="0" lon="-181"/>' + segment),
    gpx('<trkpt lat="NaN" lon="1"/>' + segment),
    gpx('<trkpt lat="0" lon="2"><ele>bad</ele></trkpt>' + segment),
    gpx('<trkpt lat="0" lon="1"/>'.repeat(3)),
    '<gpx><trk><trkseg><trkpt lat="0" lon="1"/></trkseg><trkseg><trkpt lat="0" lon="2"/></trkseg></trk></gpx>',
  ])
    assert.throws(() => parseGPX(xml), /[а-яё]/i)
})

test('XML depth, encoded byte size and source point count are bounded before deduplication', () => {
  assert.throws(() => parseGPX(gpx('<x>'.repeat(66) + '</x>'.repeat(66) + segment)), /вложенных/)
  assert.throws(() => parseGPX(gpx('я'.repeat(6 * 1024 * 1024) + segment)), /12 МиБ/)
  assert.throws(() => parseGPX(gpx('<trkpt lat="0" lon="1"/>'.repeat(100_001))), /100 000/)
})
