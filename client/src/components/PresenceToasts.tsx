import React, { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import LoginIcon from '@mui/icons-material/Login'
import LogoutIcon from '@mui/icons-material/Logout'

import { phaserEvents, Event } from '../events/EventCenter'

interface Toast {
  id: number
  name: string
  kind: 'join' | 'leave'
}

const Wrap = styled.div`
  position: absolute;
  top: 68px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 45;
  pointer-events: none;
`

const Pill = styled.div<{ kind: 'join' | 'leave' }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(22, 24, 32, 0.85);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  color: #e9ecf3;
  font-family: Arial, sans-serif;
  font-size: 13px;
  font-weight: 600;
  animation: presence-in 0.25s ease;
  svg {
    color: ${(p) => (p.kind === 'join' ? '#2bac76' : '#e8a33d')};
    font-size: 17px;
  }
  b {
    color: #fff;
  }
  @keyframes presence-in {
    from {
      opacity: 0;
      transform: translateY(-8px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
`

export default function PresenceToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  // dedup: a session that's currently present (PLAYER_JOINED can fire twice)
  const present = useRef<Set<string>>(new Set())

  useEffect(() => {
    const add = (name: string, kind: 'join' | 'leave') => {
      const id = nextId.current++
      setToasts((t) => [...t, { id, name: name || 'Someone', kind }])
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500)
    }

    const onJoin = (player: any, key: string) => {
      if (present.current.has(key)) return
      present.current.add(key)
      add(player?.name, 'join')
    }
    const onLeave = (key: string, name: string) => {
      present.current.delete(key)
      add(name, 'leave')
    }

    phaserEvents.on(Event.PLAYER_JOINED, onJoin)
    phaserEvents.on(Event.PLAYER_LEFT, onLeave)
    return () => {
      phaserEvents.off(Event.PLAYER_JOINED, onJoin)
      phaserEvents.off(Event.PLAYER_LEFT, onLeave)
    }
  }, [])

  return (
    <Wrap>
      {toasts.map((t) => (
        <Pill key={t.id} kind={t.kind}>
          {t.kind === 'join' ? <LoginIcon /> : <LogoutIcon />}
          <span>
            <b>{t.name}</b> {t.kind === 'join' ? 'joined the office' : 'left the office'}
          </span>
        </Pill>
      ))}
    </Wrap>
  )
}
