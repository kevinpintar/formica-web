import { useEffect, useRef, useState } from 'react'

interface CropperProps {
  src: string
  onCancel: () => void
  onConfirm: (crop: { panX: number; panY: number; zoom: number }) => void
}

export function Cropper({ src, onCancel, onConfirm }: CropperProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0.5, y: 0.5 })
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const [natural, setNatural] = useState({ w: 1, h: 1 })

  useEffect(() => {
    const image = new Image()
    image.onload = () => setNatural({ w: image.width, h: image.height })
    image.src = src
  }, [src])

  const layout = () => {
    const frame = frameRef.current
    const size = frame?.clientWidth ?? 320
    const cover = Math.max(size / natural.w, size / natural.h) * zoom
    const drawW = natural.w * cover
    const drawH = natural.h * cover
    const maxX = Math.max(0, drawW - size)
    const maxY = Math.max(0, drawH - size)
    return {
      size,
      drawW,
      drawH,
      left: -pan.x * maxX,
      top: -pan.y * maxY,
    }
  }

  const box = layout()

  return (
    <div className="screen">
      <div className="topbar">
        <button className="icon-btn" type="button" onClick={onCancel} aria-label="Cancel crop">
          ‹
        </button>
        <h1>Square Crop</h1>
        <span />
      </div>
      <p className="hero-copy">Drag to pan and use the slider to zoom. The square becomes your puzzle picture.</p>
      <div
        className="cropper"
        ref={frameRef}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y }
        }}
        onPointerMove={(event) => {
          if (!drag.current) return
          const size = frameRef.current?.clientWidth ?? 320
          const dx = (event.clientX - drag.current.x) / size
          const dy = (event.clientY - drag.current.y) / size
          setPan({
            x: Math.min(1, Math.max(0, drag.current.panX - dx)),
            y: Math.min(1, Math.max(0, drag.current.panY - dy)),
          })
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      >
        <img
          src={src}
          alt="Crop preview"
          style={{ width: box.drawW, height: box.drawH, left: box.left, top: box.top }}
        />
      </div>
      <div className="control-block" style={{ marginTop: 16 }}>
        <div className="control-head">
          <span>Zoom</span>
          <span>{zoom.toFixed(2)}×</span>
        </div>
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={zoom}
          onChange={(event) => setZoom(Number(event.target.value))}
        />
      </div>
      <div className="action-row">
        <button className="secondary" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary" type="button" onClick={() => onConfirm({ panX: pan.x, panY: pan.y, zoom })}>
          Use Crop
        </button>
      </div>
    </div>
  )
}
