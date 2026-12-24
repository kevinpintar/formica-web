import {
  DEFAULT_BIAS,
  biasFromSlider,
  clamp,
  clamp01,
  clampBias,
  type BiasSettings,
} from './types'

export type BiasPresetId = 'smooth' | 'balanced' | 'crisp' | 'vivid'
export type BiasChoiceId = BiasPresetId | 'custom'

export interface BiasPreset {
  id: BiasPresetId
  label: string
  caption: string
  bias: BiasSettings
}

export const BIAS_PRESETS: BiasPreset[] = [
  {
    id: 'smooth',
    label: 'Smooth',
    caption: 'Favors broad, clean color regions.',
    bias: {
      perceptualClustering: 0.3,
      saturation: 0.04,
      contrast: 0.02,
      featurePreservation: 0.12,
    },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    caption: 'A readable mix of coverage and small details.',
    bias: {
      perceptualClustering: 0.55,
      saturation: 0.12,
      contrast: 0.08,
      featurePreservation: 0.45,
    },
  },
  {
    id: 'crisp',
    label: 'Crisp Details',
    caption: 'Protects small highlights, eyes, and edges.',
    bias: {
      perceptualClustering: 0.68,
      saturation: 0.1,
      contrast: 0.1,
      featurePreservation: 0.85,
    },
  },
  {
    id: 'vivid',
    label: 'Vivid',
    caption: 'Boosts color punch and light/dark separation.',
    bias: {
      perceptualClustering: 0.72,
      saturation: 0.28,
      contrast: 0.18,
      featurePreservation: 0.55,
    },
  },
]

export const CUSTOM_BIAS_CAPTION = 'Fine-tuned mix of detail, color punch, and contrast.'

const PRESET_MATCH_EPSILON = 0.021

export function biasPresetById(id: BiasPresetId): BiasPreset {
  return BIAS_PRESETS.find((preset) => preset.id === id) ?? BIAS_PRESETS[1]
}

export function matchBiasPreset(bias: BiasSettings): BiasChoiceId {
  const clamped = clampBias(bias)
  for (const preset of BIAS_PRESETS) {
    if (biasAlmostEqual(clamped, preset.bias)) return preset.id
  }
  return 'custom'
}

export function captionForBias(bias: BiasSettings): string {
  const match = matchBiasPreset(bias)
  if (match === 'custom') return CUSTOM_BIAS_CAPTION
  return biasPresetById(match).caption
}

export function resolvePuzzleBias(puzzle: { bias?: BiasSettings | null; biasSlider?: number | null }): BiasSettings {
  if (puzzle.bias) return clampBias(puzzle.bias)
  if (typeof puzzle.biasSlider === 'number' && Number.isFinite(puzzle.biasSlider)) {
    return biasFromSlider(puzzle.biasSlider)
  }
  return { ...DEFAULT_BIAS }
}

export function biasSliderFromBias(bias: BiasSettings): number {
  return clamp01((clampBias(bias).featurePreservation - 0.12) / 0.7)
}

export function formatBiasPercent(value: number, signed = false): string {
  const pct = Math.round(value * 100)
  if (!signed) return `${pct}%`
  if (pct > 0) return `+${pct}%`
  return `${pct}%`
}

export function clampFineTune(bias: BiasSettings): BiasSettings {
  return clampBias({
    perceptualClustering: bias.perceptualClustering,
    saturation: clamp(bias.saturation, -0.2, 0.5),
    contrast: clamp(bias.contrast, -0.2, 0.4),
    featurePreservation: clamp01(bias.featurePreservation),
  })
}

function biasAlmostEqual(a: BiasSettings, b: BiasSettings): boolean {
  return (
    Math.abs(a.perceptualClustering - b.perceptualClustering) <= PRESET_MATCH_EPSILON &&
    Math.abs(a.saturation - b.saturation) <= PRESET_MATCH_EPSILON &&
    Math.abs(a.contrast - b.contrast) <= PRESET_MATCH_EPSILON &&
    Math.abs(a.featurePreservation - b.featurePreservation) <= PRESET_MATCH_EPSILON
  )
}
