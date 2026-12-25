import { useState } from 'react'
import {
  snapshotFilename,
  snapshotJson,
  type DebugSnapshot,
} from '../core/debugSnapshot'

interface SnapshotModalProps {
  snapshot: DebugSnapshot
  onClose: () => void
}

export function SnapshotModal({ snapshot, onClose }: SnapshotModalProps) {
  const [copied, setCopied] = useState(false)
  const [shareNote, setShareNote] = useState<string | null>(null)
  const json = snapshotJson(snapshot)
  const filename = snapshotFilename(snapshot.puzzle.gridSize, snapshot.capturedAt)

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch {
      setShareNote('Could not copy on this browser')
    }
  }

  const downloadJson = () => {
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
  }

  const shareJson = async () => {
    const file = new File([json], filename, { type: 'application/json' })
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Formica game snapshot' })
        return
      }
      if (navigator.share) {
        await navigator.share({ title: 'Formica game snapshot', text: json })
        return
      }
      await copyJson()
      setShareNote('Share is unavailable, JSON copied instead')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setShareNote('Could not share this snapshot')
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal snapshot-modal" onClick={(event) => event.stopPropagation()}>
        <h2>Game State Snapshot</h2>
        <p className="help">
          {snapshot.puzzle.title} · {snapshot.puzzle.remainingPixels.toLocaleString('en-US')} left ·{' '}
          {snapshot.puzzle.gridSize}×{snapshot.puzzle.gridSize}
        </p>
        <div className="snapshot-diagnostics">
          <h3>Live Slot Diagnostics</h3>
          {snapshot.staged.length === 0 && <p className="help">No stacks are staged right now.</p>}
          {snapshot.staged.map((slot) => (
            <div className="snapshot-slot" key={`snap-slot-${slot.slotIndex}`}>
              <span className="snapshot-swatch" style={{ background: slot.colorHex }} />
              <div>
                <strong>
                  Slot {slot.slotIndex + 1} · {slot.colorHex}
                </strong>
                <span>
                  {slot.remaining} ants · {slot.exposedUnclaimed}/{slot.exposedTotal} exposed free · {slot.inFlight}{' '}
                  flying
                </span>
                <span className={slot.canLaunchNow ? 'snapshot-ready' : 'snapshot-wait'}>{slot.blockReason}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="snapshot-actions">
          <button className="primary" type="button" onClick={() => void shareJson()}>
            Share
          </button>
          <button className="secondary" type="button" onClick={() => void copyJson()}>
            {copied ? 'Copied!' : 'Copy JSON'}
          </button>
          <button className="secondary" type="button" onClick={downloadJson}>
            Download
          </button>
        </div>
        {shareNote && <p className="help">{shareNote}</p>}
        <button className="secondary snapshot-close" type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
