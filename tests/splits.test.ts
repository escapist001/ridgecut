import assert from 'node:assert/strict'
import test from 'node:test'
import { crop, makeTrack, parseGPX, type Point, type Track } from '../src/track.ts'
import { bestClimb, MAX_SPLITS, splitCsv, splitTrack, type Split } from '../src/splits.ts'

function near(actual: number | null, expected: number, epsilon = 1e-7) {
  assert.ok(actual !== null && Math.abs(actual - expected) < epsilon, String(actual) + ' ≠ ' + expected)
}

// На экваторе задаём расстояние в метрах через долготу.
const p = (m: number, ele: number): Point => ({ lat: 0, lon: (180 * m) / (Math.PI * 6_371_008.8), ele })
const hill = makeTrack('Перевал', [p(0, 0), p(150, 30), p(300, 0), p(500, 100)])
const blank = { gain: null, loss: null, delta: null, grade: null, low: null, high: null }

function verifyRow(track: Track, row: Split) {
  const section = crop(track, row.start / track.distance, row.end / track.distance)
  assert.ok(!section.points.some((v) => v.breakBefore))
  near(row.length, section.distance)
  if (section.hasElevation) {
    near(row.gain, section.ascent)
    near(row.loss, section.descent)
    near(row.low, section.min)
    near(row.high, section.max)
    const delta = section.points.at(-1)!.ele - section.points[0]!.ele
    near(row.delta, delta)
    near(row.grade, (100 * delta) / row.length)
  } else {
    const { gain, loss, delta, grade, low, high } = row
    assert.deepEqual({ gain, loss, delta, grade, low, high }, blank)
  }
}

test('Внутренние вершины и неполный хвост сохраняют набор, спуск и экстремумы', () => {
  const rows = splitTrack(hill, 200)
  assert.equal(rows.length, 3)
  for (const row of rows) verifyRow(hill, row)
  near(rows[0]!.gain, 30)
  near(rows[0]!.loss, 10)
  near(rows[0]!.grade, 10)
  near(rows[1]!.gain, 50)
  near(rows[1]!.loss, 20)
  near(rows[2]!.length, 100)
  near(rows[2]!.grade, 50)
  near(
    rows.reduce((a, r) => a + r.gain!, 0),
    hill.ascent,
  )
  near(
    rows.reduce((a, r) => a + r.loss!, 0),
    hill.descent,
  )
  assert.equal(rows.at(-1)!.end, hill.distance)
})

test('Обрезка начинает километраж заново, шагам внутри одного длинного ребра хватает двух точек', () => {
  const track = crop(hill, 0.6, 0.9)
  const rows = splitTrack(track, 25)
  assert.equal(rows.length, 6)
  rows.forEach((row, i) => {
    near(row.start, 25 * i)
    near(row.end, 25 * (i + 1))
    near(row.grade, 50)
    near(row.low, 12.5 * i)
    near(row.high, 12.5 * (i + 1))
  })
  near(bestClimb(track, 25)!.start, 0)
  assert.equal(splitTrack(track, 200).length, 1)
  assert.equal(bestClimb(track, 200), null)
})

test('Разрыв GPX разделяет два отсчёта и не создаёт скачок высоты даже при одинаковом километраже', () => {
  const track = makeTrack('Две записи', [
    p(0, -180),
    p(150, -150),
    { ...p(800, 2300), breakBefore: true },
    p(950, 2315),
  ])
  const rows = splitTrack(track, 100)
  assert.deepEqual(
    rows.map((r) => r.part),
    [1, 1, 2, 2],
  )
  assert.equal(rows[1]!.end, rows[2]!.start)
  near(rows[1]!.high, -150)
  near(rows[2]!.low, 2300)
  near(rows[2]!.start, 150)
  near(rows[2]!.length, 100)
  for (const row of rows) verifyRow(track, row)
  assert.equal(bestClimb(track, 160), null)
  const best = bestClimb(track, 150)!
  assert.equal(best.part, 1)
  near(best.delta, 30)
  near(best.high, -150)
  verifyRow(track, best)
})

test('Пропуски не путаются с уровнем моря, полностью пустая запись не участвует в поиске подъёма', () => {
  const track = parseGPX(
    '<gpx><trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="1"/></trkseg>' +
      '<trkseg><trkpt lat="0" lon="2"><ele>0</ele></trkpt><trkpt lat="0" lon="3"><ele>100</ele></trkpt></trkseg></trk></gpx>',
  )
  const rows = splitTrack(track, 150000)
  assert.equal(rows.length, 2)
  rows.forEach((row) => verifyRow(track, row))
  assert.equal(rows[0]!.low, null)
  assert.equal(rows[1]!.low, 0)
  const best = bestClimb(track, track.distance / 2)!
  assert.equal(best.part, 2)
  near(best.delta, 100)
  const unknown = crop(track, 0, 0.5)
  assert.equal(bestClimb(unknown, 200), null)
  assert.equal(
    splitTrack(unknown, 200).every((r) => r.grade === null),
    true,
  )
})

test('Самое крутое окно может начинаться на вершине и заканчиваться внутри ребра', () => {
  const track = makeTrack('После спуска', [p(0, 0), p(80, -40), p(170, 5), p(230, 11), p(360, -2)])
  const best = bestClimb(track, 100)!
  near(best.start, 80)
  near(best.end, 180)
  near(best.delta, 46)
  near(best.grade, 46)
  assert.ok(splitTrack(track, 100).every((r) => r.grade! < best.grade!))
  verifyRow(track, best)
})

test('Обратный случай — окно начинается между замерами и заканчивается на вершине', () => {
  const track = makeTrack('Пик', [p(0, -10), p(120, 2), p(200, 50), p(290, 0)])
  const best = bestClimb(track, 105)!
  near(best.start, 95)
  near(best.end, 200)
  near(best.delta, 50.5)
  verifyRow(track, best)
})

test('Победителя определяет чистый перепад, при равном уклоне выигрывает раннее окно', () => {
  const track = makeTrack('Волны', [p(0, 0), p(10, 100), p(35, 0), p(50, 15), p(100, 20), p(150, 70)])
  const best = bestClimb(track, 100)!
  near(best.start, 35)
  near(best.delta, 55)
  near(best.grade, 55)
  const all = bestClimb(track, track.distance)!
  near(all.gain, 170)
  near(all.loss, 100)
  near(all.delta, 70)
  assert.equal(bestClimb(makeTrack('', [p(0, 0), p(100, 0)]), 10), null)
  assert.equal(bestClimb(makeTrack('', [p(0, -2), p(100, -20)]), 10), null)
})

test('На неоднородных записях все строки и максимум совпадают с независимым перебором обрезок', () => {
  let seed = 1207
  const rand = (limit: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed % limit
  }
  for (let trial = 0; trial < 40; trial++) {
    let x = 0
    const points = Array.from({ length: 28 }, (_, i) => {
      x += 1 + rand(60)
      const point = p(x, rand(200) - 100)
      if (i === 10 || i === 17) point.breakBefore = true
      return point
    })
    const track = makeTrack('Проверка', points)
    const step = rand(220) + 10
    const rows = splitTrack(track, step)
    rows.forEach((row) => verifyRow(track, row))
    near(
      rows.reduce((sum, r) => sum + r.length, 0),
      track.distance,
    )
    const best = bestClimb(track, step)
    let top = 0
    for (const d of track.distances) {
      for (const start of [d, d - step]) {
        if (start < -1e-7 || start + step > track.distance + 1e-7) continue
        const part = crop(track, start / track.distance, (start + step) / track.distance)
        if (!part.points.some((v) => v.breakBefore)) top = Math.max(top, part.points.at(-1)!.ele - part.points[0]!.ele)
      }
    }
    near(best?.delta ?? 0, top)
    if (best) {
      near(best.length, step)
      verifyRow(track, best)
    }
  }
})

test('Округление на длинной записи не создаёт лишний хвост и сохраняет настоящий короткий отрезок', () => {
  const points = Array.from({ length: 10_001 }, (_, i) => p(i * 10, i / 100))
  const full = makeTrack('', points)
  const rows = splitTrack(full, 1000)
  assert.equal(rows.length, 100)
  assert.equal(rows.at(-1)!.end, full.distance)
  const tail = makeTrack('', [...points, p(100_000.01, 100.1)])
  const withTail = splitTrack(tail, 1000)
  assert.equal(withTail.length, 101)
  near(withTail.at(-1)!.length, 0.01)
  near(withTail.at(-1)!.gain, 0.1)
})

test('Лимит строк, нечисловой и нулевой шаг безопасны для длинных файлов', () => {
  for (const step of [NaN, 0, -1, Infinity, -Infinity]) {
    assert.throws(() => splitTrack(hill, step), RangeError)
    assert.throws(() => bestClimb(hill, step), RangeError)
  }
  assert.throws(() => splitTrack(hill, hill.distance / (MAX_SPLITS + 10)), RangeError)
  assert.throws(() => splitTrack(hill, Number.MIN_VALUE), RangeError)
  const track = makeTrack(
    'Длинный',
    Array.from({ length: 24000 }, (_, i) => p(i * 5, i % 200)),
  )
  assert.equal(splitTrack(track, track.distance / 12000).length, 12000)
  near(bestClimb(track, 75)!.delta, 15)
})

test('CSV содержит только метрики, локальные дроби и пустые значения вместо вымышленных нулей', () => {
  const track = makeTrack('=private.gpx', [
    p(0, 12.5),
    p(250, -3.25),
    { ...p(710, 0), breakBefore: true, missingEle: true },
    { ...p(910, 0), missingEle: true },
  ])
  const rows = splitTrack(track, 500)
  const ru = splitCsv(rows, false),
    en = splitCsv(rows, true)
  assert.ok(ru.startsWith('\uFEFFУчасток;Начало (м)'))
  assert.ok(en.startsWith('\uFEFFPart,Start (m)'))
  assert.doesNotMatch(ru + en, /private|NaN|undefined|lat|lon/i)
  assert.equal(ru.split('\r\n')[1], '1;0,00;250,00;250,00;0,00;15,75;-15,75;-6,30;-3,25;12,50')
  assert.equal(en.split('\r\n')[1], '1,0.00,250.00,250.00,0.00,15.75,-15.75,-6.30,-3.25,12.50')
  assert.equal(en.split('\r\n')[2], '2,250.00,450.00,200.00,,,,,,')
  assert.equal(splitCsv([], true).trim().split('\r\n').length, 1)
})
