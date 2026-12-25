import {
  clusteringDistance,
  deltaE,
  linearToSrgb,
  oklabChroma,
  oklabHue,
  oklabToSrgb,
  srgbToLinear,
  srgbToOklab,
} from './oklab'
import { fnv1a64, mixHash, SeededGenerator } from './rng'
import type {
  BiasSettings,
  OklabColor,
  PaletteColor,
  QuantizationResult,
  QuantizedGrid,
  RGBColor,
  RGBImage,
} from './types'
import { clampBias, clampGridSize, clampHueCount, FORMICA_VERSION } from './types'

const MAX_ITERATIONS = 24
const NEAR_DUPLICATE_DELTA_E = 0.02

export function downscale(image: RGBImage, size: number): RGBImage {
  if (image.width === size && image.height === size) return image
  const pixels: RGBColor[] = new Array(size * size)
  const scaleX = image.width / size
  const scaleY = image.height / size

  for (let y = 0; y < size; y += 1) {
    const y0 = Math.floor(y * scaleY)
    const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((y + 1) * scaleY)))
    for (let x = 0; x < size; x += 1) {
      const x0 = Math.floor(x * scaleX)
      const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((x + 1) * scaleX)))
      let lr = 0
      let lg = 0
      let lb = 0
      let count = 0
      for (let sy = y0; sy < y1; sy += 1) {
        for (let sx = x0; sx < x1; sx += 1) {
          const p = image.pixels[sy * image.width + sx]
          lr += srgbToLinear(p.r)
          lg += srgbToLinear(p.g)
          lb += srgbToLinear(p.b)
          count += 1
        }
      }
      if (count === 0) count = 1
      pixels[y * size + x] = {
        r: linearToSrgb(lr / count),
        g: linearToSrgb(lg / count),
        b: linearToSrgb(lb / count),
      }
    }
  }
  return { width: size, height: size, pixels }
}

export function squareCrop(image: RGBImage, cropX: number, cropY: number, cropSize: number): RGBImage {
  const side = Math.min(image.width, image.height)
  const size = Math.max(1, Math.round(side * Math.min(1, Math.max(0.05, cropSize))))
  const maxX = image.width - size
  const maxY = image.height - size
  const x0 = Math.min(maxX, Math.max(0, Math.round(maxX * Math.min(1, Math.max(0, cropX)))))
  const y0 = Math.min(maxY, Math.max(0, Math.round(maxY * Math.min(1, Math.max(0, cropY)))))
  const pixels: RGBColor[] = []
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      pixels.push(image.pixels[(y0 + y) * image.width + (x0 + x)])
    }
  }
  return { width: size, height: size, pixels }
}

export function quantize(
  image: RGBImage,
  gridSize: number,
  hueCount: number,
  bias: BiasSettings,
  seed?: bigint,
): QuantizationResult {
  const n = clampGridSize(gridSize)
  const k = clampHueCount(hueCount)
  const clampedBias = clampBias(bias)
  const scaled = downscale(image, n)
  const labs = applyBias(scaled, clampedBias)
  const weights = featureWeights(labs, n, clampedBias.featurePreservation)
  const derivedSeed = seed ?? hashInputs(scaled, n, k, clampedBias)
  const rng = new SeededGenerator(derivedSeed)

  let centroids = kMeansPlusPlus(labs, weights, k, rng, clampedBias.perceptualClustering)
  centroids = lloyd(labs, weights, centroids, clampedBias.perceptualClustering)
  centroids = splitUntilHueCount(labs, weights, centroids, k, clampedBias.perceptualClustering)

  const paletteLabs = [...centroids].sort((lhs, rhs) => {
    if (Math.abs(lhs.L - rhs.L) > 1e-9) return lhs.L - rhs.L
    if (Math.abs(oklabHue(lhs) - oklabHue(rhs)) > 1e-9) return oklabHue(lhs) - oklabHue(rhs)
    return oklabChroma(lhs) - oklabChroma(rhs)
  })

  const cells = new Array<number>(n * n)
  for (let i = 0; i < n * n; i += 1) {
    cells[i] = nearestIndex(labs[i], paletteLabs, clampedBias.perceptualClustering)
  }

  const counts = new Array<number>(paletteLabs.length).fill(0)
  for (const cell of cells) counts[cell] += 1

  const remap = new Array<number>(paletteLabs.length).fill(-1)
  const compactLabs: OklabColor[] = []
  for (let i = 0; i < paletteLabs.length; i += 1) {
    if (counts[i] > 0) {
      remap[i] = compactLabs.length
      compactLabs.push(paletteLabs[i])
    }
  }
  if (compactLabs.length !== paletteLabs.length) {
    for (let i = 0; i < cells.length; i += 1) {
      cells[i] = remap[cells[i]]
    }
  }

  const merged = mergeNearDuplicateHues(compactLabs, cells)
  const sorted = sortPaletteLabs(merged.labs)
  const sortRemap = new Array<number>(merged.labs.length).fill(0)
  for (let i = 0; i < merged.labs.length; i += 1) {
    sortRemap[i] = sorted.findIndex((lab) => lab === merged.labs[i])
  }
  const remappedCells = merged.cells.map((cell) => sortRemap[cell] ?? cell)
  const finalCounts = new Array<number>(sorted.length).fill(0)
  for (const cell of remappedCells) finalCounts[cell] += 1

  const palette: PaletteColor[] = sorted.map((lab) => ({
    srgb: oklabToSrgb(lab),
    oklab: lab,
  }))
  const grid: QuantizedGrid = { size: n, cells: remappedCells }
  return {
    palette,
    grid,
    colorCounts: finalCounts,
    effectiveHueCount: palette.length,
  }
}

function sortPaletteLabs(labs: OklabColor[]): OklabColor[] {
  return [...labs].sort((lhs, rhs) => {
    if (Math.abs(lhs.L - rhs.L) > 1e-9) return lhs.L - rhs.L
    if (Math.abs(oklabHue(lhs) - oklabHue(rhs)) > 1e-9) return oklabHue(lhs) - oklabHue(rhs)
    return oklabChroma(lhs) - oklabChroma(rhs)
  })
}

function mergeNearDuplicateHues(
  labs: OklabColor[],
  cells: number[],
): { labs: OklabColor[]; cells: number[] } {
  const currentLabs = labs.map((lab) => ({ ...lab }))
  const currentCells = cells.slice()
  let merged = true
  while (merged && currentLabs.length > 1) {
    merged = false
    const counts = new Array<number>(currentLabs.length).fill(0)
    for (const cell of currentCells) counts[cell] += 1
    outer: for (let i = 0; i < currentLabs.length; i += 1) {
      for (let j = i + 1; j < currentLabs.length; j += 1) {
        if (deltaE(currentLabs[i], currentLabs[j]) >= NEAR_DUPLICATE_DELTA_E) continue
        const keep = counts[i] >= counts[j] ? i : j
        const drop = keep === i ? j : i
        const total = Math.max(1, counts[keep] + counts[drop])
        currentLabs[keep] = {
          L: (currentLabs[keep].L * counts[keep] + currentLabs[drop].L * counts[drop]) / total,
          a: (currentLabs[keep].a * counts[keep] + currentLabs[drop].a * counts[drop]) / total,
          b: (currentLabs[keep].b * counts[keep] + currentLabs[drop].b * counts[drop]) / total,
        }
        for (let c = 0; c < currentCells.length; c += 1) {
          if (currentCells[c] === drop) currentCells[c] = keep
        }
        currentLabs.splice(drop, 1)
        for (let c = 0; c < currentCells.length; c += 1) {
          if (currentCells[c] > drop) currentCells[c] -= 1
        }
        merged = true
        break outer
      }
    }
  }
  return { labs: currentLabs, cells: currentCells }
}

export function colorCountsFor(grid: QuantizedGrid, paletteCount: number): number[] {
  const counts = new Array<number>(paletteCount).fill(0)
  for (const cell of grid.cells) {
    if (cell < paletteCount) counts[cell] += 1
  }
  return counts
}

function applyBias(image: RGBImage, bias: BiasSettings): OklabColor[] {
  return image.pixels.map((pixel) => {
    const lab = srgbToOklab(pixel)
    lab.L = 0.5 + (lab.L - 0.5) * (1 + bias.contrast)
    const chromaScale = 1 + bias.saturation
    lab.a *= chromaScale
    lab.b *= chromaScale
    return lab
  })
}

function featureWeights(labs: OklabColor[], size: number, featurePreservation: number): number[] {
  const weights = new Array<number>(labs.length).fill(1)
  if (featurePreservation <= 0) return weights
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x
      const l = labs[i].L
      const lx = labs[y * size + Math.min(size - 1, x + 1)].L - labs[y * size + Math.max(0, x - 1)].L
      const ly = labs[Math.min(size - 1, y + 1) * size + x].L - labs[Math.max(0, y - 1) * size + x].L
      const mag = Math.sqrt(lx * lx + ly * ly)
      const centerBoost = 1 - Math.min(1, Math.hypot(x / size - 0.5, y / size - 0.5) * 1.4)
      weights[i] = 1 + featurePreservation * (mag * 6 + centerBoost * 0.35 + Math.abs(l - 0.5) * 0.05)
    }
  }
  return weights
}

function hashInputs(image: RGBImage, gridSize: number, hueCount: number, bias: BiasSettings): bigint {
  const bytes: number[] = []
  for (const p of image.pixels) {
    bytes.push(Math.round(p.r * 255), Math.round(p.g * 255), Math.round(p.b * 255))
  }
  const buffer = new ArrayBuffer(8)
  const view = new DataView(buffer)
  const bits = (value: number) => {
    view.setFloat64(0, value)
    return view.getBigUint64(0)
  }
  return mixHash(
    fnv1a64(bytes),
    BigInt(gridSize),
    BigInt(hueCount),
    bits(bias.perceptualClustering),
    bits(bias.saturation),
    bits(bias.contrast),
    bits(bias.featurePreservation),
    BigInt(FORMICA_VERSION.pipeline),
  )
}

function kMeansPlusPlus(
  points: OklabColor[],
  weights: number[],
  k: number,
  rng: SeededGenerator,
  perceptual: number,
): OklabColor[] {
  const n = points.length
  const centroids: OklabColor[] = []
  centroids.push(points[weightedIndex(weights, rng)])
  const dist = new Array<number>(n).fill(Number.POSITIVE_INFINITY)
  while (centroids.length < k) {
    const last = centroids[centroids.length - 1]
    let total = 0
    for (let i = 0; i < n; i += 1) {
      const d = clusteringDistance(points[i], last, perceptual)
      if (d < dist[i]) dist[i] = d
      total += dist[i] * weights[i]
    }
    if (total <= 1e-18) {
      centroids.push(points[rng.nextInt(n)])
      continue
    }
    let pick = rng.nextDouble() * total
    let chosen = n - 1
    for (let i = 0; i < n; i += 1) {
      pick -= dist[i] * weights[i]
      if (pick <= 0) {
        chosen = i
        break
      }
    }
    centroids.push(points[chosen])
  }
  return centroids
}

function weightedIndex(weights: number[], rng: SeededGenerator): number {
  const total = weights.reduce((sum, w) => sum + w, 0)
  let pick = rng.nextDouble() * Math.max(total, 1e-12)
  for (let i = 0; i < weights.length; i += 1) {
    pick -= weights[i]
    if (pick <= 0) return i
  }
  return weights.length - 1
}

function lloyd(points: OklabColor[], weights: number[], centroids: OklabColor[], perceptual: number): OklabColor[] {
  const next = centroids.map((c) => ({ ...c }))
  const k = next.length
  const n = points.length
  const assignment = new Array<number>(n).fill(0)

  for (let iter = 0; iter < MAX_ITERATIONS; iter += 1) {
    let changed = false
    for (let i = 0; i < n; i += 1) {
      const idx = nearestIndex(points[i], next, perceptual)
      if (assignment[i] !== idx) {
        assignment[i] = idx
        changed = true
      }
    }
    const sumL = new Array<number>(k).fill(0)
    const sumA = new Array<number>(k).fill(0)
    const sumB = new Array<number>(k).fill(0)
    const sumW = new Array<number>(k).fill(0)
    for (let i = 0; i < n; i += 1) {
      const c = assignment[i]
      const w = weights[i]
      sumL[c] += points[i].L * w
      sumA[c] += points[i].a * w
      sumB[c] += points[i].b * w
      sumW[c] += w
    }
    for (let c = 0; c < k; c += 1) {
      if (sumW[c] > 1e-12) {
        next[c] = { L: sumL[c] / sumW[c], a: sumA[c] / sumW[c], b: sumB[c] / sumW[c] }
      }
    }
    if (!changed) break
  }
  return next
}

function splitUntilHueCount(
  points: OklabColor[],
  weights: number[],
  centroids: OklabColor[],
  target: number,
  perceptual: number,
): OklabColor[] {
  const next = centroids.map((c) => ({ ...c }))
  let guardCount = 0
  while (next.length < target && guardCount < target * 2) {
    guardCount += 1
    const counts = new Array<number>(next.length).fill(0)
    const assignment = new Array<number>(points.length).fill(0)
    for (let i = 0; i < points.length; i += 1) {
      const idx = nearestIndex(points[i], next, perceptual)
      assignment[i] = idx
      counts[idx] += weights[i]
    }
    let splitIndex = 0
    for (let i = 1; i < counts.length; i += 1) {
      if (counts[i] > counts[splitIndex]) splitIndex = i
    }
    let best = splitIndex
    let bestDist = -1
    for (let i = 0; i < points.length; i += 1) {
      if (assignment[i] !== splitIndex) continue
      const d = clusteringDistance(points[i], next[splitIndex], perceptual)
      if (d > bestDist) {
        bestDist = d
        best = i
      }
    }
    next.push(points[best])
  }
  return next
}

function nearestIndex(point: OklabColor, palette: OklabColor[], perceptual: number): number {
  let best = 0
  let bestDist = Number.POSITIVE_INFINITY
  for (let i = 0; i < palette.length; i += 1) {
    const d = clusteringDistance(point, palette[i], perceptual)
    if (d < bestDist) {
      bestDist = d
      best = i
    }
  }
  return best
}
