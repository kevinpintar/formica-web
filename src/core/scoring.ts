import type { PlayStats, RunScoreOutcome, ScoreToBeat } from './types'
import { emptyStats } from './types'

export function hasBeenCleared(stats: PlayStats): boolean {
  return stats.wins > 0 || stats.bestTimeSeconds !== null || stats.bestTime !== null
}

export function scoreToBeat(stats: PlayStats, totalPixels: number): ScoreToBeat {
  if (hasBeenCleared(stats)) {
    const seconds = stats.bestTimeSeconds ?? stats.bestTime
    if (seconds !== null) return { kind: 'completionTime', seconds }
  }
  if (stats.bestPixelsEaten === 0) return { kind: 'unplayed' }
  return { kind: 'pixelsEaten', pixels: stats.bestPixelsEaten, total: Math.max(0, totalPixels) }
}

export function hudScoreLabel(score: ScoreToBeat): string {
  switch (score.kind) {
    case 'completionTime':
      return `Beat ${formatCompact(score.seconds)}`
    case 'pixelsEaten':
      return `Best ${formatPixels(score.pixels)}`
    default:
      return 'No score yet'
  }
}

export function libraryScoreLabel(score: ScoreToBeat): string {
  switch (score.kind) {
    case 'completionTime':
      return `Best ${formatCompact(score.seconds)}`
    case 'pixelsEaten':
      return `Best ${formatPixels(score.pixels)}`
    default:
      return 'Unplayed'
  }
}

export function formatMmss(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

export function formatCompact(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  return `${minutes}:${String(remainder).padStart(2, '0')}`
}

export function formatPixels(count: number): string {
  return `${Math.max(0, count).toLocaleString('en-US')} px`
}

export function clampRating(value: number | null | undefined): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null
  return Math.min(5, Math.max(1, Math.round(value)))
}

export function recordPlay(stats: PlayStats, seed: string): PlayStats {
  return { ...stats, plays: stats.plays + 1, lastLayoutSeed: seed }
}

export function recordFailure(
  stats: PlayStats,
  pixelsEaten: number,
  totalPixels: number,
  elapsed: number,
): { stats: PlayStats; outcome: RunScoreOutcome } {
  const cleared = hasBeenCleared(stats)
  const isNewRecord = !cleared && pixelsEaten > stats.bestPixelsEaten
  const next: PlayStats = {
    ...stats,
    losses: stats.losses + 1,
    currentWinStreak: 0,
    bestPixelsEaten: Math.max(stats.bestPixelsEaten, pixelsEaten),
  }
  return {
    stats: next,
    outcome: {
      didWin: false,
      pixelsEaten,
      totalPixels,
      elapsedSeconds: elapsed,
      isNewRecord,
      isFirstClear: false,
      scoreToBeat: scoreToBeat(next, totalPixels),
      bestPixelsEaten: next.bestPixelsEaten,
      bestTimeSeconds: next.bestTimeSeconds,
    },
  }
}

export function recordWin(
  stats: PlayStats,
  time: number,
  moves: number,
  pixelsEaten: number,
  totalPixels: number,
): { stats: PlayStats; outcome: RunScoreOutcome } {
  const isFirstClear = !hasBeenCleared(stats)
  const previousBest = stats.bestTimeSeconds ?? stats.bestTime
  const isNewRecord = isFirstClear || previousBest === null || time < previousBest
  const bestTime = isNewRecord ? time : previousBest
  const next: PlayStats = {
    ...stats,
    wins: stats.wins + 1,
    bestTime,
    bestTimeSeconds: bestTime,
    bestMoves: stats.bestMoves === null ? moves : Math.min(stats.bestMoves, moves),
    currentWinStreak: stats.currentWinStreak + 1,
    bestWinStreak: Math.max(stats.bestWinStreak, stats.currentWinStreak + 1),
  }
  return {
    stats: next,
    outcome: {
      didWin: true,
      pixelsEaten,
      totalPixels,
      elapsedSeconds: time,
      isNewRecord,
      isFirstClear,
      scoreToBeat: scoreToBeat(next, totalPixels),
      bestPixelsEaten: next.bestPixelsEaten,
      bestTimeSeconds: next.bestTimeSeconds,
    },
  }
}

export function decodeStats(raw: Partial<PlayStats> | undefined): PlayStats {
  const base = emptyStats()
  if (!raw) return base
  const bestTime = raw.bestTime ?? raw.bestTimeSeconds ?? null
  return {
    ...base,
    ...raw,
    bestTime,
    bestTimeSeconds: raw.bestTimeSeconds ?? raw.bestTime ?? null,
    bestPixelsEaten: raw.bestPixelsEaten ?? 0,
  }
}
