import { useEffect, useMemo, useRef, useState } from 'react'
import { analyzeColorAccessibility, displayScore, estimatePreviewDifficulty } from '../core/difficulty'
import { rgbFromDataUrl } from '../core/photo'
import { quantize } from '../core/quantizer'
import {
  GRID_SIZES,
  biasFromSlider,
  biasSliderLabel,
  cssRgb,
  type QuantizationResult,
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
  const [biasSlider, setBiasSlider] = useState(puzzle.biasSlider)
  const [result, setResult] = useState<QuantizationResult | null>(null)
  const [busy, setBusy] = useState(true)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    let cancelled = false
    setBusy(true)
    const handle = window.setTimeout(() => {
      void rgbFromDataUrl(puzzle.photoDataUrl).then((image) => {
        if (cancelled) return
        const next = quantize(image, gridSize, hueCount, biasFromSlider(biasSlider))
        setResult(next)
        setBusy(false)
      })
    }, 40)
    return () => {
      cancelled = true
      window.clearTimeout(handle)
    }
  }, [puzzle.photoDataUrl, gridSize, hueCount, biasSlider])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !result) return
    canvas.width = result.grid.size
    canvas.height = result.grid.size
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(result.grid.size, result.grid.size)
    result.grid.cells.forEach((cell, index) => {
      const color = result.palette[cell].srgb
      image.data[index * 4] = Math.round(color.r * 255)
      image.data[index * 4 + 1] = Math.round(color.g * 255)
      image.data[index * 4 + 2] = Math.round(color.b * 255)
      image.data[index * 4 + 3] = 255
    })
    ctx.putImageData(image, 0, 0)
  }, [result])

  const difficulty = useMemo(() => {
    if (!result) return estimatePreviewDifficulty(puzzle.palette, gridSize, hueCount, puzzle.grid)
    return estimatePreviewDifficulty(result.palette, gridSize, hueCount, result.grid)
  }, [result, puzzle.palette, puzzle.grid, gridSize, hueCount])

  const accessibility = useMemo(() => {
    if (!result) return analyzeColorAccessibility(puzzle.grid, puzzle.palette.length)
    return analyzeColorAccessibility(result.grid, result.palette.length)
  }, [result, puzzle.grid, puzzle.palette.length])

  const commit = (play: boolean) => {
    if (!result) return
    onSave(
      {
        ...puzzle,
        modifiedAt: new Date().toISOString(),
        gridSize,
        hueCount,
        bias: biasFromSlider(biasSlider),
        biasSlider,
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
          <canvas ref={canvasRef} />
        </div>
        <div className="tuner-meta">
          <span className={`badge ${difficulty.band.toLowerCase()}`}>{difficulty.band}</span>
          <span>Score {displayScore(difficulty.score)}</span>
        </div>
        <p className="tuner-hint">
          Accessibility {Math.round(accessibility.accessibility * 100)} · Buried layers {accessibility.buriedLayers}
        </p>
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
            <span>Bias</span>
            <span>{biasSliderLabel(biasSlider)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={biasSlider}
            onChange={(event) => setBiasSlider(Number(event.target.value))}
          />
        </div>
        <p className="help">
          Oklab k-means++ keeps the picnic readable, with no dithering. Bias leans toward big color fields or rare
          highlights.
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
