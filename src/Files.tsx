import { FolderOpen, FileDown, Route, ChartSpline, CircleHelp, ChevronRight } from 'lucide-react'
import type { L } from './Stage.tsx'

export function Files({
  l,
  read,
  save,
  share,
  compare,
  help,
  extent,
}: {
  l: L
  read: () => void
  save: () => void
  share: () => void
  compare: () => void
  help: () => void
  extent: string
}) {
  return (
    <div className="fileActions">
      <button onClick={read}>
        <FolderOpen />
        <span>
          {l('Открыть файл', 'Open a file')}
          <small>{l('GPX с часов или проект .ridgecut', 'GPX recording or .ridgecut project')}</small>
        </span>
        <ChevronRight />
      </button>
      <button onClick={save}>
        <FileDown />
        <span>
          {l('Сохранить проект', 'Save project')}
          <small>
            {l(
              'Для себя. В файле .ridgecut останутся весь путь, скрытые места, рельеф и ракурс.',
              'For your own use. The .ridgecut file keeps your full route, hidden places, terrain and camera.',
            )}
          </small>
        </span>
        <ChevronRight />
      </button>
      <button onClick={share}>
        <Route />
        <span>
          {l('Скачать участок GPX', 'Download trimmed GPX')}
          <small>
            {extent} ·{' '}
            {l(
              'Координаты и высоты видимой части. Без времени, названий и меток.',
              'Visible coordinates and elevations only. No timestamps, names or labels.',
            )}
          </small>
        </span>
        <ChevronRight />
      </button>
      <button onClick={compare}>
        <ChartSpline />
        <span>
          {l('Сравнить маршруты', 'Compare routes')}
          <small>
            {l('Сопоставить высоты, подъёмы и спуски', 'Check elevations and total ascent side by side')}
          </small>
        </span>
        <ChevronRight />
      </button>
      <button onClick={help}>
        <CircleHelp />
        <span>{l('Как пользоваться', 'Using Ridgecut')}</span>
        <ChevronRight />
      </button>
    </div>
  )
}
