import type { Track } from './track.ts'

export type Split = {
  start: number
  end: number
  length: number
  gain: number | null
  loss: number | null
  delta: number | null
  grade: number | null
  low: number | null
  high: number | null
  part: number
}

export const MAX_SPLITS = 100_000

function checkStep(metres: number) {
  if (!Number.isFinite(metres) || metres <= 0) throw new RangeError('Длина отрезка должна быть положительной.')
}

// При суммировании тысяч GPS-рёбер погрешность может быть больше, чем
// при одном умножении. В track.ts исходные рёбра короче микрометра отсекаются.
function distanceTolerance(distance: number, step: number) {
  return Math.min(step / 1000, Math.max(1e-6, 8 * Number.EPSILON * distance))
}

// На стыке записей один километраж обозначает две разные высоты.
// Сохраняем обе точки и обрабатываем каждую сторону отдельно.
function* parts({ points }: Track) {
  let first = 0,
    part = 1
  for (let i = 1; i <= points.length; i++) {
    if (i !== points.length && !points[i]!.breakBefore) continue
    yield { first, last: i - 1, part: part++ }
    first = i
  }
}

function height({ points, distances }: Track, edge: number, x: number) {
  const a = points[edge]!.ele,
    b = points[edge + 1]!.ele
  const left = distances[edge]!,
    right = distances[edge + 1]!
  if (x <= left) return a
  if (x >= right) return b
  return a + (b - a) * ((x - left) / (right - left))
}

// Включаем все внутренние вершины. Разница высот концов сама по себе
// потеряла бы и набор, и спуск на отрезке через перевал.
function measure(track: Track, edge: number, start: number, end: number, part: number): Split {
  const { points, distances } = track
  const length = end - start
  const initial = height(track, edge, start)
  let current = initial,
    low = initial,
    high = initial,
    gain = 0,
    loss = 0
  for (let i = edge; distances[i]! < end; i++) {
    if (!track.hasElevation || points[i]!.missingEle || points[i + 1]!.missingEle) {
      return { part, start, end, length, gain: null, loss: null, delta: null, grade: null, low: null, high: null }
    }
    const next = height(track, i, end)
    low = Math.min(low, next)
    high = Math.max(high, next)
    gain += Math.max(0, next - current)
    loss += Math.max(0, current - next)
    current = next
  }
  const delta = current - initial
  return { part, start, end, length, gain, loss, delta, grade: (100 * delta) / length, low, high }
}

export function splitTrack(track: Track, metres: number): Split[] {
  checkStep(metres)
  const { distances } = track
  const rows: Split[] = []
  const overflow = 'Слишком много отрезков. Увеличь шаг.'
  if (track.distance / metres > MAX_SPLITS + 1) throw new RangeError(overflow)
  for (const { first, last, part } of parts(track)) {
    const origin = distances[first]!,
      finish = distances[last]!
    const tolerance = distanceTolerance(finish, metres)
    let edge = first,
      start = origin
    // Отсчёт от начала записи убирает накопленную погрешность сложения.
    // Микроскопический остаток из-за округления не образует отдельную строку.
    for (let i = 1; start < finish; i++) {
      const stop = origin + i * metres
      const end = finish - stop <= tolerance ? finish : stop
      if (end <= start || rows.length === MAX_SPLITS) throw new RangeError(overflow)
      while (edge < last - 1 && distances[edge + 1]! <= start) edge++
      rows.push(measure(track, edge, start, end, part))
      start = end
    }
  }
  return rows
}

export function bestClimb(track: Track, metres: number): Split | null {
  checkStep(metres)
  if (!track.hasElevation) return null
  const { distances, points } = track
  let best = { edge: 0, start: 0, end: 0, part: 0, delta: 0 }
  function consider(edge: number, start: number, end: number, part: number, delta: number) {
    if (end <= start || delta <= 0) return
    const tie = Math.abs(delta - best.delta) <= 1e-10
    if (!best.part || (tie ? start < best.start : delta > best.delta)) best = { edge, start, end, part, delta }
  }

  // Между соседними изломами функция h(x + шаг) − h(x) линейна.
  // Достаточно поставить на каждую вершину сначала левый, затем правый
  // край окна. Два указателя на противоположные края идут только вперёд.
  function scan(first: number, last: number, part: number) {
    if (last <= first) return
    const from = distances[first]!,
      to = distances[last]!
    const tolerance = 8 * Number.EPSILON * to
    if (to - from + tolerance < metres) return
    let left = first,
      right = first
    for (let i = first; i <= last; i++) {
      const x = distances[i]!,
        h = points[i]!.ele
      if (i < last && x + metres <= to + tolerance) {
        const end = Math.min(to, x + metres)
        while (right < last - 1 && distances[right + 1]! < end) right++
        consider(i, x, end, part, height(track, right, end) - h)
      }
      if (i > first && x - metres >= from - tolerance) {
        const start = Math.max(from, x - metres)
        while (left < last - 1 && distances[left + 1]! <= start) left++
        consider(left, start, x, part, h - height(track, left, start))
      }
    }
  }
  for (const { first, last, part } of parts(track)) {
    let run = first
    for (let i = first; i <= last; i++) {
      if (!points[i]!.missingEle) continue
      scan(run, i - 1, part)
      run = i + 1
    }
    scan(run, last, part)
  }
  return best.part ? measure(track, best.edge, best.start, best.end, best.part) : null
}

export function splitCsv(rows: Split[], en: boolean): string {
  // Числа и разделитель соответствуют региональным настройкам таблиц.
  // В файле нет произвольного текста, координат или имени трека.
  const separator = en ? ',' : ';'
  const headers = en
    ? [
        'Part',
        'Start (m)',
        'End (m)',
        'Distance (m)',
        'Ascent (m)',
        'Descent (m)',
        'Change (m)',
        'Grade (%)',
        'Low (m)',
        'High (m)',
      ]
    : [
        'Участок',
        'Начало (м)',
        'Конец (м)',
        'Длина (м)',
        'Набор (м)',
        'Спуск (м)',
        'Перепад (м)',
        'Уклон (%)',
        'Минимум (м)',
        'Максимум (м)',
      ]
  const lines = [headers.join(separator)]
  function format(n: number | null) {
    if (n === null) return ''
    const value = n.toFixed(2).replace(/^-0\.00$/, '0.00')
    return en ? value : value.replace('.', ',')
  }
  for (const { part, start, end, length, gain, loss, delta, grade, low, high } of rows) {
    const values = [start, end, length, gain, loss, delta, grade, low, high]
    lines.push([part, ...values.map(format)].join(separator))
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n'
}
