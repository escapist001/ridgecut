import { isJoin, type Track } from './track.ts'
export type Note = { at: number; title: string }
export type Range = [number, number]

// Все позиции привязаны к расстоянию в исходном треке.
// Скрытые обрезкой отметки вернутся только после расширения участка.
export function visible(at: number, [a, b]: Range, track?: Track) {
  if (at < a || at > b) return false
  return !track || at < b || !isJoin(track, b)
}

export function within(notes: Note[], [a, b]: Range, track?: Track) {
  return notes.filter((p) => visible(p.at, [a, b], track)).map((p) => ({ ...p, at: (p.at - a) / (b - a) }))
}
export function absolute(t: number, [a, b]: Range, track?: Track) {
  if (t === 0) return a
  // Если подпись добавили к уже обрезанному концу у разрыва,
  // удерживаем её на левом склоне даже после возврата всего трека.
  if (t === 1) return track && isJoin(track, b) ? b * (1 - 16 * Number.EPSILON) : b
  return a + t * (b - a)
}
export function put(notes: Note[], at: number, value: string) {
  const title = Array.from(value.trim()).slice(0, 28).join('')
  if (!title) return notes
  const other = notes.filter((n) => n.at !== at)
  if (other.length >= 3) return notes
  return [...other, { at, title }].sort((a, b) => a.at - b.at)
}
