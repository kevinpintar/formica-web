import { canvasToImage, imageToCanvas } from './samples'
import type { RGBImage } from './types'

export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    return await loadImage(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not read that photo'))
    image.src = src
  })
}

export function imageElementToRGB(image: HTMLImageElement | HTMLCanvasElement, maxSide = 1024): RGBImage {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(image, 0, 0, width, height)
  return canvasToImage(canvas)
}

export function cropSquare(
  image: RGBImage,
  panX: number,
  panY: number,
  zoom: number,
): { cropped: RGBImage; dataUrl: string } {
  const source = imageToCanvas(image)
  const side = Math.min(image.width, image.height) / Math.max(1, zoom)
  const maxX = image.width - side
  const maxY = image.height - side
  const x = Math.min(maxX, Math.max(0, panX * maxX))
  const y = Math.min(maxY, Math.max(0, panY * maxY))
  const outSize = Math.min(512, Math.round(side))
  const canvas = document.createElement('canvas')
  canvas.width = outSize
  canvas.height = outSize
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(source, x, y, side, side, 0, 0, outSize, outSize)
  return {
    cropped: canvasToImage(canvas),
    dataUrl: canvas.toDataURL('image/jpeg', 0.82),
  }
}

export async function rgbFromDataUrl(dataUrl: string): Promise<RGBImage> {
  const image = await loadImage(dataUrl)
  return imageElementToRGB(image, 1024)
}

export function stripToJpegDataUrl(dataUrl: string, quality = 0.82): Promise<string> {
  return loadImage(dataUrl).then((image) => {
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl
    ctx.drawImage(image, 0, 0)
    return canvas.toDataURL('image/jpeg', quality)
  })
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function bytesToDataUrl(bytes: Uint8Array, mime = 'image/jpeg'): string {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return `data:${mime};base64,${btoa(binary)}`
}

export function photoHasPrivateMetadata(bytes: Uint8Array): boolean {
  const text = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 64_000)))
  return /Exif|GPS|http:\/\/ns.adobe.com\/xap|Photoshop 3.0|ICC_PROFILE/i.test(text)
}
