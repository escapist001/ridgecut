import type { Track } from './track.ts'
import type { Note } from './notes.ts'
import { useEffect, useRef, useState } from 'react'
import { LocateFixed, Plus, Minus, RotateCcw, RotateCw, Compass, Maximize2, Minimize2 } from 'lucide-react'
import { type Camera, type Model, type Style, clamp, home } from './model.ts'
import type { Relief } from './relief.ts'

export type L = (ru: string, en: string) => string
type Props = {
  highlight?: Track
  notes: Note[]
  model: Model
  theme: Style
  view: Relief
  cam: Camera
  move: (c: Camera) => void
  t: number
  l: L
  en: boolean
  ready: boolean
  setReady: (r: boolean) => void
  line: string
  high: number
  focus: boolean
  toggleFocus: () => void
  onError: () => void
}
const constrain = (v: Camera) => ({
  ...v,
  zoom: clamp(v.zoom, 0.6, 2.1),
  pitch: clamp(v.pitch, 0.15, 1.52),
})
export function Stage({
  highlight,
  notes,
  model,
  theme,
  view,
  cam,
  move,
  t,
  l,
  en,
  ready,
  setReady,
  line,
  high,
  focus,
  toggleFocus,
  onError,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [size, resize] = useState(0)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const prev = useRef(cam)
  const momentum = useRef(0)
  const animation = useRef(0)
  const cancel = () => {
    cancelAnimationFrame(animation.current)
    momentum.current = 0
  }
  const set = (v: Camera) => {
    prev.current = constrain(v)
    move(prev.current)
  }
  const zoom = (factor: number) => {
    cancel()
    set({ ...prev.current, zoom: prev.current.zoom * factor })
  }
  const nudge = (dx: number, dy = 0) => {
    cancel()
    set({ ...cam, yaw: cam.yaw + dx, pitch: cam.pitch + dy })
  }
  useEffect(() => {
    cancel()
    // Во втором окне уже есть готовая сцена. Не перезапускаем расчёт теней.
    if (highlight) return
    setReady(false)
    view.load(model, theme, (failed) => {
      if (failed) onError()
      else setReady(true)
    })
  }, [model, theme, view])
  useEffect(() => {
    const canvas = ref.current!
    const observer = new ResizeObserver(() => resize((n) => n + 1))
    observer.observe(canvas)
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
        e.preventDefault()
        zoom(Math.exp(-clamp(e.deltaY, -95, 95) * 0.0019))
      }
    }
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      canvas.removeEventListener('wheel', wheel)
      cancel()
    }
  }, [])
  useEffect(() => {
    prev.current = cam
    const c = ref.current!
    if (!ready || !view.isReady || !c.clientWidth) return
    const w = c.clientWidth,
      h = c.clientHeight,
      mobile = w < 760,
      compact = w < 1050
    const d = Math.min(window.devicePixelRatio || 1, 2, 2500 / w)
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
      c.width = Math.round(w * d)
      c.height = Math.round(h * d)
    }
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    const scale = highlight
      ? Math.min(w * (w < 540 ? 0.5 : 0.525), h * (view.flat && model.field ? 0.65 : 0.89))
      : focus
        ? Math.min(w * 0.71, h * 1.04)
        : mobile
          ? Math.min(w * 0.656, (h - 155) * 0.99)
          : Math.min(w * (compact ? 0.53 : 0.509), h * 0.953)
    view.draw(ctx, {
      highlight,
      x: w * d * (highlight ? (w < 540 ? 0.61 : 0.534) : mobile || focus ? 0.5 : compact ? 0.557 : 0.566),
      y:
        d *
        (highlight
          ? h * (view.flat && model.field ? 0.5 : w < 540 ? 0.586 : 0.54)
          : focus
            ? h * 0.5
            : mobile
              ? h * 0.5 + 36
              : h * 0.525),
      scale: scale * d,
      cam,
      t,
      badge: !highlight,
      ratio: d * (mobile ? 0.88 : 1),
      en,
      line,
      notes,
      zoomY: high,
    })
  }, [size, ready, view, cam, t, notes, model, theme, line, high, en, focus, highlight])
  function release(id: number) {
    pointers.current.delete(id)
    if (
      pointers.current.size ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      Math.abs(momentum.current) < 0.002
    )
      return
    let last = performance.now()
    const glide = (now: number) => {
      const dt = clamp((now - last) / 16.67, 0.2, 3)
      last = now
      momentum.current *= Math.pow(0.84, dt)
      set({ ...prev.current, yaw: prev.current.yaw + momentum.current * dt })
      if (Math.abs(momentum.current) > 0.0005) animation.current = requestAnimationFrame(glide)
    }
    animation.current = requestAnimationFrame(glide)
  }
  return (
    <>
      <canvas
        className="terrain"
        ref={ref}
        data-ready={ready}
        aria-label={l(
          'Модель маршрута. Стрелки поворачивают, плюс и минус меняют масштаб.',
          'Route model. Use arrow keys to rotate and plus or minus to zoom.',
        )}
        tabIndex={0}
        onKeyDown={(e) => {
          switch (e.key) {
            case 'ArrowLeft':
              nudge(0.17)
              break
            case 'ArrowRight':
              nudge(-0.17)
              break
            case 'ArrowUp':
              nudge(0, 0.1)
              break
            case 'ArrowDown':
              nudge(0, -0.1)
              break
            case '+':
            case '=':
              zoom(1.12)
              break
            case '-':
              zoom(1 / 1.12)
              break
            case 'Home':
              cancel()
              set(home)
              break
            default:
              return
          }
          e.preventDefault()
        }}
        onDoubleClick={() => {
          cancel()
          set(home)
        }}
        onPointerDown={(e) => {
          cancel()
          e.currentTarget.setPointerCapture(e.pointerId)
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onPointerMove={(e) => {
          const list = pointers.current
          const old = list.get(e.pointerId)
          if (!old) return
          const dx = e.clientX - old.x,
            dy = e.clientY - old.y
          list.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (list.size === 2) {
            const other = [...list].find(([id]) => id !== e.pointerId)![1]
            const len = Math.max(15, Math.hypot(old.x - other.x, old.y - other.y))
            zoom(Math.hypot(e.clientX - other.x, e.clientY - other.y) / len)
          } else {
            const delta = -dx * 0.006
            momentum.current = clamp(delta * 0.62 + momentum.current * 0.38, -0.068, 0.068)
            set({
              ...prev.current,
              yaw: prev.current.yaw + delta,
              pitch: prev.current.pitch + dy * 0.004,
            })
          }
        }}
        onPointerUp={(e) => release(e.pointerId)}
        onPointerCancel={(e) => {
          cancel()
          pointers.current.delete(e.pointerId)
        }}
      />
      <div className="camera">
        <button
          className="north"
          title={l('На север', 'Point north')}
          onClick={() => {
            cancel()
            set({ ...cam, yaw: 0 })
          }}
        >
          <svg viewBox="0 0 48 48" style={{ transform: 'rotate(' + cam.yaw + 'rad)' }} aria-hidden="true">
            <circle cx="24" cy="24" r="20" fill="none" stroke="#afbbbc" strokeDasharray="1 4.24" />
            <path d="M24 7 30 24 24 21 18 24Z" fill="#ff4c1c" />
            <path d="M24 41 30 24 24 27 18 24Z" fill="#394449" />
          </svg>
        </button>
        <div className="toolGroup">
          <button title={l('Увеличить', 'Zoom in')} disabled={cam.zoom >= 2.1} onClick={() => zoom(1.18)}>
            <Plus />
          </button>
          <button
            title={l('Уменьшить', 'Zoom out')}
            disabled={cam.zoom <= 0.6}
            onClick={() => zoom(1 / 1.18)}
          >
            <Minus />
          </button>
          <button
            title={l('Исходный ракурс', 'Reset view')}
            onClick={() => {
              cancel()
              set(home)
            }}
          >
            <LocateFixed />
          </button>
        </div>
        {!highlight && (
          <button
            className="focus"
            title={focus ? l('Вернуть редактор', 'Show editor') : l('Только карта', 'Map only')}
            onClick={toggleFocus}
          >
            {focus ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </div>
      {focus && (
        <div className="orbit">
          <button title={l('Влево', 'Left')} onClick={() => nudge(0.22)}>
            <RotateCcw />
          </button>
          <button
            title={l('Вид сверху', 'Top view')}
            onClick={() => {
              cancel()
              set({ ...cam, pitch: cam.pitch > 1 ? 0.51 : 1.52 })
            }}
          >
            <Compass />
          </button>
          <button title={l('Вправо', 'Right')} onClick={() => nudge(-0.22)}>
            <RotateCw />
          </button>
        </div>
      )}
      {!ready && (
        <div className="loading" role="status">
          {l('Строю рельеф…', 'Building relief…')}
        </div>
      )}
    </>
  )
}
