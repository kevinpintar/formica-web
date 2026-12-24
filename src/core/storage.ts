import { biasSliderFromBias, resolvePuzzleBias } from './bias'
import { imageToCanvas, sampleImage } from './samples'
import { quantize } from './quantizer'
import { decodeStats } from './scoring'
import {
  DEFAULT_BIAS,
  DEFAULT_GRID_SIZE,
  DEFAULT_HUE_COUNT,
  DEFAULT_SETTINGS,
  FORMICA_VERSION,
  emptyStats,
  newId,
  type AppSettings,
  type SavedPuzzle,
} from './types'
import { SAMPLE_PICTURES } from './samples'

const LIBRARY_KEY = 'formica.library.v1'
const SETTINGS_KEY = 'formica.settings.v1'

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function loadLibrary(): SavedPuzzle[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedPuzzle[]
    return parsed.map((puzzle) => ({
      ...puzzle,
      bias: resolvePuzzleBias(puzzle),
      biasSlider: puzzle.biasSlider ?? biasSliderFromBias(resolvePuzzleBias(puzzle)),
      backgroundPattern: puzzle.backgroundPattern ?? 'none',
      stats: decodeStats(puzzle.stats),
      userRating: puzzle.userRating ?? null,
      imported: Boolean(puzzle.imported),
    }))
  } catch {
    return []
  }
}

export function saveLibrary(puzzles: SavedPuzzle[]): void {
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(puzzles))
}

export function ensureSampleLibrary(): SavedPuzzle[] {
  const existing = loadLibrary()
  if (existing.length === 0) {
    const samples = SAMPLE_PICTURES.map((sample) => createSamplePuzzle(sample.id, sample.title))
    saveLibrary(samples)
    return samples
  }
  const emblem = SAMPLE_PICTURES.find((sample) => sample.id === 'night-emblem')
  if (emblem && !existing.some((puzzle) => puzzle.sampleId === emblem.id)) {
    const next = [createSamplePuzzle(emblem.id, emblem.title), ...existing]
    saveLibrary(next)
    return next
  }
  return existing
}

export function createSamplePuzzle(sampleId: string, title: string): SavedPuzzle {
  const image = sampleImage(sampleId)
  const canvas = imageToCanvas(image)
  const photoDataUrl =
    sampleId === 'night-emblem' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86)
  const bias = { ...DEFAULT_BIAS }
  const biasSlider = biasSliderFromBias(bias)
  const quantized = quantize(image, DEFAULT_GRID_SIZE, DEFAULT_HUE_COUNT, bias)
  const now = new Date().toISOString()
  return {
    id: newId(),
    schemaVersion: FORMICA_VERSION.schema,
    title,
    createdAt: now,
    modifiedAt: now,
    sampleId,
    photoDataUrl,
    crop: { x: 0.5, y: 0.5, size: 1 },
    gridSize: DEFAULT_GRID_SIZE,
    hueCount: DEFAULT_HUE_COUNT,
    bias,
    biasSlider,
    backgroundPattern: 'none',
    palette: quantized.palette,
    grid: quantized.grid,
    colorCounts: quantized.colorCounts,
    stats: emptyStats(),
    userRating: null,
    imported: false,
  }
}

export function upsertPuzzle(puzzles: SavedPuzzle[], puzzle: SavedPuzzle): SavedPuzzle[] {
  const index = puzzles.findIndex((item) => item.id === puzzle.id)
  const next = [...puzzles]
  if (index >= 0) next[index] = puzzle
  else next.unshift(puzzle)
  saveLibrary(next)
  return next
}
