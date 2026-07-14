import React, { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import MusicNoteIcon from '@mui/icons-material/MusicNote'
import MusicOffIcon from '@mui/icons-material/MusicOff'

/**
 * Ambient background music, generated with the Web Audio API (no asset needed, CSP-safe):
 * a soft sustained pad plus a slow lo-fi arpeggio over a pentatonic scale. Toggled on/off;
 * the preference is remembered. Audio can only start after a user gesture, so the first
 * click is what boots the AudioContext.
 */

// C major pentatonic across two octaves (Hz).
const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25]
const PAD_CHORD = [130.81, 196.0, 246.94] // C3 · G3 · B3

const Btn = styled.button<{ on: boolean }>`
  position: absolute;
  left: 16px;
  bottom: 16px;
  z-index: 41;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(22, 24, 32, 0.72);
  backdrop-filter: blur(10px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  color: ${(p) => (p.on ? '#7cc5ff' : '#c3c7d1')};
  font-family: Arial, sans-serif;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  transition: color 0.15s, transform 0.1s;
  &:hover {
    transform: translateY(-1px);
  }
  .eq {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
  }
  .eq span {
    width: 2px;
    background: currentColor;
    border-radius: 1px;
    animation: eq 0.9s ease-in-out infinite;
  }
  .eq span:nth-child(2) {
    animation-delay: 0.2s;
  }
  .eq span:nth-child(3) {
    animation-delay: 0.4s;
  }
  @keyframes eq {
    0%,
    100% {
      height: 4px;
    }
    50% {
      height: 12px;
    }
  }
`

export default function BackgroundMusic() {
  const [on, setOn] = useState(false)
  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const padOscRef = useRef<OscillatorNode[]>([])
  const timerRef = useRef<number | undefined>(undefined)

  const stop = () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = undefined
    padOscRef.current.forEach((o) => {
      try {
        o.stop()
      } catch {
        /* already stopped */
      }
    })
    padOscRef.current = []
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {})
      ctxRef.current = null
      masterRef.current = null
    }
  }

  const start = () => {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    const ctx: AudioContext = new Ctx()
    ctxRef.current = ctx

    const master = ctx.createGain()
    master.gain.value = 0.0001
    master.gain.linearRampToValueAtTime(0.16, ctx.currentTime + 2) // gentle fade-in
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 2000
    master.connect(lp).connect(ctx.destination)
    masterRef.current = master

    // Sustained pad chord (soft, low).
    PAD_CHORD.forEach((f, i) => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = f
      const g = ctx.createGain()
      g.gain.value = 0.05
      // subtle detune for warmth
      osc.detune.value = i === 0 ? 0 : (i % 2 ? 4 : -4)
      osc.connect(g).connect(master)
      osc.start()
      padOscRef.current.push(osc)
    })

    // Slow arpeggio: schedule one plucked note at a time along a random walk.
    let idx = 2
    const pluck = () => {
      if (!ctxRef.current) return
      idx = Math.max(0, Math.min(SCALE.length - 1, idx + (Math.floor(Math.random() * 3) - 1)))
      const t = ctx.currentTime
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.value = SCALE[idx]
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.02) // attack
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1) // decay
      osc.connect(g).connect(master)
      osc.start(t)
      osc.stop(t + 1.2)
    }
    pluck()
    timerRef.current = window.setInterval(pluck, 620)
  }

  const toggle = () => {
    setOn((prev) => {
      const next = !prev
      try {
        localStorage.setItem('vo-office-music', next ? '1' : '0')
      } catch {
        /* ignore */
      }
      if (next) start()
      else stop()
      return next
    })
  }

  // Clean up on unmount.
  useEffect(() => () => stop(), [])

  return (
    <Btn on={on} onClick={toggle} title={on ? 'Mute background music' : 'Play background music'}>
      {on ? (
        <>
          <span className="eq">
            <span />
            <span />
            <span />
          </span>
          <MusicNoteIcon style={{ fontSize: 16 }} /> Music
        </>
      ) : (
        <>
          <MusicOffIcon style={{ fontSize: 16 }} /> Music off
        </>
      )}
    </Btn>
  )
}
