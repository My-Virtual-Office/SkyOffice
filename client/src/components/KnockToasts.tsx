import React, { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import MeetingRoomIcon from '@mui/icons-material/MeetingRoom'

import { phaserEvents, Event } from '../events/EventCenter'
import { gameScene } from '../utils/scene'

interface Knock {
  id: number
  fromId: string
  fromName: string
  zoneName: string
}

const Wrap = styled.div`
  position: absolute;
  top: 108px;
  right: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  z-index: 47;
`

const Card = styled.div`
  width: 260px;
  padding: 12px 14px;
  border-radius: 12px;
  background: rgba(26, 28, 38, 0.96);
  border: 1px solid rgba(139, 92, 246, 0.5);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.5);
  color: #e9ecf3;
  font-family: Arial, sans-serif;
  animation: knock-in 0.25s ease;
  .title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 13.5px;
    svg {
      color: #8b5cf6;
      font-size: 18px;
    }
  }
  .sub {
    margin: 4px 0 10px;
    font-size: 12.5px;
    color: #b6bcc8;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  button {
    flex: 1;
    border: none;
    cursor: pointer;
    border-radius: 8px;
    padding: 7px 0;
    font-weight: 700;
    font-size: 12.5px;
  }
  .admit {
    background: #2bac76;
    color: #fff;
    &:hover {
      filter: brightness(1.08);
    }
  }
  .decline {
    background: rgba(255, 255, 255, 0.08);
    color: #e9ecf3;
    &:hover {
      background: rgba(255, 255, 255, 0.14);
    }
  }
  @keyframes knock-in {
    from {
      opacity: 0;
      transform: translateX(12px);
    }
    to {
      opacity: 1;
      transform: translateX(0);
    }
  }
`

export default function KnockToasts() {
  const [knocks, setKnocks] = useState<Knock[]>([])
  const nextId = useRef(1)

  useEffect(() => {
    const onKnock = (fromId: string, fromName: string, zoneName: string) => {
      const id = nextId.current++
      setKnocks((k) => [...k, { id, fromId, fromName: fromName || 'Someone', zoneName }])
      // auto-dismiss after 20s if unanswered
      setTimeout(() => setKnocks((k) => k.filter((x) => x.id !== id)), 20000)
    }
    phaserEvents.on(Event.KNOCK_REQUEST, onKnock)
    return () => {
      phaserEvents.off(Event.KNOCK_REQUEST, onKnock)
    }
  }, [])

  const respond = (k: Knock, accepted: boolean) => {
    gameScene()?.network?.respondKnock(k.fromId, k.zoneName, accepted)
    setKnocks((list) => list.filter((x) => x.id !== k.id))
  }

  return (
    <Wrap>
      {knocks.map((k) => (
        <Card key={k.id}>
          <div className="title">
            <MeetingRoomIcon /> {k.fromName} is knocking
          </div>
          <div className="sub">Wants to enter {k.zoneName}</div>
          <div className="row">
            <button className="admit" onClick={() => respond(k, true)}>
              Admit
            </button>
            <button className="decline" onClick={() => respond(k, false)}>
              Decline
            </button>
          </div>
        </Card>
      ))}
    </Wrap>
  )
}
