import { deltaE } from './oklab'
import { onionPeelDepths } from './reachability'
import type { DifficultyRating, PaletteColor, QuantizedGrid } from './types'
import type { VerificationResult } from './solver'

const W_MAX = 100_000

export interface ColorAccessibility {
  onionPeelDepth: number
  edgeHueRatio: number
  fragmentation: number
  accessibility: number
  buriedLayers: number
  accessibleHuesAtStart: number
  totalHues: number
}

export function rateDifficulty(
  palette: PaletteColor[],
  verification: VerificationResult,
  stackCount: number,
  grid?: QuantizedGrid,
): DifficultyRating {
  const k = palette.length
  const access = grid ? analyzeColorAccessibility(grid, k) : null
  if (verification.method === 'exact') {
    const base = exactScore(
      k,
      verification.winningOrdersFound,
      Math.max(verification.legalOrdersExplored, verification.winningOrdersFound),
    )
    const score = access ? blendAccessibility(base, access.accessibility) : base
    return { score, band: bandName(score), method: 'exact' }
  }
  const estimate = sampledScore(
    palette,
    verification.slotPressure,
    verification.branchingSafety,
    Math.min(1, stackCount / 48),
    access?.accessibility,
  )
  const uncertainty = verification.method === 'bounded' ? 0.7 : 1.1
  const lower = Math.max(0, estimate - uncertainty)
  const upper = Math.min(10, estimate + uncertainty)
  return {
    score: estimate,
    band: displayBand(estimate, lower, upper),
    rangeLower: lower,
    rangeUpper: upper,
    method: verification.method,
  }
}

export function estimatePreviewDifficulty(
  palette: PaletteColor[],
  gridSize: number,
  hueCount: number,
  grid?: QuantizedGrid,
): DifficultyRating {
  const hueTerm = (Math.min(32, Math.max(8, hueCount)) - 8) / 24
  const gridTerm = (gridSize - 32) / 96
  const similarity = colorSimilarityTerm(palette)
  const access = grid ? analyzeColorAccessibility(grid, Math.max(palette.length, hueCount, 1)) : null
  const accessibility = access?.accessibility ?? 0.35
  const score = Math.min(
    10,
    Math.max(0, 10 * (0.26 * hueTerm + 0.12 * gridTerm + 0.22 * similarity + 0.4 * accessibility)),
  )
  return { score, band: bandName(score), method: 'preview' }
}

export function analyzeColorAccessibility(grid: QuantizedGrid, hueCount: number): ColorAccessibility {
  const size = grid.size
  const hues = Math.max(1, hueCount)
  const depths = onionPeelDepths(size, grid.cells)
  const maxPossible = Math.max(1, Math.floor((size - 1) / 2))
  const present = new Set<number>()
  const minDepth = new Array<number>(hues).fill(Number.POSITIVE_INFINITY)
  const maxDepth = new Array<number>(hues).fill(0)
  const huePixels = new Array<number>(hues).fill(0)
  let depthSum = 0
  let remaining = 0
  const startHues = new Set<number>()

  for (let i = 0; i < grid.cells.length; i += 1) {
    const color = grid.cells[i]
    if (color < 0) continue
    present.add(color)
    remaining += 1
    const depth = Math.max(0, depths[i])
    depthSum += depth
    if (color < hues) {
      huePixels[color] += 1
      minDepth[color] = Math.min(minDepth[color], depth)
      maxDepth[color] = Math.max(maxDepth[color], depth)
    }
    if (depth === 0) startHues.add(color)
  }

  const totalHues = Math.max(present.size, 1)
  const accessibleHuesAtStart = startHues.size
  const edgeHueRatio = 1 - accessibleHuesAtStart / totalHues
  const meanPixelDepth = remaining === 0 ? 0 : depthSum / remaining / maxPossible

  let burialSum = 0
  let buriedLayers = 0
  let countedHues = 0
  for (let color = 0; color < hues; color += 1) {
    if (huePixels[color] === 0 || !Number.isFinite(minDepth[color])) continue
    countedHues += 1
    burialSum += minDepth[color]
    buriedLayers = Math.max(buriedLayers, minDepth[color])
  }
  const hueBurial = countedHues === 0 ? 0 : burialSum / countedHues / maxPossible
  const onionPeelDepth = clamp01(0.4 * meanPixelDepth + 0.6 * hueBurial)

  const components = hueComponentCounts(grid, hues)
  let fragmentSum = 0
  for (let color = 0; color < hues; color += 1) {
    if (huePixels[color] === 0) continue
    const extraClusters = Math.max(0, components[color] - 1)
    const clusterTerm = Math.min(1, extraClusters / 6)
    const layerTerm = maxPossible === 0 ? 0 : (maxDepth[color] - minDepth[color]) / maxPossible
    const buriedTerm = minDepth[color] / maxPossible
    fragmentSum += 0.45 * buriedTerm + 0.3 * clusterTerm + 0.25 * Math.min(1, layerTerm)
  }
  const fragmentation = countedHues === 0 ? 0 : clamp01(fragmentSum / countedHues)
  const accessibility = clamp01(0.38 * onionPeelDepth + 0.37 * edgeHueRatio + 0.25 * fragmentation)

  return {
    onionPeelDepth,
    edgeHueRatio: clamp01(edgeHueRatio),
    fragmentation,
    accessibility,
    buriedLayers,
    accessibleHuesAtStart,
    totalHues,
  }
}

export function displayScore(score: number): number {
  return Math.round(Math.min(10, Math.max(0, score)) * 10)
}

export function exactScore(hueCount: number, winningOrders: number, legalOrders: number): number {
  const k = Math.min(32, Math.max(8, hueCount))
  const hueTerm = (k - 8) / 24
  const w = Math.max(0, winningOrders)
  const rarityTerm = 1 - Math.log(1 + w) / Math.log(1 + W_MAX)
  const l = Math.max(legalOrders, winningOrders, 1)
  const ratio = Math.min(1, w / l)
  const ratioTerm = 1 - ratio
  return Math.min(10, Math.max(0, 10 * (0.35 * hueTerm + 0.35 * rarityTerm + 0.3 * ratioTerm)))
}

export function sampledScore(
  palette: PaletteColor[],
  slotPressure: number,
  branchingSafety: number,
  dependencyDepth: number,
  accessibility = 0.35,
): number {
  const k = Math.min(32, Math.max(8, palette.length))
  const hueTerm = (k - 8) / 24
  const similarityTerm = colorSimilarityTerm(palette)
  const score =
    10 *
    (0.24 * hueTerm +
      0.16 * similarityTerm +
      0.22 * Math.min(1, Math.max(0, slotPressure)) +
      0.12 * (1 - Math.min(1, Math.max(0, branchingSafety))) +
      0.08 * Math.min(1, Math.max(0, dependencyDepth)) +
      0.18 * Math.min(1, Math.max(0, accessibility)))
  return Math.min(10, Math.max(0, score))
}

export function colorSimilarityTerm(palette: PaletteColor[]): number {
  if (palette.length < 2) return 0
  const nearest: number[] = []
  for (let i = 0; i < palette.length; i += 1) {
    let best = Number.POSITIVE_INFINITY
    for (let j = 0; j < palette.length; j += 1) {
      if (i === j) continue
      best = Math.min(best, deltaE(palette[i].oklab, palette[j].oklab))
    }
    nearest.push(best)
  }
  const mean = nearest.reduce((sum, value) => sum + value, 0) / nearest.length
  return 1 - Math.min(1, Math.max(0, (mean - 0.03) / 0.22))
}

export function bandName(score: number): string {
  if (score < 2.5) return 'Easy'
  if (score < 5) return 'Medium'
  if (score < 7.5) return 'Hard'
  return 'Expert'
}

function blendAccessibility(base: number, accessibility: number): number {
  return Math.min(10, Math.max(0, 0.72 * base + 2.8 * accessibility))
}

function hueComponentCounts(grid: QuantizedGrid, hues: number): number[] {
  const size = grid.size
  const seen = new Uint8Array(grid.cells.length)
  const counts = new Array<number>(hues).fill(0)
  const queue: number[] = []
  for (let start = 0; start < grid.cells.length; start += 1) {
    const color = grid.cells[start]
    if (color < 0 || color >= hues || seen[start] === 1) continue
    counts[color] += 1
    seen[start] = 1
    queue.length = 0
    queue.push(start)
    let head = 0
    while (head < queue.length) {
      const i = queue[head]
      head += 1
      const row = Math.floor(i / size)
      const col = i % size
      visitSame(grid, seen, queue, row - 1, col, color)
      visitSame(grid, seen, queue, row + 1, col, color)
      visitSame(grid, seen, queue, row, col - 1, color)
      visitSame(grid, seen, queue, row, col + 1, color)
    }
  }
  return counts
}

function visitSame(
  grid: QuantizedGrid,
  seen: Uint8Array,
  queue: number[],
  row: number,
  col: number,
  color: number,
): void {
  if (row < 0 || col < 0 || row >= grid.size || col >= grid.size) return
  const i = row * grid.size + col
  if (seen[i] === 1 || grid.cells[i] !== color) return
  seen[i] = 1
  queue.push(i)
}

function displayBand(score: number, lower: number, upper: number): string {
  const low = bandName(lower)
  const high = bandName(upper)
  if (low === high) return bandName(score)
  return `${low}–${high}`
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
