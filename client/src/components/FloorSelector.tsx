import React, { useEffect, useState } from 'react'
import styled from 'styled-components'
import LayersIcon from '@mui/icons-material/Layers'

import { gameScene } from '../utils/scene'
import { phaserEvents, Event } from '../events/EventCenter'

const FLOORS = [1, 2, 3]

const Wrap = styled.div`
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 41;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 12px;
  background: rgba(22, 24, 32, 0.72);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  font-family: Arial, sans-serif;
  color: #c3c7d1;
  .lbl {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    padding-left: 4px;
  }
`

const FloorBtn = styled.button<{ active: boolean }>`
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: 1px solid ${(p) => (p.active ? '#5b8def' : 'rgba(255,255,255,0.12)')};
  background: ${(p) => (p.active ? 'linear-gradient(135deg,#5b8def,#7c5cf0)' : 'transparent')};
  color: ${(p) => (p.active ? '#fff' : '#c3c7d1')};
  font-weight: 800;
  font-size: 13px;
  cursor: pointer;
  transition: transform 0.1s;
  &:hover {
    transform: translateY(-1px);
  }
`

export default function FloorSelector() {
  const [floor, setFloor] = useState(1)
  // Stairs (in-world) also change the floor — keep the selector in sync.
  useEffect(() => {
    const onFloor = (n: number) => setFloor(n)
    phaserEvents.on(Event.FLOOR_CHANGED, onFloor)
    return () => {
      phaserEvents.off(Event.FLOOR_CHANGED, onFloor)
    }
  }, [])
  const go = (n: number) => {
    gameScene()?.changeFloor?.(n)
    setFloor(n)
  }
  return (
    <Wrap>
      <span className="lbl">
        <LayersIcon style={{ fontSize: 15 }} /> Floor
      </span>
      {FLOORS.map((n) => (
        <FloorBtn key={n} active={floor === n} onClick={() => go(n)} title={`Go to floor ${n}`}>
          {n}
        </FloorBtn>
      ))}
    </Wrap>
  )
}
