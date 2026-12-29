import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGPX, crop, makeTrack } from '../src/track.ts'
import { routeFile } from '../src/gpxOut.ts'

test('a shared GPX contains only the current geometry, without metadata or bridges between segments', async () => {
  const initial = parseGPX(
    '<gpx><metadata><author>Private</author></metadata><wpt lat="55" lon="11"/><trk><name>Secret</name><trkseg><trkpt lat="0" lon="33"><ele>1234</ele><time>2026-03-04</time></trkpt><trkpt lat="0" lon="34"><ele>90</ele></trkpt></trkseg><trkseg><trkpt lat="0" lon="48"/><trkpt lat="0" lon="49"/></trkseg></trk></gpx>',
  )
  const data = await routeFile(crop(initial, 0.25, 0.75)).text()
  assert.doesNotMatch(data, /Private|Secret|<time>|<name>|<wpt|1234|2026|33\.00000000|49\.00000000/)
  const cleaned = parseGPX(data)
  assert.equal(cleaned.points.length, 4)
  assert.ok(cleaned.points[2]!.breakBefore)
  assert.equal(cleaned.points[0]!.lon, 33.5)
  assert.equal(cleaned.points.at(-1)!.lon, 48.5)
  assert.ok(cleaned.points.at(-1)!.missingEle)
})
test('real zero elevation survives GPX export', async () => {
  const path = makeTrack('x', [
    { lat: 3, lon: 1, ele: -3 },
    { lat: 3, lon: 1.2, ele: 0 },
  ])
  const result = parseGPX(await routeFile(path).text())
  assert.equal(result.hasElevation, true)
  assert.equal(result.max, 0)
})
