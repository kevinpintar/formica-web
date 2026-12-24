import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BACKGROUND_PATTERNS,
  applyBackgroundPatternResult,
  detectSolidBackground,
  type BackgroundPattern,
} from '../core/background'
import {
  BIAS_PRESETS,
  biasPresetById,
  biasSliderFromBias,
  captionForBias,
  clampFineTune,
  formatBiasPercent,
  matchBiasPreset,
  resolvePuzzleBias,
  type BiasChoiceId,
  type BiasPresetId,
} from '../core/bias'
import { analyzeColorAccessibility, displayScore, estimatePreviewDifficulty } from '../core/difficulty'
import { rgbFromDataUrl } from '../core/photo'
import { quantize } from '../core/quantizer'
import {
  GRID_SIZES,
  cssRgb,
  type BiasSettings,
  type QuantizationResult,
  type RGBImage,
  type SavedPuzzle,
} from '../core/types'

interface TunerProps {
  puzzle: SavedPuzzle
  onBack: () => void
  onSave: (puzzle: SavedPuzzle, play: boolean) => void
}

export function Tuner({ puzzle, onBack, onSave }: TunerProps) {
  const [gridSize, setGridSize] = useState(puzzle.gridSize)
  const [hueCount, setHueCount] = useState(puzzle.hueCount)
  const [bias, setBias] = useState<BiasSettings>(() => resolvePuzzleBias(puzzle))
  const [presetId, setPresetId] = useState<BiasChoiceId>(() => matchBiasPreset(resolvePuzzleBias(puzzle)))
  const [fineTuneOpen, setFineTuneOpen] = useState(() => matchBiasPreset(resolvePuzzleBias(puzzle)) === 'custom')
  const [backgroundPattern, setBackgroundPattern] = useState<BackgroundPattern>(puzzle.backgroundPattern ?? 'none')
  const [rawResult, setRawResult] = useState<QuantizationResult | null>(null)
  const [sourceImage, setSourceImage] = useState<RGBImage | null>(null)
  const [busy, setBusy] = useState(true)
  const [compareOriginal, setCompareOriginal] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const compareHold = useRef(false)
  const compareTimer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false
    setBusy(true)
    const handle = window.setTimeout(() => {
      void rgbFromDataUrl(puzzle.photoDataUrl).then((image) => {
        if (cancelled) return
        setSourceImage(image)
        const next = quantize(image, gridSize, hueCount, bias)
        setRawResult(next)
        setBusy(false)
      })
    }, 40)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [puzzle.photoDataUrl, gridSize, hueCount, bias])

  const bgInfo = useMemo(() => {
    if (!rawResult) return null
    return detectSolidBackground(rawResult.grid, rawResult.palette)
  }, [rawResult])

  const result = useMemo(() => {
    if (!rawResult || !bgInfo) return rawResult
    const pattern = bgInfo.detected ? backgroundPattern : 'none'
    return applyBackgroundPatternResult(rawResult, bgInfo, pattern)
  }, [rawResult, bgInfo, backgroundPattern])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (compareOriginal && sourceImage) {
      canvas.width = sourceImage.width
      canvas.height = sourceImage.height
      const image = ctx.createImageData(sourceImage.width, sourceImage.height)
      sourceImage.pixels.forEach((color, index) => {
        image.data[index * 4] = Math.round(color.r * 255)
        image.data[index * 4 + 1] = Math.round(color.g * 255)
        image.data[index * 4 + 2] = Math.round(color.b * 255)
        image.data[index * 4 + 3] = 255
      })
      ctx.putImageData(image, 0, 0)
      return
    }

    if (!result) return
    canvas.width = result.grid.size
    canvas.height = result.grid.size
    const image = ctx.createImageData(result.grid.size, result.grid.size)
    result.grid.cells.forEach((cell, index) => {
      const color = result.palette[cell].srgb
      image.data[index * 4] = Math.round(color.r * 255)
      image.data[index * 4 + 1] = Math.round(color.g * 255)
      image.data[index * 4 + 2] = Math.round(color.b * 255)
      image.data[index * 4 + 3] = 255
    })
    ctx.putImageData(image, 0, 0)
  }, [result, compareOriginal, sourceImage])

  const difficulty = useMemo(() => {
    if (!result) return estimatePreviewDifficulty(puzzle.palette, gridSize, hueCount, puzzle.grid)
    return estimatePreviewDifficulty(result.palette, gridSize, hueCount, result.grid)
  }, [result, puzzle.palette, puzzle.grid, gridSize, hueCount])

  const accessibility = useMemo(() => {
    if (!result) return analyzeColorAccessibility(puzzle.grid, puzzle.palette.length)
    return analyzeColorAccessibility(result.grid, result.palette.length)
  }, [result, puzzle.grid, puzzle.palette.length])

  const applyPreset = (id: BiasPresetId) => {
    const preset = biasPresetById(id)
    setPresetId(id)
    setBias({ ...preset.bias })
  }

  const updateFineTune = (patch: Partial<BiasSettings>) => {
    const next = clampFineTune({ ...bias, ...patch })
    setBias(next)
    setPresetId(matchBiasPreset(next))
  }

  const clearCompareTimer = () => {
    if (compareTimer.current != null) {
      window.clearTimeout(compareTimer.current)
      compareTimer.current = null
    }
  }

  const commit = (play: boolean) => {
    if (!result) return
    onSave(
      {
        ...puzzle,
        modifiedAt: new Date().toISOString(),
        gridSize,
        hueCount,
        bias,
        biasSlider: biasSliderFromBias(bias),
        backgroundPattern: bgInfo?.detected ? backgroundPattern : 'none',
        palette: result.palette,
        grid: result.grid,
        colorCounts: result.colorCounts,
      },
      play,
    )
  }

  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" type="button" onClick={onBack} aria-label="Back">
          ‹
        </button>
        <h1>Palette Tuner</h1>
        <span />
      </div>
      <div className="tuner-scroll">
        <div className="preview-frame">
          <canvas ref={canvasRef} className={compareOriginal ? 'is-original' : ''} />
          <button
            className={`compare-btn ${compareOriginal ? 'on' : ''}`}
            type="button"
            aria-pressed={compareOriginal}
            onPointerDown={(event) => {
              event.preventDefault()
              compareHold.current = false
              clearCompareTimer()
              compareTimer.current = window.setTimeout(() => {
                compareHold.current = true
                setCompareOriginal(true)
              }, 160)
            }}
            onPointerUp={() => {
              clearCompareTimer()
              if (compareHold.current) {
                compareHold.current = false
                setCompareOriginal(false)
                return
              }
              setCompareOriginal((value) => !value)
            }}
            onPointerCancel={() => {
              clearCompareTimer()
              if (compareHold.current) {
                compareHold.current = false
                setCompareOriginal(false)
              }
            }}
            onPointerLeave={() => {
              if (!compareHold.current) return
              clearCompareTimer()
              compareHold.current = false
              setCompareOriginal(false)
            }}
          >
            {compareOriginal ? 'Original' : 'Compare'}
          </button>
        </div>
        <div className="tuner-meta">
          <span className={`badge ${difficulty.band.toLowerCase()}`}>{difficulty.band}</span>
          <span>Score {displayScore(difficulty.score)}</span>
        </div>
        <p className="tuner-hint">
          Accessibility {Math.round(accessibility.accessibility * 100)} · Buried layers {accessibility.buriedLayers}
        </p>
        {bgInfo?.detected && (
          <div className="background-card">
            <p className="background-note">Solid background detected — only 1 color is exposed at the start.</p>
            <div className="pattern-pills">
              {BACKGROUND_PATTERNS.map((pattern) => (
                <button
                  key={pattern.id}
                  type="button"
                  className={backgroundPattern === pattern.id ? 'on' : ''}
                  onClick={() => setBackgroundPattern(pattern.id)}
                >
                  {pattern.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="control-block">
          <div className="control-head">
            <span>Grid resolution</span>
          </div>
          <div className="grid-pills">
            {GRID_SIZES.map((size) => (
              <button
                key={size}
                type="button"
                className={gridSize === size ? 'on' : ''}
                onClick={() => setGridSize(size)}
              >
                {size}×{size}
              </button>
            ))}
          </div>
        </div>
        <div className="control-block">
          <div className="control-head">
            <span>Hue count</span>
            <span>{hueCount}</span>
          </div>
          <input
            type="range"
            min={8}
            max={32}
            step={1}
            value={hueCount}
            onChange={(event) => setHueCount(Number(event.target.value))}
          />
        </div>
        <div className="control-block">
          <div className="control-head">
            <span>Look</span>
            <span>{presetId === 'custom' ? 'Custom' : biasPresetById(presetId).label}</span>
          </div>
          <div className="bias-presets">
            {BIAS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={presetId === preset.id ? 'on' : ''}
                onClick={() => applyPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="preset-caption">{captionForBias(bias)}</p>
          <button
            className="fine-tune-toggle"
            type="button"
            aria-expanded={fineTuneOpen}
            onClick={() => setFineTuneOpen((value) => !value)}
          >
            Fine-tune {fineTuneOpen ? '▴' : '▾'}
          </button>
          {fineTuneOpen && (
            <div className="fine-tune">
              <div className="control-head">
                <span>Detail focus</span>
                <span>{formatBiasPercent(bias.featurePreservation)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={bias.featurePreservation}
                onChange={(event) => updateFineTune({ featurePreservation: Number(event.target.value) })}
              />
              <div className="control-head">
                <span>Color punch</span>
                <span>{formatBiasPercent(bias.saturation, true)}</span>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.5}
                step={0.01}
                value={bias.saturation}
                onChange={(event) => updateFineTune({ saturation: Number(event.target.value) })}
              />
              <div className="control-head">
                <span>Contrast</span>
                <span>{formatBiasPercent(bias.contrast, true)}</span>
              </div>
              <input
                type="range"
                min={-0.2}
                max={0.4}
                step={0.01}
                value={bias.contrast}
                onChange={(event) => updateFineTune({ contrast: Number(event.target.value) })}
              />
            </div>
          )}
        </div>
        <p className="help">
          Pick a look, then compare it with the original photo. Fine-tune detail, color, and contrast if you want a
          custom mix.
        </p>
        {result && (
          <div className="meta-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-start', marginBottom: 12 }}>
            {result.palette.map((color, index) => (
              <span
                key={`${cssRgb(color.srgb)}-${index}`}
                title={`${result.colorCounts[index]} px`}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 5,
                  background: cssRgb(color.srgb),
                  boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.5)',
                }}
              />
            ))}
          </div>
        )}
        <div className="action-row">
          <button className="secondary" type="button" disabled={!result || busy} onClick={() => commit(false)}>
            Save to Library
          </button>
          <button className="primary" type="button" disabled={!result || busy} onClick={() => commit(true)}>
            Play
          </button>
        </div>
      </div>
    </div>
  )
}
