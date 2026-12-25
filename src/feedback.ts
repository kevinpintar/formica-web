import type { AppSettings } from './core/types'

let audioCtx: AudioContext | null = null

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) audioCtx = new Ctor()
  return audioCtx
}

function tone(freq: number, duration: number, type: OscillatorType, gainValue: number, when = 0) {
  const ctx = context()
  if (!ctx) return
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  gain.gain.value = gainValue
  osc.connect(gain)
  gain.connect(ctx.destination)
  const start = ctx.currentTime + when
  gain.gain.setValueAtTime(gainValue, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  osc.start(start)
  osc.stop(start + duration + 0.02)
}

export function playSound(kind: 'pick' | 'clear' | 'win' | 'loss' | 'boost' | 'turbo', settings: AppSettings) {
  if (!settings.soundEnabled) return
  const ctx = context()
  if (!ctx) return
  void ctx.resume()
  if (kind === 'pick') tone(520, 0.08, 'triangle', 0.05)
  if (kind === 'clear') tone(740, 0.1, 'sine', 0.04)
  if (kind === 'boost') tone(420, 0.12, 'square', 0.03)
  if (kind === 'turbo') {
    tone(659, 0.09, 'triangle', 0.035, 0)
    tone(880, 0.12, 'sine', 0.03, 0.07)
  }
  if (kind === 'win') {
    tone(523, 0.12, 'triangle', 0.05, 0)
    tone(659, 0.12, 'triangle', 0.05, 0.1)
    tone(784, 0.18, 'triangle', 0.06, 0.2)
  }
  if (kind === 'loss') {
    tone(220, 0.16, 'sawtooth', 0.04, 0)
    tone(165, 0.22, 'sawtooth', 0.04, 0.12)
  }
}

export function haptic(kind: 'light' | 'medium' | 'success' | 'error', settings: AppSettings) {
  if (!settings.hapticsEnabled) return
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  if (kind === 'light') navigator.vibrate(12)
  if (kind === 'medium') navigator.vibrate(22)
  if (kind === 'success') navigator.vibrate([18, 40, 24])
  if (kind === 'error') navigator.vibrate([30, 40, 30])
}
