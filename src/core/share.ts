import { bytesToDataUrl, dataUrlToBytes, photoHasPrivateMetadata, rgbFromDataUrl, stripToJpegDataUrl } from './photo'
import { quantize } from './quantizer'
import {
  FORMICA_VERSION,
  clampGridSize,
  clampHueCount,
  type BiasSettings,
  type PaletteColor,
  type QuantizedGrid,
  type SavedPuzzle,
} from './types'
import { DEFAULT_BIAS, emptyStats, newId } from './types'

export const SHARE_MAX_BYTES = 8 * 1024 * 1024

export interface FormicaShareBundle {
  schemaVersion: number
  puzzleID: string
  title: string
  photoData: string
  photoMime: string
  config: {
    hueCount: number
    bias: BiasSettings
    gridSize: number
    palette: PaletteColor[]
    pipelineVersion: number
  }
  quantizedBoard?: {
    size: number
    cells: number[]
    colorCounts: number[]
  }
  authorNote?: string
  sharedAt: string
  senderRating?: number | null
}

export async function exportShareBundle(puzzle: SavedPuzzle): Promise<Blob> {
  const photoDataUrl = await stripToJpegDataUrl(puzzle.photoDataUrl)
  const photoBytes = dataUrlToBytes(photoDataUrl)
  const bundle: FormicaShareBundle = {
    schemaVersion: FORMICA_VERSION.shareBundle,
    puzzleID: puzzle.id,
    title: puzzle.title,
    photoData: btoa(Array.from(photoBytes, (b: number) => String.fromCharCode(b)).join('')),
    photoMime: 'image/jpeg',
    config: {
      hueCount: puzzle.hueCount,
      bias: puzzle.bias,
      gridSize: puzzle.gridSize,
      palette: puzzle.palette,
      pipelineVersion: FORMICA_VERSION.pipeline,
    },
    quantizedBoard: {
      size: puzzle.grid.size,
      cells: puzzle.grid.cells,
      colorCounts: puzzle.colorCounts,
    },
    sharedAt: new Date().toISOString(),
    senderRating: puzzle.userRating,
  }
  const json = JSON.stringify(bundle)
  if (json.length > SHARE_MAX_BYTES) {
    throw new Error('This Formica package is too large to share.')
  }
  return new Blob([json], { type: 'application/json' })
}

export async function importShareBundle(file: File): Promise<SavedPuzzle> {
  if (file.size > SHARE_MAX_BYTES) {
    throw new Error('This Formica package is too large to import.')
  }
  const text = await file.text()
  let parsed: FormicaShareBundle
  try {
    parsed = JSON.parse(text) as FormicaShareBundle
  } catch {
    throw new Error('This Formica package could not be read.')
  }
  if (parsed.schemaVersion !== FORMICA_VERSION.shareBundle) {
    throw new Error(`Unsupported Formica format version (${parsed.schemaVersion}).`)
  }
  if (!parsed.title?.trim()) throw new Error('This Formica package is missing a puzzle title.')
  const hueCount = clampHueCount(parsed.config?.hueCount ?? 0)
  if (hueCount !== parsed.config.hueCount) {
    throw new Error('Hue count must be between 8 and 32.')
  }
  const gridSize = clampGridSize(parsed.config.gridSize)
  if (gridSize !== parsed.config.gridSize) {
    throw new Error('Unsupported grid size.')
  }
  if (!parsed.photoData) throw new Error('This Formica package is missing its cropped photo.')

  const photoBytes = Uint8Array.from(atob(parsed.photoData), (c) => c.charCodeAt(0))
  if (photoHasPrivateMetadata(photoBytes)) {
    throw new Error('The bundled photo still contains camera or location metadata.')
  }
  const mime = parsed.photoMime === 'image/png' ? 'image/png' : 'image/jpeg'
  const photoDataUrl = bytesToDataUrl(photoBytes, mime)
  const stripped = await stripToJpegDataUrl(photoDataUrl)

  let palette = parsed.config.palette
  let grid: QuantizedGrid
  let colorCounts: number[]
  if (parsed.quantizedBoard && parsed.quantizedBoard.cells.length === parsed.quantizedBoard.size ** 2) {
    grid = { size: parsed.quantizedBoard.size, cells: parsed.quantizedBoard.cells }
    colorCounts = parsed.quantizedBoard.colorCounts
    if (!palette?.length) {
      const image = await rgbFromDataUrl(stripped)
      const rebuilt = quantize(image, gridSize, hueCount, parsed.config.bias ?? DEFAULT_BIAS)
      palette = rebuilt.palette
    }
  } else {
    const image = await rgbFromDataUrl(stripped)
    const rebuilt = quantize(image, gridSize, hueCount, parsed.config.bias ?? DEFAULT_BIAS)
    palette = rebuilt.palette
    grid = rebuilt.grid
    colorCounts = rebuilt.colorCounts
  }

  const now = new Date().toISOString()
  return {
    id: newId(),
    schemaVersion: FORMICA_VERSION.schema,
    title: parsed.title.trim(),
    createdAt: now,
    modifiedAt: now,
    sampleId: null,
    photoDataUrl: stripped,
    crop: { x: 0.5, y: 0.5, size: 1 },
    gridSize,
    hueCount,
    bias: parsed.config.bias ?? DEFAULT_BIAS,
    biasSlider: 0.5,
    backgroundPattern: 'none',
    palette,
    grid,
    colorCounts,
    stats: emptyStats(),
    userRating: parsed.senderRating ?? null,
    imported: true,
  }
}
