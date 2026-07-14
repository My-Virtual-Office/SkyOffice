import React, { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import MusicNoteIcon from '@mui/icons-material/MusicNote'
import MusicOffIcon from '@mui/icons-material/MusicOff'
import VolumeUpIcon from '@mui/icons-material/VolumeUp'

/**
 * Ambient background music, generated with the Web Audio API (no asset, CSP-safe). Pick a mood,
 * adjust the volume, mute/unmute. Audio can only start after a user gesture, so the first click
 * boots the AudioContext.
 */

// Each mood is a small synth recipe: a sustained pad, an optional pentatonic arpeggio, and
// optional filtered noise (rain/wind).
const TRACKS = [
  { name: 'Lo-fi', pad: [130.81, 196.0, 246.94], scale: [261.63, 293.66, 329.63, 392.0, 440.0, 523.25], interval: 620, wave: 'triangle', noise: false },
  { name: 'Ambient', pad: [110.0, 164.81, 220.0], scale: [220.0, 261.63, 329.63, 392.0], interval: 1150, wave: 'sine', noise: false },
  { name: 'Rain', pad: [98.0, 146.83], scale: [], interval: 0, wave: 'sine', noise: true },
] as const

const Wrap = styled.div`
  position: absolute;
  left: 16px;
  bottom: 16px;
  z-index: 41;
  font-family: Arial, sans-serif;
`

const Btn = styled.button<{ on: boolean }>`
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
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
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
  .eq span:nth-child(2) { animation-delay: 0.2s; }
  .eq span:nth-child(3) { animation-delay: 0.4s; }
  @keyframes eq {
    0%, 100% { height: 4px; }
    50% { height: 12px; }
  }
`

const Pop = styled.div`
  position: absolute;
  left: 0;
  bottom: 46px;
  width: 210px;
  padding: 12px;
  border-radius: 14px;
  background: rgba(26, 28, 38, 0.97);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
  .title {
    font-size: 11px;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: #9aa0a6;
    font-weight: 700;
    margin-bottom: 8px;
  }
  .tracks {
    display: flex;
    gap: 6px;
    margin-bottom: 12px;
  }
  .tracks button {
    flex: 1;
    padding: 7px 0;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: transparent;
    color: #c3c7d1;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .tracks button.on {
    background: linear-gradient(135deg, #5b8def, #7c5cf0);
    border-color: transparent;
    color: #fff;
  }
  .vol {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #c3c7d1;
  }
  .vol input {
    flex: 1;
    accent-color: #5b8def;
  }
`

export default function BackgroundMusic() {
  const [on, setOn] = useState(false)
  const [open, setOpen] = useState(false)
  const [track, setTrack] = useState(0)
  const [volume, setVolume] = useState(0.18)
  const ctxRef = useRef<AudioContext | null>(null)
  const masterRef = useRef<GainNode | null>(null)
  const nodesRef = useRef<{ stop?: () => void }[]>([])
  const timerRef = useRef<number | undefined>(undefined)
  const popRef = useRef<HTMLDivElement>(null)

  const stop = () => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = undefined
    nodesRef.current.forEach((n) => n.stop?.())
    nodesRef.current = []
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {})
      ctxRef.current = null
      masterRef.current = null
    }
  }

  const start = (trackIdx: number, vol: number) => {
    stop()
    const Ctx = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    const ctx: AudioContext = new Ctx()
    ctxRef.current = ctx
    const t = TRACKS[trackIdx]

    const master = ctx.createGain()
    master.gain.value = 0.0001
    master.gain.linearRampToValueAtTime(vol, ctx.currentTime + 1.5)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = t.noise ? 900 : 2000
    master.connect(lp).connect(ctx.destination)
    masterRef.current = master

    // Sustained pad chord.
    t.pad.forEach((f, i) => {
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = f
      osc.detune.value = i === 0 ? 0 : i % 2 ? 4 : -4
      const g = ctx.createGain()
      g.gain.value = 0.05
      osc.connect(g).connect(master)
      osc.start()
      nodesRef.current.push({ stop: () => osc.stop() })
    })

    // Rain/wind: filtered white noise with a slow filter LFO.
    if (t.noise) {
      const size = 2 * ctx.sampleRate
      const buffer = ctx.createBuffer(1, size, ctx.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1
      const src = ctx.createBufferSource()
      src.buffer = buffer
      src.loop = true
      const ng = ctx.createGain()
      ng.gain.value = 0.06
      const nf = ctx.createBiquadFilter()
      nf.type = 'lowpass'
      nf.frequency.value = 700
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.08
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 250
      lfo.connect(lfoGain).connect(nf.frequency)
      src.connect(nf).connect(ng).connect(master)
      src.start()
      lfo.start()
      nodesRef.current.push({ stop: () => { src.stop(); lfo.stop() } })
    }

    // Arpeggio (random walk over the scale).
    if (t.scale.length) {
      let idx = 2
      const pluck = () => {
        if (!ctxRef.current) return
        idx = Math.max(0, Math.min(t.scale.length - 1, idx + (Math.floor(Math.random() * 3) - 1)))
        const now = ctx.currentTime
        const osc = ctx.createOscillator()
        osc.type = t.wave as OscillatorType
        osc.frequency.value = t.scale[idx]
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.0001, now)
        g.gain.exponentialRampToValueAtTime(0.12, now + 0.02)
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.1)
        osc.connect(g).connect(master)
        osc.start(now)
        osc.stop(now + 1.2)
      }
      pluck()
      timerRef.current = window.setInterval(pluck, t.interval)
    }
  }

  const toggle = () => {
    setOn((prev) => {
      const next = !prev
      if (next) start(track, volume)
      else stop()
      return next
    })
  }

  const pickTrack = (i: number) => {
    setTrack(i)
    if (on) start(i, volume)
  }
  const onVolume = (v: number) => {
    setVolume(v)
    if (masterRef.current && ctxRef.current) {
      masterRef.current.gain.setTargetAtTime(v, ctxRef.current.currentTime, 0.05)
    }
  }

  useEffect(() => () => stop(), [])
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  return (
    <Wrap ref={popRef}>
      {open && (
        <Pop>
          <div className="title">Background music</div>
          <div className="tracks">
            {TRACKS.map((tk, i) => (
              <button key={tk.name} className={track === i ? 'on' : ''} onClick={() => pickTrack(i)}>
                {tk.name}
              </button>
            ))}
          </div>
          <div className="vol">
            <VolumeUpIcon style={{ fontSize: 17 }} />
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.01}
              value={volume}
              onChange={(e) => onVolume(Number(e.target.value))}
            />
          </div>
        </Pop>
      )}
      <Btn
        on={on}
        onClick={() => {
          toggle()
          setOpen(true)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setOpen((o) => !o)
        }}
        title={on ? 'Music on — click to mute, right-click for options' : 'Play background music'}
      >
        {on ? (
          <>
            <span className="eq"><span /><span /><span /></span>
            <MusicNoteIcon style={{ fontSize: 16 }} /> {TRACKS[track].name}
          </>
        ) : (
          <>
            <MusicOffIcon style={{ fontSize: 16 }} /> Music off
          </>
        )}
      </Btn>
    </Wrap>
  )
}
