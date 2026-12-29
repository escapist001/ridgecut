import { makeTrack, at } from '../src/track.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { absolute, put, within } from '../src/notes.ts'

test('trim hides place names outside the exported route and rebases visible distances', () => {
  let all = put([], 0.02, 'Private')
  all = put(all, absolute(0.5, [0.25, 0.75]), ' Lake ')
  all = put(all, 0.98, 'Return')
  assert.deepEqual(within(all, [0.25, 0.75]), [{ at: 0.5, title: 'Lake' }])
  assert.equal(within(all, [0, 1]).length, 3)
  assert.equal(put(all, 0.1, 'fourth').length, 3)
  assert.equal(put(all, 0.5, 'Summit')[1]?.title, 'Summit')
  assert.equal(put(all, 0.5, '  ')[1]?.title, 'Lake')
})

test('a label at the start of a disconnected segment never leaks into the preceding segment', () => {
  const track = makeTrack('Two walks', [
    { lat: 0, lon: 0, ele: 3 },
    { lat: 0, lon: 1, ele: 3 },
    { lat: 0, lon: 5, ele: 4, breakBefore: true },
    { lat: 0, lon: 6, ele: 4 },
  ])
  const second = put([], 0.5, 'Second start')
  assert.equal(at(track, 0.5).lon, 5)
  assert.deepEqual(within(second, [0, 0.5], track), [])
  assert.deepEqual(within(second, [0.5, 1], track), [{ at: 0, title: 'Second start' }])
  const firstEnd = absolute(1, [0, 0.5], track)
  assert.ok(Math.abs(at(track, firstEnd).lon - 1) < 1e-10)
  const both = put(second, firstEnd, 'First end')
  assert.deepEqual(
    within(both, [0, 0.5], track).map((p) => p.title),
    ['First end'],
  )
  assert.deepEqual(
    within(both, [0.5, 1], track).map((p) => p.title),
    ['Second start'],
  )
})
