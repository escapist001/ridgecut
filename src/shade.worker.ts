import type { Field } from './terrain.ts'
import { extents, clamp, type Style } from './model.ts'

function tint(a: number[], b: number[], d: number) {
  const f = clamp(d)
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}
// Несколько масштабов нормали, затенение соседних долин и жёсткие тени от вершин
// запекаются один раз. Вращение не запускает повторные расчёты для каждого пикселя.
function bake(field: Field, theme: Style, scene: string) {
  const { heights: h, size: n } = field
  const { low, delta, width } = extents(field)
  const step = width / (n - 1)
  const image = new Uint8ClampedArray(n * n * 4)
  const dry = scene === 'canyon'
  let seed = 31245382
  const rand = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296 - 0.5
  }
  const at = (x: number, y: number) => h[clamp(y, 0, n - 1) * n + clamp(x, 0, n - 1)]
  const contour = delta > 1500 ? 100 : delta > 750 ? 50 : delta > 200 ? 20 : 5
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        a = h[i],
        v = (a - low) / delta
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * step),
        dz = (at(x, y + 1) - at(x, y - 1)) / (2 * step)
      const steep = Math.hypot(dx, dz),
        dot = (dx * 0.75 + dz * 0.48 + 0.48) / Math.sqrt(1 + steep * steep)
      const shade = clamp(0.3 + dot * 0.88, 0.06, 1.25)
      let horizon = 0,
        occ = 0
      for (const k of [3, 8, 18, 42, 88, 158]) {
        const w = Math.min(n / 4, k)
        const avg = (at(x + w, y) + at(x - w, y) + at(x, y - w) + at(x, y + w)) * 0.25
        occ += clamp((avg - a) / (step * w), -0.16, 0.23)
      }
      for (let k = 2; k < Math.min(x + 1, 245); k += Math.max(1, Math.floor(k * 0.19))) {
        const slope = (at(x - k, y - Math.round(k * 0.62)) - a) / (step * k * 1.17)
        horizon = Math.max(horizon, slope)
      }
      const sun = 1 - clamp((horizon - 0.49) * 10)
      const noise = rand(),
        rock = clamp((steep - 0.32) * 2.1 + noise * 0.25)
      const z = clamp((shade * 0.58 + 0.32) * (0.76 + 0.24 * sun) - occ * 0.26, 0.16, 1.1)
      let rgb: number[]
      if (theme === 'natural') {
        const strata = Math.sin(a / 9) * 4 + Math.sin(a / 30) * 3
        const meadow = dry
          ? [197 + strata, 118 + strata, 76 + strata]
          : tint([69, 100, 80], [148, 154, 121], v * 3.1)
        const stone = dry
          ? [225 + strata, 166 + strata, 119 + strata]
          : [132 + strata, 139 + strata, 143 + strata]
        const base = tint(meadow, stone, Math.max(rock, (v - 0.21) * 4))
        const snow = clamp(
          (v - (scene === 'fuji' ? 0.51 : 0.33)) * 6.4 +
            (0.57 - steep) * 1.9 +
            noise * 0.52 -
            (dot - 0.35) * 0.28,
        )
        const paint = tint(base, [249, 253, 255], dry ? 0 : snow)
        const bright = z + noise * (0.043 + rock * 0.11)
        rgb = [paint[0] * bright, paint[1] * bright + 6 * (1 - z), paint[2] * bright + 24 * (1 - z)]
        if (!dry && a <= 1 && steep < 0.03) rgb = [105, 158, 174]
      } else {
        const r = Math.abs(a / contour - Math.round(a / contour)) * contour
        const line = clamp(1.2 - r / (0.9 + step * steep * 0.79))
        const dark = theme === 'ink'
        const base = dark ? tint([22, 32, 49], [77, 112, 137], v) : tint([202, 212, 190], [255, 249, 230], v)
        const factor = dark ? 0.5 + 0.85 * z : 0.76 + 0.32 * z
        const d = noise * 6 + line * (dark ? 57 : -52)
        rgb = [base[0] * factor + d, base[1] * factor + d, base[2] * factor + d]
      }
      image[i * 4] = rgb[0]
      image[i * 4 + 1] = rgb[1]
      image[i * 4 + 2] = rgb[2]
      image[i * 4 + 3] = 255
    }
  return image
}
self.onmessage = ({ data }) => {
  const image = bake(data.field, data.theme, data.scene)
  self.postMessage({ id: data.id, image }, { transfer: [image.buffer] })
}
