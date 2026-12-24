import { describe, expect, it } from 'vitest'
import {
  BIAS_PRESETS,
  biasSliderFromBias,
  formatBiasPercent,
  matchBiasPreset,
  resolvePuzzleBias,
} from './bias'
import { DEFAULT_BIAS, biasFromSlider } from './types'

describe('bias presets', () => {
  it('exposes the four playtest looks with the requested settings', () => {
    expect(BIAS_PRESETS.map((preset) => preset.id)).toEqual(['smooth', 'balanced', 'crisp', 'vivid'])
    expect(BIAS_PRESETS[0].bias).toEqual({
      perceptualClustering: 0.3,
      saturation: 0.04,
      contrast: 0.02,
      featurePreservation: 0.12,
    })
    expect(BIAS_PRESETS[1].bias).toEqual(DEFAULT_BIAS)
    expect(BIAS_PRESETS[2].bias.featurePreservation).toBe(0.85)
    expect(BIAS_PRESETS[3].bias.saturation).toBe(0.28)
  })

  it('matches saved preset biases and treats nearby custom mixes as custom', () => {
    expect(matchBiasPreset(BIAS_PRESETS[2].bias)).toBe('crisp')
    expect(matchBiasPreset({ ...DEFAULT_BIAS, saturation: 0.33 })).toBe('custom')
  })

  it('defaults missing biasSlider values from saved bias or the old slider mapping', () => {
    expect(resolvePuzzleBias({})).toEqual(DEFAULT_BIAS)
    expect(resolvePuzzleBias({ biasSlider: 0.5 })).toEqual(biasFromSlider(0.5))
    expect(resolvePuzzleBias({ bias: BIAS_PRESETS[0].bias })).toEqual(BIAS_PRESETS[0].bias)
  })

  it('formats fine-tune values as readable percents', () => {
    expect(formatBiasPercent(0.45)).toBe('45%')
    expect(formatBiasPercent(0.12, true)).toBe('+12%')
    expect(formatBiasPercent(0.08, true)).toBe('+8%')
    expect(biasSliderFromBias(DEFAULT_BIAS)).toBeGreaterThan(0.4)
    expect(biasSliderFromBias(DEFAULT_BIAS)).toBeLessThan(0.6)
  })
})
