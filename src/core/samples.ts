import type { RGBColor, RGBImage } from './types'

export interface SamplePicture {
  id: string
  title: string
  subtitle: string
}

export const SAMPLE_PICTURES: SamplePicture[] = [
  { id: 'citrus', title: 'Citrus Market', subtitle: 'Fruit stalls in late afternoon' },
  { id: 'sunflower', title: 'Sunflower Sky', subtitle: 'Gold petals, blue sky, soft clouds' },
  { id: 'mountain', title: 'Mountain Lake', subtitle: 'Still water under pine ridges' },
  { id: 'night-emblem', title: 'Night Emblem', subtitle: 'A floating charm on solid black' },
]

export const SAMPLE_SOURCE_RESOLUTION = 256

export function sampleImage(id: string, size = SAMPLE_SOURCE_RESOLUTION): RGBImage {
  switch (id) {
    case 'sunflower':
      return sunflowerSky(size)
    case 'mountain':
      return mountainLake(size)
    case 'night-emblem':
      return nightEmblem(size)
    default:
      return citrusMarket(size)
  }
}

function citrusMarket(size: number): RGBImage {
  return render(size, (x, y, n) => {
    const u = x / (n - 1)
    const v = y / (n - 1)
    let color = mix({ r: 0.96, g: 0.78, b: 0.42 }, { r: 0.86, g: 0.48, b: 0.28 }, v)
    if (v > 0.62) {
      color = mix({ r: 0.55, g: 0.32, b: 0.18 }, { r: 0.38, g: 0.22, b: 0.12 }, (v - 0.62) / 0.38)
    }
    if (v < 0.22) {
      const stripe = Math.floor(u * 10) % 2 === 0
      color = stripe ? { r: 0.86, g: 0.18, b: 0.22 } : { r: 0.96, g: 0.9, b: 0.78 }
    }
    color = fruit(color, u, v, 0.25, 0.48, 0.11, { r: 0.98, g: 0.62, b: 0.12 })
    color = fruit(color, u, v, 0.48, 0.52, 0.13, { r: 0.98, g: 0.84, b: 0.18 })
    color = fruit(color, u, v, 0.72, 0.47, 0.12, { r: 0.72, g: 0.86, b: 0.22 })
    color = fruit(color, u, v, 0.36, 0.7, 0.1, { r: 0.92, g: 0.28, b: 0.32 })
    color = fruit(color, u, v, 0.62, 0.72, 0.11, { r: 0.56, g: 0.28, b: 0.72 })
    return color
  })
}

function sunflowerSky(size: number): RGBImage {
  return render(size, (x, y, n) => {
    const u = x / (n - 1)
    const v = y / (n - 1)
    let color = mix({ r: 0.33, g: 0.62, b: 0.95 }, { r: 0.62, g: 0.82, b: 0.98 }, v)
    color = blob(color, u, v, 0.22, 0.2, 0.16, 0.07, { r: 0.96, g: 0.97, b: 0.99 })
    color = blob(color, u, v, 0.3, 0.22, 0.1, 0.06, { r: 0.93, g: 0.95, b: 0.98 })
    color = blob(color, u, v, 0.74, 0.16, 0.14, 0.06, { r: 0.97, g: 0.98, b: 1 })
    if (v > 0.72) {
      color = mix({ r: 0.28, g: 0.55, b: 0.22 }, { r: 0.18, g: 0.4, b: 0.16 }, (v - 0.72) / 0.28)
    }
    if (Math.abs(u - 0.5) < 0.025 && v > 0.48 && v < 0.86) {
      color = { r: 0.22, g: 0.48, b: 0.18 }
    }
    color = blob(color, u, v, 0.4, 0.68, 0.1, 0.045, { r: 0.3, g: 0.62, b: 0.24 })
    color = blob(color, u, v, 0.61, 0.73, 0.11, 0.04, { r: 0.26, g: 0.56, b: 0.2 })
    const dx = u - 0.5
    const dy = v - 0.4
    const angle = Math.atan2(dy, dx)
    const radius = Math.hypot(dx, dy)
    const petal = 0.2 + 0.045 * Math.cos(angle * 12)
    if (radius < petal && radius > 0.09) {
      const shade = 0.85 + 0.15 * Math.cos(angle * 12)
      color = { r: 0.98 * shade, g: 0.78 * shade, b: 0.12 }
    }
    if (radius <= 0.095) {
      color = mix({ r: 0.42, g: 0.24, b: 0.08 }, { r: 0.28, g: 0.14, b: 0.05 }, radius / 0.095)
    }
    return color
  })
}

function mountainLake(size: number): RGBImage {
  return render(size, (x, y, n) => {
    const u = x / (n - 1)
    const v = y / (n - 1)
    let color = mix({ r: 0.42, g: 0.68, b: 0.92 }, { r: 0.78, g: 0.88, b: 0.96 }, v)
    color = blob(color, u, v, 0.18, 0.16, 0.14, 0.06, { r: 0.97, g: 0.98, b: 1 })
    color = blob(color, u, v, 0.7, 0.12, 0.16, 0.05, { r: 0.95, g: 0.97, b: 0.99 })

    const ridge = 0.38 + 0.08 * Math.sin(u * 9) + 0.04 * Math.sin(u * 21)
    if (v > ridge && v < 0.58) {
      const shade = 0.28 + 0.18 * (v - ridge)
      color = { r: 0.22 + shade * 0.2, g: 0.34 + shade * 0.15, b: 0.28 }
    }
    const peak = 0.28 + 0.16 * Math.abs(u - 0.52)
    if (v > peak && v < ridge + 0.04 && u > 0.28 && u < 0.78) {
      color = mix({ r: 0.55, g: 0.58, b: 0.62 }, { r: 0.32, g: 0.36, b: 0.4 }, (v - peak) / 0.2)
      if (v < peak + 0.05) color = { r: 0.92, g: 0.94, b: 0.96 }
    }

    if (v >= 0.58) {
      const depth = (v - 0.58) / 0.42
      color = mix({ r: 0.18, g: 0.46, b: 0.62 }, { r: 0.08, g: 0.24, b: 0.38 }, depth)
      const ripple = 0.03 * Math.sin(u * 28 + v * 14)
      color = mix(color, { r: 0.35, g: 0.62, b: 0.72 }, 0.18 + ripple)
      if (v < 0.64) {
        color = mix(color, { r: 0.55, g: 0.7, b: 0.78 }, 0.35)
      }
    }

    if (v > 0.78) {
      color = mix(color, { r: 0.16, g: 0.38, b: 0.2 }, 0.55)
    }
    if (Math.abs(u - 0.12) < 0.03 && v > 0.7) color = { r: 0.18, g: 0.36, b: 0.16 }
    if (Math.abs(u - 0.88) < 0.035 && v > 0.68) color = { r: 0.16, g: 0.32, b: 0.14 }
    color = blob(color, u, v, 0.2, 0.86, 0.08, 0.04, { r: 0.42, g: 0.4, b: 0.36 })
    return color
  })
}

function nightEmblem(size: number): RGBImage {
  const black = { r: 0, g: 0, b: 0 }
  const cream = { r: 0.97, g: 0.93, b: 0.82 }
  const coral = { r: 0.93, g: 0.4, b: 0.36 }
  const teal = { r: 0.2, g: 0.66, b: 0.68 }
  const gold = { r: 0.96, g: 0.76, b: 0.2 }
  return render(size, (x, y, n) => {
    const u = x / (n - 1)
    const v = y / (n - 1)
    let color = black
    color = blob(color, u, v, 0.5, 0.54, 0.27, 0.22, cream)
    color = blob(color, u, v, 0.34, 0.5, 0.13, 0.12, cream)
    color = blob(color, u, v, 0.66, 0.5, 0.13, 0.12, cream)
    color = blob(color, u, v, 0.5, 0.4, 0.16, 0.13, cream)
    color = blob(color, u, v, 0.5, 0.56, 0.16, 0.13, coral)
    color = blob(color, u, v, 0.5, 0.56, 0.08, 0.07, teal)
    color = blob(color, u, v, 0.5, 0.3, 0.045, 0.045, gold)
    if (Math.abs(u - 0.5) < 0.012 && v > 0.22 && v < 0.3) color = gold
    color = blob(color, u, v, 0.43, 0.5, 0.028, 0.034, black)
    color = blob(color, u, v, 0.57, 0.5, 0.028, 0.034, black)
    color = blob(color, u, v, 0.5, 0.62, 0.05, 0.018, { r: 0.72, g: 0.28, b: 0.3 })
    return color
  })
}

function render(size: number, pixel: (x: number, y: number, n: number) => RGBColor): RGBImage {
  const pixels: RGBColor[] = []
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const c = pixel(x, y, size)
      pixels.push({
        r: Math.min(1, Math.max(0, c.r)),
        g: Math.min(1, Math.max(0, c.g)),
        b: Math.min(1, Math.max(0, c.b)),
      })
    }
  }
  return { width: size, height: size, pixels }
}

function mix(a: RGBColor, b: RGBColor, t: number): RGBColor {
  const u = Math.min(1, Math.max(0, t))
  return { r: a.r + (b.r - a.r) * u, g: a.g + (b.g - a.g) * u, b: a.b + (b.b - a.b) * u }
}

function blob(
  base: RGBColor,
  u: number,
  v: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: RGBColor,
): RGBColor {
  const dx = (u - cx) / rx
  const dy = (v - cy) / ry
  const d = dx * dx + dy * dy
  if (d <= 1) return fill
  if (d < 1.18) return mix(fill, base, (d - 1) / 0.18)
  return base
}

function fruit(base: RGBColor, u: number, v: number, cx: number, cy: number, r: number, fill: RGBColor): RGBColor {
  let color = blob(base, u, v, cx, cy, r, r, fill)
  color = blob(color, u, v, cx - r * 0.25, cy - r * 0.28, r * 0.22, r * 0.16, { r: 1, g: 1, b: 0.92 })
  if (Math.abs(u - cx) < 0.012 && v < cy - r * 0.7 && v > cy - r * 1.15) {
    color = { r: 0.28, g: 0.46, b: 0.18 }
  }
  return color
}

export function imageToCanvas(image: RGBImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const data = ctx.createImageData(image.width, image.height)
  for (let i = 0; i < image.pixels.length; i += 1) {
    const p = image.pixels[i]
    data.data[i * 4] = Math.round(p.r * 255)
    data.data[i * 4 + 1] = Math.round(p.g * 255)
    data.data[i * 4 + 2] = Math.round(p.b * 255)
    data.data[i * 4 + 3] = 255
  }
  ctx.putImageData(data, 0, 0)
  return canvas
}

export function canvasToImage(canvas: HTMLCanvasElement): RGBImage {
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width: canvas.width, height: canvas.height, pixels: [] }
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const pixels: RGBColor[] = []
  for (let i = 0; i < canvas.width * canvas.height; i += 1) {
    pixels.push({
      r: data.data[i * 4] / 255,
      g: data.data[i * 4 + 1] / 255,
      b: data.data[i * 4 + 2] / 255,
    })
  }
  return { width: canvas.width, height: canvas.height, pixels }
}
