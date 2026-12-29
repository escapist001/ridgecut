import { useState } from 'react'
import { MapPin, Trash2, Pencil } from 'lucide-react'
import { dist } from './model.ts'
import { type Note, type Range, absolute, put, visible } from './notes.ts'
import type { L } from './Stage.tsx'
import type { Track } from './track.ts'
type Props = {
  t: number
  notes: Note[]
  clip: Range
  track: Track
  en: boolean
  l: L
  set: (v: Note[]) => void
  go: (v: number) => void
  close: () => void
}
export function Notes({ t, notes, clip, track, en, l, set, go, close }: Props) {
  const length = track.distance
  const current = absolute(t, clip, track)
  const distanceFromStart = (v: number) =>
    visible(v, clip, track) ? dist((v - clip[0]) * length, en) : l('За границей обрезки', 'Outside trim')
  const [at, select] = useState(current)
  const found = notes.find((n) => n.at === at)
  const [title, rename] = useState(found?.title ?? '')
  return (
    <>
      <p>
        {l(
          'Выбери место на графике и дай ему имя. В ролике подпись появится, когда линия дойдёт до отметки. Можно сохранить три места.',
          'Scrub the profile to a spot and give it a name. The caption appears when the video reaches it. Add up to three places.',
        )}
      </p>
      {notes.length > 0 && (
        <div className="noteList">
          {notes.map((p) => {
            const active = visible(p.at, clip, track)
            return (
              <div key={p.at}>
                <button
                  disabled={!active}
                  onClick={() => {
                    go((p.at - clip[0]) / (clip[1] - clip[0]))
                    close()
                  }}
                >
                  <MapPin />
                  <span>
                    {p.title}
                    <small>{distanceFromStart(p.at)}</small>
                  </span>
                </button>
                <button
                  aria-label={l('Переименовать', 'Rename') + ' ' + p.title}
                  onClick={() => {
                    select(p.at)
                    rename(p.title)
                  }}
                >
                  <Pencil />
                </button>
                <button
                  aria-label={l('Удалить', 'Delete') + ' ' + p.title}
                  onClick={() => {
                    set(notes.filter((n) => n !== p))
                    if (at === p.at) {
                      select(current)
                      rename('')
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {(notes.length < 3 || found) && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            set(put(notes, at, title))
            close()
          }}
        >
          <label>
            {found ? l('Изменить подпись', 'Edit label') : l('Новая отметка', 'New place')} ·{' '}
            {distanceFromStart(at)}
            <input
              type="text"
              maxLength={28}
              required
              placeholder={l('Например, первый ледник', 'First glacier')}
              value={title}
              onChange={(e) => rename(e.currentTarget.value)}
            />
          </label>
          <div className="row">
            <button type="button" className="secondary" onClick={close}>
              {l('Отмена', 'Cancel')}
            </button>
            <button type="submit" className="primary" disabled={!title.trim()}>
              {l('Сохранить', 'Save')}
            </button>
          </div>
        </form>
      )}
    </>
  )
}
