const GLYPHS = [
  ...Array.from({ length: 9 }, (_, i) => String(i + 1)),
  ...Array.from({ length: 23 }, (_, i) => String.fromCharCode(65 + i)),
]

export function colorBlindSymbol(colorIndex: number): string {
  const index = Math.max(0, colorIndex)
  if (index < GLYPHS.length) return GLYPHS[index]
  return String(index + 1)
}
