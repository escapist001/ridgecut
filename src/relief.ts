import type { Note } from './notes.ts'
import * as T from 'three'
import {
  type Camera,
  type Model,
  type Style,
  type XYZ,
  localProjector,
  extents,
  clamp,
  accent,
  meters,
} from './model.ts'
import { at, simplify, type Track } from './track.ts'
import type { Field } from './terrain.ts'
import Shader from './shade.worker.ts?worker&inline'

type Ctx = CanvasRenderingContext2D
type Render = {
  highlight?: Track
  notes?: Note[]
  x: number
  y: number
  scale: number
  cam: Camera
  t: number
  en: boolean
  badge?: boolean
  zoomY?: number
  ratio?: number
  line?: string
}
type Vertex = { pos: XYZ; t: number; gap: boolean }
const corner: [number, number][] = [
  [-0.5, -0.5],
  [-0.5, 0.5],
  [0.5, 0.5],
  [0.5, -0.5],
]
const tau = Math.PI * 2
const floor = -0.057
function shade(color: string, light: number) {
  return new T.Color(color).multiplyScalar(light)
}
function buildTerrain(f: Field, theme: Style, texture: T.Texture) {
  const { low, scale } = extents(f)
  const group = new T.Group()
  const n = Math.min(f.size - 1, 220)
  const pos = (u: number, v: number): XYZ => [
    u - 0.5,
    (f.heights[Math.round(v * (f.size - 1)) * f.size + Math.round(u * (f.size - 1))] - low) * scale,
    v - 0.5,
  ]
  const geo = new T.PlaneGeometry(1, 1, n, n)
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) geo.attributes.position.setXYZ(j * (n + 1) + i, ...pos(i / n, j / n))
  const top = new T.Mesh(geo, new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide }))
  group.add(top)
  const coords: number[] = [],
    colors: number[] = [],
    idx: number[] = []
  const bands = 62
  for (let side = 0; side < 4; side++) {
    const [x, z] = corner[side],
      [x2, z2] = corner[(side + 1) % 4]
    for (let i = 0; i <= n; i++) {
      const [px, py, pz] = pos(0.5 + x + ((x2 - x) * i) / n, 0.5 + z + ((z2 - z) * i) / n)
      const light = [1.15, 0.85, 0.66, 1.05][side]
      for (let j = 0; j <= bands; j++) {
        const t = j / bands
        const base = theme === 'atlas' ? '#b8b29d' : theme === 'ink' ? '#233245' : '#57636c'
        const k = coords.length / 3,
          depth = Math.min(py, py * (1 - t) + floor * t)
        const wave = depth + 0.0015 * Math.sin(i / 30) + 0.001 * Math.cos(i / 17)
        const strata =
          1 +
          0.075 * Math.sin(wave * 694) +
          0.07 * Math.cos(wave * 311) +
          0.06 * Math.sin(wave * 161) +
          0.025 * Math.cos(i * 13.869 + j * 4.91)
        const c = shade(base, light * strata * (theme === 'atlas' ? 1 - 0.16 * t : 1.04 - 0.62 * t))
        coords.push(px, depth, pz)
        colors.push(c.r, c.g, c.b)
        if (i > 0 && j > 0) idx.push(k - bands - 2, k - 1, k, k - bands - 2, k, k - bands - 1)
      }
    }
  }
  const edge = new T.BufferGeometry()
  edge.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  edge.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  edge.setIndex(idx)
  group.add(new T.Mesh(edge, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })))
  return group
}

function clearGroup(scene: T.Scene) {
  scene.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.geometry.dispose()
      o.material.map?.dispose()
      o.material.dispose()
    }
  })
  scene.clear()
}

export class Relief {
  renderer?: T.WebGLRenderer
  world = new T.Scene()
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  worker?: Worker
  texture?: HTMLCanvasElement
  model!: Model
  theme: Style = 'natural'
  points: Vertex[] = []
  cache = document.createElement('canvas')
  last = ''
  baked = new Map<Style, HTMLCanvasElement>()
  version = 0
  isReady = false
  src?: Field
  projectPoint!: (p: ReturnType<typeof at>) => XYZ
  flat = false
  constructor() {
    try {
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
      if (gl)
        this.renderer = new T.WebGLRenderer({
          canvas,
          context: gl,
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        })
    } catch {
      this.renderer = undefined
    }
    this.flat = !this.renderer
  }
  dispose() {
    this.worker?.terminate()
    clearGroup(this.world)
    this.renderer?.dispose()
    this.renderer?.forceContextLoss()
    this.baked.clear()
  }
  load(model: Model, theme: Style, onReady: (failed?: boolean) => void) {
    const id = ++this.version
    const trail = simplify(model.track, 2400)
    const proj = localProjector(model)
    this.model = model
    this.last = ''
    this.projectPoint = proj
    this.points = trail.points.map((p, i) => ({
      pos: proj(p),
      t: trail.distances[i] / trail.distance,
      gap: !!p.breakBefore,
    }))
    this.worker?.terminate()
    const field = model.field
    const changed = field !== this.src
    if (changed) this.baked.clear()
    this.src = field
    if (!field) {
      this.texture = undefined
      this.theme = theme
      this.isReady = true
      clearGroup(this.world)
      onReady()
      return
    }
    const done = (canvas: HTMLCanvasElement) => {
      if (this.version !== id) return
      if (this.texture !== canvas) {
        clearGroup(this.world)
        const texture = new T.CanvasTexture(canvas)
        texture.colorSpace = T.SRGBColorSpace
        texture.anisotropy = Math.min(8, this.renderer?.capabilities.getMaxAnisotropy() ?? 1)
        if (this.renderer) this.world.add(buildTerrain(field, theme, texture))
        this.texture = canvas
      }
      this.theme = theme
      this.last = ''
      this.isReady = true
      onReady()
    }
    const previous = this.baked.get(theme)
    if (previous) {
      done(previous)
      return
    }
    this.isReady = false
    const worker = (this.worker = new Shader())
    worker.onmessage = ({ data }) => {
      if (id !== this.version) return
      const c = document.createElement('canvas')
      c.width = c.height = field.size
      c.getContext('2d')!.putImageData(new ImageData(data.image, field.size, field.size), 0, 0)
      this.baked.set(theme, c)
      done(c)
      worker.terminate()
    }
    worker.onerror = () => {
      if (id === this.version) onReady(true)
    }
    worker.postMessage({ field, theme, scene: model.demo, id })
  }
  draw(ctx: Ctx, r: Render) {
    if (!this.isReady) return
    const { x, y, scale, cam, t, ratio = 1 } = r
    const { yaw } = cam
    const pitch = this.flat && this.model.field ? Math.PI / 2 : cam.pitch
    const s = scale * cam.zoom
    const ca = Math.cos(yaw),
      sa = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch)
    const high = r.zoomY ?? 1
    const point = ([a, b, c]: XYZ): [number, number] => [
      x + s * (ca * a - sa * c),
      y + s * ((sa * a + ca * c) * sp - b * cp * high),
    ]
    const gl = this.renderer
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    const drawBase = () => {
      ctx.beginPath()
      for (const [a, c] of corner) ctx.lineTo(...point([a, floor, c]))
      ctx.closePath()
    }
    ctx.save()
    ctx.shadowColor = 'rgba(20,33,45,.29)'
    ctx.shadowOffsetY = scale * 0.035
    ctx.shadowBlur = scale * 0.06
    ctx.fillStyle = this.theme === 'ink' ? '#354657' : '#e2e4df'
    drawBase()
    ctx.fill()
    ctx.restore()
    if (this.model.field && gl) {
      const w = Math.min(3200, Math.round(scale * 1.49)),
        h = Math.min(3200, Math.round(scale * 1.63))
      const key = [w, h, yaw, pitch, high].join()
      if (this.last !== key) {
        this.last = key
        const camera = this.camera
        // Область камеры привязана к модели, поэтому при экспорте не зависит от окна.
        camera.left = -0.745
        camera.right = -camera.left
        camera.top = 0.85
        camera.bottom = -0.78
        camera.position.set(sa * cp * 3, sp * 3, ca * cp * 3)
        camera.lookAt(0, 0, 0)
        camera.updateProjectionMatrix()
        this.world.scale.y = high
        if (gl.domElement.width !== w || gl.domElement.height !== h) gl.setSize(w, h, false)
        gl.render(this.world, camera)
        if (this.cache.width !== w || this.cache.height !== h) {
          this.cache.width = w
          this.cache.height = h
        }
        const layer = this.cache.getContext('2d')!
        layer.globalCompositeOperation = 'copy'
        layer.drawImage(gl.domElement, 0, 0)
      }
      ctx.drawImage(this.cache, x - 0.745 * s, y - 0.85 * s, 1.49 * s, 1.63 * s)
    } else if (this.texture && this.model.field) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(yaw)
      ctx.drawImage(this.texture, -s / 2, -s / 2, s, s)
      ctx.restore()
    } else {
      ctx.save()
      drawBase()
      ctx.clip()
      ctx.strokeStyle = this.theme === 'ink' ? '#657081' : '#b4bdba'
      ctx.lineWidth = 0.85 * ratio
      for (let i = -10; i <= 10; i++)
        for (const d of [0, 1]) {
          ctx.beginPath()
          for (const k of [-0.5, 0.5]) ctx.lineTo(...point([d ? k : i / 20, floor, d ? i / 20 : k]))
          ctx.stroke()
        }
      ctx.restore()
      const ink = this.theme === 'ink'
      ctx.fillStyle = ink ? 'rgba(130,192,209,.46)' : 'rgba(72,103,112,.40)'
      for (let i = 1; i < this.points.length; i++) {
        const p = this.points[i - 1].pos,
          q = this.points[i].pos
        if (this.points[i].gap) continue
        ctx.beginPath()
        for (const pos of [p, q, [q[0], floor, q[2]], [p[0], floor, p[2]]] as XYZ[]) ctx.lineTo(...point(pos))
        ctx.fill()
      }
    }
    const track = this.model.track
    const spot = at(track, t)
    const here = point(this.projectPoint(spot))
    const line = r.line ?? accent
    const route = (limit: number) => {
      ctx.beginPath()
      let started = false
      for (const v of this.points) {
        if (v.t > limit) break
        const p = point(v.pos)
        if (v.gap || !started) ctx.moveTo(...p)
        else ctx.lineTo(...p)
        started = true
      }
      if (limit < 1 && started) ctx.lineTo(...here)
    }
    const weight = clamp(scale / 190, 2.4 * ratio, 5 * ratio)
    route(1)
    ctx.strokeStyle = 'rgba(18,30,39,.46)'
    ctx.lineWidth = weight + 3 * ratio
    ctx.stroke()
    ctx.strokeStyle = '#fffef6'
    ctx.lineWidth = weight + ratio
    ctx.stroke()
    ctx.strokeStyle = r.highlight ? '#38454c' : line
    ctx.lineWidth = weight * 0.57
    ctx.setLineDash([weight * 1.2, weight * 1.6])
    ctx.stroke()
    ctx.setLineDash([])
    if (!r.highlight) {
      route(t)
      ctx.strokeStyle = line
      ctx.lineWidth = weight
      ctx.stroke()
    }
    const dot = (p: [number, number], rad: number, bg: string) => {
      ctx.beginPath()
      ctx.arc(...p, rad * ratio, 0, tau)
      ctx.fillStyle = bg
      ctx.fill()
    }
    // У разрыва обе границы имеют общий километраж, но разные координаты.
    // Для подсветки берём точки выбранного участка вместе с точными краями.
    if (r.highlight) {
      const section = r.highlight
      const path = (p: typeof spot) => point(this.projectPoint(p))
      ctx.beginPath()
      for (const [i, p] of section.points.entries()) {
        if (!i || p.breakBefore) ctx.moveTo(...path(p))
        else ctx.lineTo(...path(p))
      }
      ctx.strokeStyle = '#182631'
      ctx.lineWidth = weight + 5 * ratio
      ctx.stroke()
      ctx.strokeStyle = line
      ctx.lineWidth = weight + 2 * ratio
      ctx.stroke()
      const start = path(section.points[0]),
        end = path(section.points.at(-1)!)
      dot(start, 7.5, '#132431')
      dot(start, 5.5, '#fff')
      dot(start, 3, '#132431')
      dot(end, 10, '#132431')
      dot(end, 8, '#fff')
      dot(end, 5.5, line)
      ctx.restore()
      return
    }
    for (const v of [this.points[0], this.points.at(-1)!]) {
      const p = point(v.pos)
      dot(p, 7, '#16242b')
      dot(p, 5, 'white')
      dot(p, 2.8, v.t === 0 ? line : '#16242b')
    }
    for (const [index, note] of (r.notes ?? []).entries()) {
      const [px, py] = point(this.projectPoint(at(track, note.at)))
      const q: [number, number] = [px, py + 18 * ratio]
      ctx.beginPath()
      ctx.moveTo(px, py)
      ctx.lineTo(...q)
      ctx.strokeStyle = '#14222a'
      ctx.lineWidth = 1.5 * ratio
      ctx.stroke()
      dot(q, 10, '#fff')
      dot(q, 8.5, '#16242b')
      ctx.font = '700 ' + 11 * ratio + 'px "Manrope Variable", sans-serif'
      ctx.fillStyle = 'white'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(index + 1), q[0], q[1] - 0.5 * ratio)
    }
    ctx.shadowColor = 'rgba(16,23,26,.36)'
    ctx.shadowBlur = 5 * ratio
    dot(here, 8.5, 'white')
    ctx.shadowBlur = 0
    dot(here, 5.5, line)
    if (r.badge && track.hasElevation && !spot.missingEle) {
      const nearest = r.notes?.find((n) => Math.abs(n.at - t) < 0.022)
      const label = nearest ? nearest.title : meters(spot.ele, r.en)
      ctx.font = '700 ' + 13 * ratio + 'px "Manrope Variable", sans-serif'
      const w = Math.min(ctx.measureText(label).width + 24 * ratio, ctx.canvas.width * 0.65),
        h = 30 * ratio
      const left = clamp(here[0] - w / 2, 5 * ratio, ctx.canvas.width - w - 5 * ratio),
        top = here[1] - 61 * ratio
      ctx.beginPath()
      ctx.moveTo(here[0], top + h)
      ctx.lineTo(here[0], here[1] - 7 * ratio)
      ctx.strokeStyle = '#14222a'
      ctx.lineWidth = 1.5 * ratio
      ctx.stroke()
      ctx.fillStyle = '#192327'
      ctx.beginPath()
      ctx.roundRect(left, top, w, h, 8 * ratio)
      ctx.fill()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = 'white'
      ctx.fillText(label, left + w * 0.5, top + h * 0.48, w - 18 * ratio)
    }
    ctx.restore()
  }
}
