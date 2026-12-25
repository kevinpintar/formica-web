import { useEffect, useRef } from 'react'
import { antRouteHome, antRouteToPixel, type RoutePoint } from '../core/ants'
import { antTripDurationMs } from '../core/pacing'
import { CLEARED, cssRgb, type AntTrip, type PaletteColor } from '../core/types'
import { colorBlindSymbol } from '../core/symbols'
import type { PictureBoard } from '../core/board'

interface BoardCanvasProps {
  board: PictureBoard
  palette: PaletteColor[]
  trips: AntTrip[]
  colorBlind: boolean
  revision: number
  speedMultiplier?: number
}

interface LiveAnt {
  trip: AntTrip
  born: number
  duration: number
  outbound: RoutePoint[]
  inbound: RoutePoint[] | null
}

export function BoardCanvas({
  board,
  palette,
  trips,
  colorBlind,
  revision,
  speedMultiplier = 1,
}: BoardCanvasProps) {
  const pixelRef = useRef<HTMLCanvasElement>(null)
  const antRef = useRef<HTMLCanvasElement>(null)
  const ants = useRef<LiveAnt[]>([])
  const frame = useRef(0)
  const boardRef = useRef(board)
  const speedRef = useRef(speedMultiplier)
  useEffect(() => {
    boardRef.current = board
  }, [board])
  useEffect(() => {
    speedRef.current = Math.max(1, speedMultiplier)
  }, [speedMultiplier])

  useEffect(() => {
    const now = performance.now()
    const speed = Math.max(1, speedRef.current)
    for (const trip of trips) {
      ants.current.push({
        trip,
        born: now + (Math.random() * 90) / speed,
        duration: antTripDurationMs() / speed,
        outbound: antRouteToPixel(boardRef.current, trip.target),
        inbound: null,
      })
    }
    const cap = speed > 1 ? 80 : 56
    if (ants.current.length > cap) {
      ants.current.splice(0, ants.current.length - cap)
    }
  }, [trips])

  useEffect(() => {
    const canvas = pixelRef.current
    if (!canvas) return
    const paint = () => {
      const dpr = Math.max(1, window.devicePixelRatio || 1)
      const css = canvas.clientWidth || 320
      canvas.width = Math.round(css * dpr)
      canvas.height = Math.round(css * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.imageSmoothingEnabled = false
      drawPixels(ctx, canvas.width, board, palette, colorBlind)
    }
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [board, palette, colorBlind, revision])

  useEffect(() => {
    const canvas = antRef.current
    const pixel = pixelRef.current
    if (!canvas || !pixel) return
    let raf = 0
    const draw = (now: number) => {
      const dpr = Math.max(1, window.devicePixelRatio || 1)
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const frameBox = pixel.getBoundingClientRect()
      const stageBox = canvas.getBoundingClientRect()
      const originX = frameBox.left - stageBox.left
      const originY = frameBox.top - stageBox.top
      const cell = frameBox.width / board.size
      const lair = { x: width / 2, y: height - 12 }
      ants.current = ants.current.filter((ant) => now < ant.born + ant.duration + 80)
      for (const ant of ants.current) {
        if (now < ant.born) continue
        const t = Math.min(1, (now - ant.born) / ant.duration)
        const carrying = t > 0.48
        if (carrying && !ant.inbound) {
          ant.inbound = antRouteHome(boardRef.current, ant.trip.target)
        }
        const route = carrying ? (ant.inbound ?? ant.outbound) : ant.outbound
        const points = routeToCanvas(route, originX, originY, cell, lair, carrying)
        const travel = carrying ? (t - 0.48) / 0.52 : t / 0.48
        const sample = pointAlong(points, travel)
        const color = palette[ant.trip.colorIndex]?.srgb ?? { r: 0.45, g: 0.28, b: 0.16 }
        drawAnt(ctx, sample.x, sample.y, sample.angle, color, now / 140, carrying, Math.max(8, cell * 2.05))
      }
      frame.current = raf
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [board.size, palette])



  return (
    <div className="board-stage">
      <div className="picture-frame">
        <canvas ref={pixelRef} />
      </div>
      <div className="lair-wrap">
        <div className="lair-hole" aria-hidden="true" />
      </div>
      <canvas className="ants-layer" ref={antRef} />
    </div>
  )
}

function drawPixels(
  ctx: CanvasRenderingContext2D,
  size: number,
  board: PictureBoard,
  palette: PaletteColor[],
  colorBlind: boolean,
) {
  const cell = size / board.size
  ctx.fillStyle = '#f0d7a8'
  ctx.fillRect(0, 0, size, size)
  for (let row = 0; row < board.size; row += 1) {
    for (let col = 0; col < board.size; col += 1) {
      const value = board.get(row, col)
      const x0 = Math.round(col * cell)
      const y0 = Math.round(row * cell)
      const x1 = Math.round((col + 1) * cell)
      const y1 = Math.round((row + 1) * cell)
      const w = Math.max(1, x1 - x0)
      const h = Math.max(1, y1 - y0)
      if (value === CLEARED) {
        ctx.fillStyle = '#e7c99a'
        ctx.fillRect(x0, y0, w, h)
        continue
      }
      const color = palette[value]?.srgb ?? { r: 0.5, g: 0.4, b: 0.3 }
      ctx.fillStyle = cssRgb(color)
      ctx.fillRect(x0, y0, w, h)
      if (w >= 4 && h >= 4) {
        ctx.fillStyle = 'rgba(255,255,255,0.22)'
        ctx.fillRect(x0, y0, w, 1)
        ctx.fillStyle = 'rgba(255,255,255,0.12)'
        ctx.fillRect(x0, y0, 1, h)
        ctx.fillStyle = 'rgba(40,20,10,0.18)'
        ctx.fillRect(x0, y0 + h - 1, w, 1)
        ctx.fillRect(x0 + w - 1, y0, 1, h)
      }
      if (colorBlind && w >= 8) {
        ctx.fillStyle = color.r + color.g + color.b > 1.6 ? '#2a1a12' : '#fff8ee'
        ctx.font = `${Math.max(7, Math.round(w * 0.55))}px sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(colorBlindSymbol(value), x0 + w / 2, y0 + h / 2)
      }
    }
  }
}

function routeToCanvas(
  route: RoutePoint[],
  originX: number,
  originY: number,
  cell: number,
  lair: { x: number; y: number },
  carrying: boolean,
) {
  const points = route.map((step) => ({
    x: originX + (step.col + 0.5) * cell,
    y: originY + (step.row + 0.5) * cell,
  }))
  if (carrying) return [...points, lair]
  return [lair, ...points]
}

function pointAlong(points: Array<{ x: number; y: number }>, t: number) {
  if (points.length === 0) return { x: 0, y: 0, angle: 0 }
  if (points.length === 1) return { x: points[0].x, y: points[0].y, angle: 0 }
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    const dist = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    lengths.push(dist)
    total += dist
  }
  let remain = Math.min(1, Math.max(0, t)) * total
  for (let i = 0; i < lengths.length; i += 1) {
    const span = lengths[i]
    if (remain <= span || i === lengths.length - 1) {
      const u = span === 0 ? 1 : remain / span
      const a = points[i]
      const b = points[i + 1]
      return {
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      }
    }
    remain -= span
  }
  const last = points[points.length - 1]
  const prev = points[points.length - 2]
  return { x: last.x, y: last.y, angle: Math.atan2(last.y - prev.y, last.x - prev.x) }
}

function drawAnt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: { r: number; g: number; b: number },
  tick: number,
  carrying: boolean,
  scale: number,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  const s = scale / 18
  ctx.scale(s, s)
  const fill = cssRgb({
    r: color.r * 0.45 + 0.28,
    g: color.g * 0.35 + 0.14,
    b: color.b * 0.25 + 0.08,
  })
  const swing = Math.sin(tick) * 2.1
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#1a100c'
  ctx.lineWidth = 1.5
  const legs: Array<[number, number]> = [
    [-4, -3],
    [1, -3],
    [6, -3],
    [-4, 3],
    [1, 3],
    [6, 3],
  ]
  legs.forEach((leg, index) => {
    const dir = leg[1] < 0 ? -1 : 1
    const phase = swing * (index % 2 === 0 ? 1 : -1)
    ctx.beginPath()
    ctx.moveTo(leg[0], leg[1])
    ctx.lineTo(leg[0] - 3, leg[1] + dir * 5 + phase)
    ctx.stroke()
  })
  segment(ctx, -8, -4.4, 11, 8.6, fill)
  segment(ctx, 2.2, -3.6, 7.2, 7.2, fill)
  segment(ctx, 8.2, -4, 7.4, 8, fill)
  ctx.fillStyle = '#1a100c'
  ctx.beginPath()
  ctx.arc(13.4, -1.6, 1.05, 0, Math.PI * 2)
  ctx.arc(13.4, 1.6, 1.05, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#1a100c'
  ctx.beginPath()
  ctx.moveTo(14.2, -2.4)
  ctx.quadraticCurveTo(18, -7, 16.5, -9)
  ctx.moveTo(14.2, 2.4)
  ctx.quadraticCurveTo(18, 7, 16.5, 9)
  ctx.stroke()
  if (carrying) {
    ctx.fillStyle = cssRgb(color)
    ctx.fillRect(15.5, -3.2, 6.2, 6.2)
    ctx.strokeStyle = 'rgba(255,255,255,0.7)'
    ctx.strokeRect(15.5, -3.2, 6.2, 6.2)
  }
  ctx.restore()
}

function segment(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
) {
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  ctx.beginPath()
  ctx.ellipse(x + w / 2, y + h / 2, w / 2 + 1.6, h / 2 + 1.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1a100c'
  ctx.beginPath()
  ctx.ellipse(x + w / 2, y + h / 2, w / 2 + 0.8, h / 2 + 0.8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  ctx.fill()
}
