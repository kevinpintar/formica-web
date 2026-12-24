import { deltaE, oklabChroma } from './oklab'
import { colorCountsFor } from './quantizer'
import type { PaletteColor, QuantizationResult, QuantizedGrid } from './types'

export type BackgroundPattern = 'none' | 'stripes' | 'checker' | 'bands' | 'mosaic'

export const BACKGROUND_PATTERNS: Array<{ id: BackgroundPattern; label: string }> = [
  { id: 'none', label: 'Original' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'checker', label: 'Checker' },
  { id: 'bands', label: 'Bands' },
  { id: 'mosaic', label: 'Mosaic' },
]

export interface SolidBackgroundInfo {
  colorIndex: number
  mask: Uint8Array
  perimeterShare: number
  totalShare: number
  detected: boolean
}

const PERIMETER_SHARE_MIN = 0.7
const TOTAL_SHARE_MIN = 0.3
const NEIGHBORS: Array<[number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
]

export function detectSolidBackground(grid: QuantizedGrid, palette: PaletteColor[]): SolidBackgroundInfo {
  const size = grid.size
  const total = size * size
  const mask = new Uint8Array(total)
  if (size <= 0 || grid.cells.length !== total) {
    return { colorIndex: 0, mask, perimeterShare: 0, totalShare: 0, detected: false }
  }

  const perimeterCounts = new Map<number, number>()
  let perimeterLength = 0
  const visitPerimeter = (row: number, col: number) => {
    const color = grid.cells[row * size + col]
    perimeterCounts.set(color, (perimeterCounts.get(color) ?? 0) + 1)
    perimeterLength += 1
  }
  for (let i = 0; i < size; i += 1) {
    visitPerimeter(0, i)
    if (size > 1) visitPerimeter(size - 1, i)
    if (i > 0 && i < size - 1) {
      visitPerimeter(i, 0)
      if (size > 1) visitPerimeter(i, size - 1)
    }
  }

  let colorIndex = grid.cells[0] ?? 0
  let dominantCount = -1
  for (const [color, count] of perimeterCounts) {
    if (count > dominantCount || (count === dominantCount && color < colorIndex)) {
      colorIndex = color
      dominantCount = count
    }
  }

  const perimeterShare = perimeterLength === 0 ? 0 : Math.max(0, dominantCount) / perimeterLength

  const queue: number[] = []
  const enqueueIfBackground = (row: number, col: number) => {
    if (row < 0 || col < 0 || row >= size || col >= size) return
    const i = row * size + col
    if (mask[i] === 1 || grid.cells[i] !== colorIndex) return
    mask[i] = 1
    queue.push(i)
  }

  for (let i = 0; i < size; i += 1) {
    enqueueIfBackground(0, i)
    enqueueIfBackground(size - 1, i)
    enqueueIfBackground(i, 0)
    enqueueIfBackground(i, size - 1)
  }

  let head = 0
  while (head < queue.length) {
    const i = queue[head]
    head += 1
    const row = Math.floor(i / size)
    const col = i % size
    for (const [dr, dc] of NEIGHBORS) enqueueIfBackground(row + dr, col + dc)
  }

  let masked = 0
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] === 1) masked += 1
  }
  const totalShare = total === 0 ? 0 : masked / total
  const paletteReady = palette.length === 0 || (colorIndex >= 0 && colorIndex < palette.length)
  const detected =
    paletteReady && perimeterShare >= PERIMETER_SHARE_MIN && totalShare >= TOTAL_SHARE_MIN
  return { colorIndex, mask, perimeterShare, totalShare, detected }
}

export function applyBackgroundPattern(
  grid: QuantizedGrid,
  palette: PaletteColor[],
  bgInfo: SolidBackgroundInfo,
  pattern: BackgroundPattern,
): QuantizedGrid {
  if (pattern === 'none' || !bgInfo.detected || palette.length < 2) {
    return grid
  }

  const hues = selectPatternHues(grid, palette, bgInfo)
  if (hues.length < 2) return grid

  const cells = grid.cells.slice()
  const size = grid.size
  for (let i = 0; i < cells.length; i += 1) {
    if (bgInfo.mask[i] !== 1) continue
    const row = Math.floor(i / size)
    const col = i % size
    cells[i] = hues[patternHueSlot(pattern, row, col, size, hues.length)]
  }
  return { size, cells }
}

export function applyBackgroundPatternResult(
  result: QuantizationResult,
  bgInfo: SolidBackgroundInfo,
  pattern: BackgroundPattern,
): QuantizationResult {
  const grid = applyBackgroundPattern(result.grid, result.palette, bgInfo, pattern)
  if (grid === result.grid) return result
  return {
    ...result,
    grid,
    colorCounts: colorCountsFor(grid, result.palette.length),
  }
}

function selectPatternHues(grid: QuantizedGrid, palette: PaletteColor[], bgInfo: SolidBackgroundInfo): number[] {
  const subjectCounts = new Array<number>(palette.length).fill(0)
  const borderCounts = new Array<number>(palette.length).fill(0)
  const size = grid.size

  for (let i = 0; i < grid.cells.length; i += 1) {
    if (bgInfo.mask[i] === 1) continue
    const color = grid.cells[i]
    if (color < 0 || color >= palette.length) continue
    subjectCounts[color] += 1
    const row = Math.floor(i / size)
    const col = i % size
    if (touchesMask(bgInfo.mask, size, row, col)) borderCounts[color] += 1
  }

  const bg = palette[bgInfo.colorIndex]
  const ranked = palette
    .map((color, index) => {
      const contrastBg = bg ? deltaE(color.oklab, bg.oklab) : 0
      const chroma = oklabChroma(color.oklab)
      const subject = subjectCounts[index]
      const border = borderCounts[index]
      const borderBoost = border > 0 ? 0.08 : 0.2
      const score =
        contrastBg * 2.4 +
        chroma * 1.6 +
        Math.min(1, subject / Math.max(1, grid.cells.length * 0.04)) * 0.35 +
        borderBoost
      return { index, score }
    })
    .sort((lhs, rhs) => rhs.score - lhs.score || lhs.index - rhs.index)

  const picked: number[] = []
  const consider = (index: number) => {
    if (picked.includes(index) || index < 0 || index >= palette.length) return
    if (picked.length === 0) {
      picked.push(index)
      return
    }
    const minDist = Math.min(...picked.map((other) => deltaE(palette[index].oklab, palette[other].oklab)))
    if (minDist >= 0.045 || picked.length < 2) picked.push(index)
  }

  // Keep the original background hue in the mix so the pattern still feels native.
  consider(bgInfo.colorIndex)
  for (const candidate of ranked) consider(candidate.index)
  if (picked.length < 2) {
    for (let index = 0; index < palette.length && picked.length < 2; index += 1) consider(index)
  }

  // Prefer 3 hues when the palette can support a playful but readable pattern.
  const target = Math.min(4, Math.max(2, palette.length >= 4 ? 3 : 2), picked.length)
  return picked.slice(0, Math.max(2, target))
}

function touchesMask(mask: Uint8Array, size: number, row: number, col: number): boolean {
  for (const [dr, dc] of NEIGHBORS) {
    const nr = row + dr
    const nc = col + dc
    if (nr < 0 || nc < 0 || nr >= size || nc >= size) continue
    if (mask[nr * size + nc] === 1) return true
  }
  return false
}

function patternHueSlot(
  pattern: BackgroundPattern,
  row: number,
  col: number,
  size: number,
  hueCount: number,
): number {
  const band = Math.max(2, Math.round(size / 10))
  const tile = Math.max(3, Math.round(size / 8))
  switch (pattern) {
    case 'stripes': {
      const diagonal = Math.floor((row + col) / band)
      return diagonal % hueCount
    }
    case 'checker': {
      const tileRow = Math.floor(row / tile)
      const tileCol = Math.floor(col / tile)
      return (tileRow + tileCol) % hueCount
    }
    case 'bands': {
      const horizon = Math.max(2, Math.round(size / 8))
      return Math.floor(row / horizon) % hueCount
    }
    case 'mosaic': {
      const tileRow = Math.floor(row / tile)
      const tileCol = Math.floor(col / tile)
      const hash = Math.abs((tileRow * 73856093) ^ (tileCol * 19349663) ^ (tileRow * tileCol * 83492791))
      return hash % hueCount
    }
    default:
      return 0
  }
}
