export const FORMICA_VERSION = {
  schema: 1,
  pipeline: 1,
  generator: 3,
  rules: 2,
  shareBundle: 1,
} as const

export const GRID_SIZES = [32, 48, 64, 96, 128] as const
export type GridSize = (typeof GRID_SIZES)[number]
export const DEFAULT_GRID_SIZE: GridSize = 64
export const MIN_HUE_COUNT = 8
export const MAX_HUE_COUNT = 32
export const DEFAULT_HUE_COUNT = 14
export const CHANNEL_COUNT = 4
export const BASE_SLOT_COUNT = 5
export const EXTRA_SLOT_COUNT = 6
export const CLEARED = -1

export interface RGBColor {
  r: number
  g: number
  b: number
}

export interface OklabColor {
  L: number
  a: number
  b: number
}

export interface PaletteColor {
  srgb: RGBColor
  oklab: OklabColor
}

export interface RGBImage {
  width: number
  height: number
  pixels: RGBColor[]
}

export interface BiasSettings {
  perceptualClustering: number
  saturation: number
  contrast: number
  featurePreservation: number
}

export const DEFAULT_BIAS: BiasSettings = {
  perceptualClustering: 0.55,
  saturation: 0.12,
  contrast: 0.08,
  featurePreservation: 0.45,
}

export interface QuantizedGrid {
  size: number
  cells: number[]
}

export interface QuantizationResult {
  palette: PaletteColor[]
  grid: QuantizedGrid
  colorCounts: number[]
  effectiveHueCount: number
}

export interface AntStack {
  id: number
  colorIndex: number
  count: number
}

export interface StagedStack {
  stack: AntStack
  remaining: number
}

export interface BoosterState {
  extraSlotUsed: boolean
  shuffleCount: number
  magnetUsed: boolean
}

export interface GridCoord {
  row: number
  col: number
}

export interface AntTrip {
  id: number
  slot: number
  stackID: number
  colorIndex: number
  target: GridCoord
}

export type MagnetTarget = { kind: 'stuckSlot'; index: number } | { kind: 'color'; color: number }

export type PlayerAction =
  | { type: 'selectChannel'; channel: number }
  | { type: 'extraSlot' }
  | { type: 'shuffleChannels' }
  | { type: 'magnetClear'; target: MagnetTarget }

export type GameEvent =
  | { type: 'stackMovedToSlot'; stack: AntStack; channel: number; slot: number }
  | { type: 'extraSlotAdded' }
  | { type: 'channelsShuffled' }
  | { type: 'magnetApplied'; target: MagnetTarget }
  | { type: 'antsDispatched'; trips: AntTrip[] }
  | { type: 'pixelsCollected'; coords: GridCoord[] }
  | { type: 'stackCleared'; slot: number; stackID: number }
  | { type: 'won' }
  | { type: 'lost' }

export type GameOutcome = 'playing' | 'won' | 'lost'

export interface DifficultyRating {
  score: number
  band: string
  method: string
  rangeLower?: number
  rangeUpper?: number
}

export interface PuzzleLayout {
  id: string
  configID: string
  seed: string
  generatorVersion: number
  rulesVersion: number
  channels: AntStack[][]
  difficulty: DifficultyRating
  winningOrdersFound: number
}

export interface PlayStats {
  plays: number
  wins: number
  losses: number
  bestTime: number | null
  bestTimeSeconds: number | null
  bestMoves: number | null
  lastLayoutSeed: string | null
  currentWinStreak: number
  bestWinStreak: number
  bestPixelsEaten: number
}

export type ScoreToBeat =
  | { kind: 'completionTime'; seconds: number }
  | { kind: 'pixelsEaten'; pixels: number; total: number }
  | { kind: 'unplayed' }

export interface RunScoreOutcome {
  didWin: boolean
  pixelsEaten: number
  totalPixels: number
  elapsedSeconds: number
  isNewRecord: boolean
  isFirstClear: boolean
  scoreToBeat: ScoreToBeat
  bestPixelsEaten: number
  bestTimeSeconds: number | null
}

export interface SavedPuzzle {
  id: string
  schemaVersion: number
  title: string
  createdAt: string
  modifiedAt: string
  sampleId: string | null
  photoDataUrl: string
  crop: { x: number; y: number; size: number }
  gridSize: number
  hueCount: number
  bias: BiasSettings
  biasSlider?: number
  backgroundPattern?: 'none' | 'stripes' | 'checker' | 'bands' | 'mosaic'
  palette: PaletteColor[]
  grid: QuantizedGrid
  colorCounts: number[]
  stats: PlayStats
  userRating: number | null
  imported: boolean
}

export interface AppSettings {
  soundEnabled: boolean
  hapticsEnabled: boolean
  colorBlindSymbols: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  hapticsEnabled: true,
  colorBlindSymbols: false,
}

export function emptyStats(): PlayStats {
  return {
    plays: 0,
    wins: 0,
    losses: 0,
    bestTime: null,
    bestTimeSeconds: null,
    bestMoves: null,
    lastLayoutSeed: null,
    currentWinStreak: 0,
    bestWinStreak: 0,
    bestPixelsEaten: 0,
  }
}

export function clampHueCount(k: number): number {
  return Math.min(MAX_HUE_COUNT, Math.max(MIN_HUE_COUNT, Math.round(k)))
}

export function clampGridSize(n: number): GridSize {
  let best: GridSize = DEFAULT_GRID_SIZE
  let bestDist = Infinity
  for (const size of GRID_SIZES) {
    const dist = Math.abs(size - n)
    if (dist < bestDist || (dist === bestDist && size < best)) {
      best = size
      bestDist = dist
    }
  }
  return best
}

export function clampBias(bias: BiasSettings): BiasSettings {
  return {
    perceptualClustering: clamp01(bias.perceptualClustering),
    saturation: clamp(bias.saturation, -1, 1),
    contrast: clamp(bias.contrast, -1, 1),
    featurePreservation: clamp01(bias.featurePreservation),
  }
}

export function biasFromSlider(slider: number): BiasSettings {
  const t = clamp01(slider)
  return clampBias({
    perceptualClustering: 0.28 + t * 0.5,
    saturation: 0.04 + t * 0.16,
    contrast: 0.02 + t * 0.12,
    featurePreservation: 0.12 + t * 0.7,
  })
}

export function biasSliderLabel(slider: number): string {
  if (slider < 0.34) return 'Coverage'
  if (slider > 0.66) return 'Accents'
  return 'Balanced'
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function rgb8(color: RGBColor): { r: number; g: number; b: number } {
  return {
    r: Math.round(clamp01(color.r) * 255),
    g: Math.round(clamp01(color.g) * 255),
    b: Math.round(clamp01(color.b) * 255),
  }
}

export function cssRgb(color: RGBColor): string {
  const { r, g, b } = rgb8(color)
  return `rgb(${r} ${g} ${b})`
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
