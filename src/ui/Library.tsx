import { displayScore, estimatePreviewDifficulty } from '../core/difficulty'
import { libraryScoreLabel, scoreToBeat } from '../core/scoring'
import type { SavedPuzzle } from '../core/types'
import { Stars } from './Stars'

interface LibraryProps {
  puzzles: SavedPuzzle[]
  onPlay: (id: string) => void
  onTune: (id: string) => void
  onRate: (id: string, rating: number | null) => void
  onShare: (puzzle: SavedPuzzle) => void
  onUpload: (file: File) => void
  onImport: (file: File) => void
  onSettings: () => void
}

export function Library({
  puzzles,
  onPlay,
  onTune,
  onRate,
  onShare,
  onUpload,
  onImport,
  onSettings,
}: LibraryProps) {
  return (
    <div className="screen">
      <div className="topbar">
        <span />
        <h1>Formica</h1>
        <button className="icon-btn sand" type="button" onClick={onSettings} aria-label="Settings">
          ⚙
        </button>
      </div>
      <div className="library-scroll">
        <p className="hero-copy">Pick a picnic picture, tune its palette, and send ants to carry every pixel home.</p>
        <div className="action-row">
          <label className="primary file-btn">
            Upload Photo
            <input
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) onUpload(file)
                event.target.value = ''
              }}
            />
          </label>
          <label className="secondary file-btn">
            Import .formica
            <input
              type="file"
              accept=".formica,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) onImport(file)
                event.target.value = ''
              }}
            />
          </label>
        </div>
        <div className="card-grid">
          {puzzles.map((puzzle) => {
            const difficulty = estimatePreviewDifficulty(puzzle.palette, puzzle.gridSize, puzzle.hueCount, puzzle.grid)
            const score = scoreToBeat(puzzle.stats, puzzle.grid.size * puzzle.grid.size)
            return (
              <article className="puzzle-card" key={puzzle.id}>
                <div className="thumb-frame">
                  <img src={puzzle.photoDataUrl} alt="" />
                </div>
                <h2>
                  {puzzle.title}
                  {puzzle.imported ? ' · Imported' : ''}
                </h2>
                <div className="meta-row">
                  <span className={`badge ${difficulty.band.toLowerCase()}`}>{difficulty.band}</span>
                  <span className="score-line">{libraryScoreLabel(score)}</span>
                </div>
                <div className="help">Score {displayScore(difficulty.score)}</div>
                <Stars rating={puzzle.userRating} onChange={(rating) => onRate(puzzle.id, rating)} />
                <div className="card-actions">
                  <button type="button" onClick={() => onPlay(puzzle.id)}>
                    Play
                  </button>
                  <button type="button" onClick={() => onTune(puzzle.id)}>
                    Tune
                  </button>
                  <button type="button" onClick={() => onShare(puzzle)}>
                    Share
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      </div>
    </div>
  )
}
