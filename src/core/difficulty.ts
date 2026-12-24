import { deltaE } from './oklab'
import type { DifficultyRating, PaletteColor } from './types'
import type { VerificationResult } from './solver'

const W_MAX = 100_000

export function rateDifficulty(
  palette: PaletteColor[],
  verification: VerificationResult,
  stackCount: number,
): DifficultyRating {
  const k = palette.length
  if (verification.method === 'exact') {
    const score = exactScore(k, verification.winningOrdersFound, Math.max(verification.legalOrdersExplored, verification.winningOrdersFound))
    return { score, band: bandName(score), method: 'exact' }
  }
  const estimate = sampledScore(
    palette,
    verification.slotPressure,
    verification.branchingSafety,
    Math.min(1, stackCount / 48),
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

export function estimatePreviewDifficulty(palette: PaletteColor[], gridSize: number, hueCount: number): DifficultyRating {
  const hueTerm = (Math.min(32, Math.max(8, hueCount)) - 8) / 24
  const gridTerm = (gridSize - 32) / 96
  const similarity = colorSimilarityTerm(palette)
  const score = Math.min(10, Math.max(0, 10 * (0.45 * hueTerm + 0.25 * gridTerm + 0.3 * similarity)))
  return { score, band: bandName(score), method: 'preview' }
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
): number {
  const k = Math.min(32, Math.max(8, palette.length))
  const hueTerm = (k - 8) / 24
  const similarityTerm = colorSimilarityTerm(palette)
  const score =
    10 *
    (0.3 * hueTerm +
      0.2 * similarityTerm +
      0.25 * Math.min(1, Math.max(0, slotPressure)) +
      0.15 * (1 - Math.min(1, Math.max(0, branchingSafety))) +
      0.1 * Math.min(1, Math.max(0, dependencyDepth)))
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

function displayBand(score: number, lower: number, upper: number): string {
  const low = bandName(lower)
  const high = bandName(upper)
  if (low === high) return bandName(score)
  return `${low}–${high}`
}
