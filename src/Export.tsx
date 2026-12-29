import { useEffect, useRef, useState } from 'react'
import { Download, Image, Film } from 'lucide-react'
import {
  type PosterProps,
  type Format,
  type Design,
  designs,
  formats,
  dimensions,
  compose,
} from './poster.ts'
import type { L } from './Stage.tsx'
import './print.css'
type Props = PosterProps & { l: L; t: number; locked: boolean; lock: (value: boolean) => void }

function Swatch({ design }: { design: Design }) {
  const cover = design === 'magazine'
  const print = design === 'gallery'
  return (
    <svg aria-hidden="true" viewBox="0 0 40 48">
      <rect width="40" height="48" rx="3" fill={cover ? '#ff633d' : print ? '#faf6ea' : '#eff3f5'} />
      {cover && <circle cx="20" cy="24" r="11" fill="#ffdf90" />}
      {print && <rect x="3" y="3" width="34" height="29" stroke="#958d74" strokeWidth=".7" fill="none" />}
      <g transform={print ? 'translate(4 -1) scale(.8)' : 'translate(0 2)'}>
        <path d="M3 25 14 19 21 11 28 20 37 25 22 32Z" fill="#68837f" />
        <path d="M3 25 14 19 21 11 16 21 21 25 12 23" fill="#b9c9c4" />
        <path d="M21 11 27 19 21 16 20 19 16 17Z" fill="white" />
        <path d="M3 25 22 32 37 25 37 28 22 35 3 28Z" fill="#263337" />
      </g>
      {cover ? (
        <path d="M3 4H37V10H3ZM0 39H40V48H0Z" fill="#191c20" />
      ) : print ? (
        <path d="M10 36H30V38H10ZM15 41H25V42H15Z" fill="#594e37" />
      ) : (
        <path d="M4 5H25V8H4ZM4 41H12V43H4ZM16 41H24V43H16ZM28 41H36V43H28Z" fill="#24333c" />
      )}
    </svg>
  )
}
function download(blob: Blob, ext: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'ridgecut.' + ext
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
export default function Exporter(props: Props) {
  const { l, locked, lock } = props
  const [video, mode] = useState(false)
  const [format, resize] = useState<Format>('4:5')
  const [duration, time] = useState(6)
  const [orbit, tour] = useState(false)
  const [title, rename] = useState(props.heading)
  const [design, setDesign] = useState<Design>('atlas')
  const [byline, setByline] = useState('')
  const designNames = {
    atlas: l('Атлас', 'Atlas'),
    magazine: l('Журнал', 'Magazine'),
    gallery: l('Галерея', 'Gallery'),
  }
  const [ratio, update] = useState(0)
  const [status, tell] = useState('')
  const preview = useRef<HTMLCanvasElement>(null)
  const controller = useRef<AbortController | null>(null)
  const size = dimensions(format, video)
  useEffect(() => {
    const canvas = preview.current!
    canvas.width = size.width / (video ? 2 : 4)
    canvas.height = size.height / (video ? 2 : 4)
    const frame = compose(canvas, { ...props, heading: title, design, byline }, video, orbit)
    frame(video ? 0.05 + props.t * 0.9 : 1)
    tell('')
  }, [format, video, orbit, title, duration, design, byline])
  useEffect(() => () => controller.current?.abort(), [])
  async function exportFile() {
    if (locked) return
    const ctrl = (controller.current = new AbortController())
    lock(true)
    update(0)
    tell('')
    const canvas = Object.assign(document.createElement('canvas'), size)
    try {
      await document.fonts.ready
      const frame = compose(canvas, { ...props, heading: title, design, byline }, video, orbit)
      if (video) {
        const { recordVideo } = await import('./video.ts')
        const result = await recordVideo(canvas, frame, duration, ctrl.signal, update)
        if (!ctrl.signal.aborted) download(result.blob, result.ext)
      } else {
        frame(1)
        const png = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG'))), 'image/png'),
        )
        if (!ctrl.signal.aborted) download(png, 'png')
      }
      tell(ctrl.signal.aborted ? l('Экспорт отменён', 'Export cancelled') : l('Файл готов', 'File ready'))
    } catch {
      tell(
        ctrl.signal.aborted
          ? l('Экспорт отменён', 'Export cancelled')
          : l(
              'Не удалось сохранить файл. Попробуй PNG или другой браузер.',
              'Unable to save. Try PNG or a different browser.',
            ),
      )
    } finally {
      lock(false)
      canvas.width = 0
      controller.current = null
    }
  }
  return (
    <div className="exportLayout">
      <div className="poster">
        <canvas ref={preview} aria-label={l('Превью экспорта', 'Preview')} />
      </div>
      <div className="options">
        <fieldset disabled={locked}>
          <div className="switch">
            <button aria-pressed={!video} onClick={() => mode(false)}>
              <Image />
              {l('Постер', 'Poster')}
            </button>
            <button aria-pressed={video} onClick={() => mode(true)}>
              <Film />
              {l('Видео', 'Video')}
            </button>
          </div>
          <div className="print-designs" role="group" aria-label={l('Оформление', 'Design')}>
            {designs.map((id) => (
              <button key={id} type="button" aria-pressed={id === design} onClick={() => setDesign(id)}>
                <Swatch design={id} />
                {designNames[id]}
              </button>
            ))}
          </div>
          <div className="print-copy">
            <label>
              {l('Подпись', 'Title')}
              <input type="text" value={title} onChange={(e) => rename(e.target.value)} maxLength={60} />
            </label>
            <label>
              {l('Автор', 'Byline')}
              <input
                type="text"
                autoComplete="off"
                placeholder={l('Необязательно', 'Optional')}
                value={byline}
                onChange={(e) => setByline(e.target.value)}
                maxLength={32}
              />
            </label>
          </div>
          <div>
            <h3>{l('Формат', 'Format')}</h3>
            <div className="switch">
              {formats.map((f) => (
                <button key={f} onClick={() => resize(f)} aria-pressed={f === format}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          {video && (
            <>
              <div className="switch">
                {[6, 12, 18].map((d) => (
                  <button key={d} onClick={() => time(d)} aria-pressed={duration === d}>
                    {d} {l('с', 's')}
                  </button>
                ))}
              </div>
              <label className="check">
                <input type="checkbox" checked={orbit} onChange={(e) => tour(e.target.checked)} />
                {l('Облёт камеры', 'Orbit camera')}
              </label>
            </>
          )}
        </fieldset>
        <p>
          {size.width} × {size.height} px · {video ? 'MP4 / WebM' : 'PNG'}
          <br />
          {l(
            'Проверь подпись и границы трека. По рельефу можно узнать место.',
            'Check your title and trim. The terrain can reveal the location.',
          )}
        </p>
        {locked ? (
          <div className="encoding">
            <progress value={ratio} max="1" />
            <button className="secondary" onClick={() => controller.current?.abort()}>
              {l('Отмена', 'Cancel')} · {Math.round(ratio * 100)}%
            </button>
          </div>
        ) : (
          <button className="primary" onClick={exportFile}>
            <Download />
            {video ? l('Скачать видео', 'Download video') : l('Скачать PNG', 'Download PNG')}
          </button>
        )}
        {status && <p role="status">{status}</p>}
      </div>
    </div>
  )
}
