import React, { useEffect, useState } from 'react'
import styled from 'styled-components'

import { phaserEvents, Event } from '../events/EventCenter'
import { gameScene } from '../utils/scene'

interface RoomInfo {
  name: string
  type: string
  label: string
  knock: boolean
  needsKnock: boolean
  door?: string // OPEN | CLOSED | LOCKED
}

const Wrap = styled.div`
  position: absolute;
  bottom: 62px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 38;
  pointer-events: none;
`

const Pill = styled.div<{ locked: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 15px;
  border-radius: 999px;
  background: rgba(22, 24, 32, 0.82);
  backdrop-filter: blur(10px);
  border: 1px solid ${(p) => (p.locked ? 'rgba(139,92,246,0.6)' : 'rgba(255,255,255,0.1)')};
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  color: #e9ecf3;
  font-family: Arial, sans-serif;
  font-size: 13px;
  font-weight: 600;
  animation: room-in 0.25s ease;
  .kbd {
    font-family: 'Font_Pixel', monospace;
    font-size: 11px;
    background: rgba(255, 255, 255, 0.14);
    border-radius: 5px;
    padding: 2px 7px;
    color: #fff;
  }
  button {
    pointer-events: auto;
    border: none;
    cursor: pointer;
    border-radius: 999px;
    padding: 4px 12px;
    font-weight: 700;
    font-size: 12px;
    background: #8b5cf6;
    color: #fff;
    &:hover {
      filter: brightness(1.1);
    }
  }
  @keyframes room-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
`

export default function RoomBanner() {
  const [room, setRoom] = useState<RoomInfo | null>(null)

  useEffect(() => {
    const onChange = (info: RoomInfo | null) => setRoom(info)
    phaserEvents.on(Event.ROOM_CHANGED, onChange)
    return () => {
      phaserEvents.off(Event.ROOM_CHANGED, onChange)
    }
  }, [])

  if (!room) return null

  const doorTag =
    room.door === 'LOCKED' ? '🔒 Locked' : room.door === 'CLOSED' ? '🚪 Closed' : null

  return (
    <Wrap>
      <Pill locked={room.needsKnock}>
        <span>{room.label}</span>
        {doorTag && <span>· {doorTag}</span>}
        {room.needsKnock ? (
          <>
            <span>· occupied</span>
            <button onClick={() => gameScene()?.knockCurrentZone?.()}>Knock</button>
            <span className="kbd">K</span>
          </>
        ) : room.door === 'OPEN' || !room.door ? (
          room.knock ? <span>· you may enter</span> : null
        ) : (
          <span>· click the door to change</span>
        )}
      </Pill>
    </Wrap>
  )
}
