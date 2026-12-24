import { useCallback, useEffect, useMemo, useState } from 'react'
import { cropSquare, loadImageFromFile, rgbFromDataUrl } from './core/photo'
import { quantize } from './core/quantizer'
import { exportShareBundle, importShareBundle } from './core/share'
import { ensureSampleLibrary, loadSettings, saveSettings, upsertPuzzle } from './core/storage'
import { clampRating } from './core/scoring'
import {
  DEFAULT_GRID_SIZE,
  DEFAULT_HUE_COUNT,
  FORMICA_VERSION,
  biasFromSlider,
  emptyStats,
  newId,
  type AppSettings,
  type SavedPuzzle,
} from './core/types'
import { Cropper } from './ui/Cropper'
import { Game } from './ui/Game'
import { Library } from './ui/Library'
import { SettingsModal } from './ui/SettingsModal'
import { Tuner } from './ui/Tuner'

type Screen =
  | { name: 'library' }
  | { name: 'crop'; src: string; title: string }
  | { name: 'tuner'; id: string }
  | { name: 'game'; id: string; seed?: string | null }

export default function App() {
  const [puzzles, setPuzzles] = useState<SavedPuzzle[]>([])
  const [settings, setSettings] = useState<AppSettings>(loadSettings)
  const [screen, setScreen] = useState<Screen>({ name: 'library' })
  const [showSettings, setShowSettings] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setPuzzles(ensureSampleLibrary())
  }, [])

  useEffect(() => {
    saveSettings(settings)
  }, [settings])

  const current = useMemo(() => {
    if (screen.name === 'tuner' || screen.name === 'game') {
      return puzzles.find((puzzle) => puzzle.id === screen.id) ?? null
    }
    return null
  }, [puzzles, screen])

  const persist = useCallback((next: SavedPuzzle) => {
    setPuzzles((currentPuzzles) => upsertPuzzle(currentPuzzles, next))
  }, [])

  const handleUpload = async (file: File) => {
    try {
      const image = await loadImageFromFile(file)
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1400 / Math.max(image.width, image.height))
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const ctx = canvas.getContext('2d')
      ctx?.drawImage(image, 0, 0, canvas.width, canvas.height)
      setScreen({ name: 'crop', src: canvas.toDataURL('image/jpeg', 0.9), title: file.name.replace(/\.[^.]+$/, '') })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open that photo')
    }
  }

  const finishCrop = async (src: string, title: string, crop: { panX: number; panY: number; zoom: number }) => {
    const image = await rgbFromDataUrl(src)
    const cropped = cropSquare(image, crop.panX, crop.panY, crop.zoom)
    const biasSlider = 0.5
    const quantized = quantize(cropped.cropped, DEFAULT_GRID_SIZE, DEFAULT_HUE_COUNT, biasFromSlider(biasSlider))
    const now = new Date().toISOString()
    const puzzle: SavedPuzzle = {
      id: newId(),
      schemaVersion: FORMICA_VERSION.schema,
      title: title || 'Picnic Photo',
      createdAt: now,
      modifiedAt: now,
      sampleId: null,
      photoDataUrl: cropped.dataUrl,
      crop: { x: crop.panX, y: crop.panY, size: 1 / crop.zoom },
      gridSize: DEFAULT_GRID_SIZE,
      hueCount: DEFAULT_HUE_COUNT,
      bias: biasFromSlider(biasSlider),
      biasSlider,
      palette: quantized.palette,
      grid: quantized.grid,
      colorCounts: quantized.colorCounts,
      stats: emptyStats(),
      userRating: null,
      imported: false,
    }
    persist(puzzle)
    setScreen({ name: 'tuner', id: puzzle.id })
  }

  const handleImport = async (file: File) => {
    try {
      const puzzle = await importShareBundle(file)
      persist(puzzle)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import that package')
    }
  }

  const handleShare = async (puzzle: SavedPuzzle) => {
    try {
      const blob = await exportShareBundle(puzzle)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${puzzle.title.replace(/\s+/g, '-').toLowerCase()}.formica`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not share that puzzle')
    }
  }

  return (
    <div className="app-shell">
      {screen.name === 'library' && (
        <Library
          puzzles={puzzles}
          onPlay={(id) => setScreen({ name: 'game', id })}
          onTune={(id) => setScreen({ name: 'tuner', id })}
          onRate={(id, rating) => {
            const puzzle = puzzles.find((item) => item.id === id)
            if (puzzle) persist({ ...puzzle, userRating: clampRating(rating) })
          }}
          onShare={(puzzle) => void handleShare(puzzle)}
          onUpload={(file) => void handleUpload(file)}
          onImport={(file) => void handleImport(file)}
          onSettings={() => setShowSettings(true)}
        />
      )}
      {screen.name === 'crop' && (
        <Cropper
          src={screen.src}
          onCancel={() => setScreen({ name: 'library' })}
          onConfirm={(crop) => void finishCrop(screen.src, screen.title, crop)}
        />
      )}
      {screen.name === 'tuner' && current && (
        <Tuner
          puzzle={current}
          onBack={() => setScreen({ name: 'library' })}
          onSave={(puzzle, play) => {
            persist(puzzle)
            setScreen(play ? { name: 'game', id: puzzle.id } : { name: 'library' })
          }}
        />
      )}
      {screen.name === 'game' && current && (
        <Game
          puzzle={current}
          settings={settings}
          reuseSeed={screen.seed}
          onBack={() => setScreen({ name: 'library' })}
          onSettingsChange={setSettings}
          onPuzzleChange={persist}
        />
      )}
      {showSettings && screen.name !== 'game' && (
        <SettingsModal settings={settings} onChange={setSettings} onClose={() => setShowSettings(false)} />
      )}
      {error && (
        <div className="modal-backdrop" onClick={() => setError(null)}>
          <div className="modal">
            <h2>Picnic note</h2>
            <p>{error}</p>
            <button className="primary" type="button" onClick={() => setError(null)}>
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
