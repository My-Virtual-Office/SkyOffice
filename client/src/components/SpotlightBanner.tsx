import React, { useEffect, useState } from 'react'
import styled from 'styled-components'
import CampaignIcon from '@mui/icons-material/Campaign'
import CloseIcon from '@mui/icons-material/Close'

import { phaserEvents, Event } from '../events/EventCenter'
import { gameScene } from '../utils/scene'

const Banner = styled.div<{ mine: boolean }>`
  position: absolute;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 16px;
  border-radius: 999px;
  color: #fff;
  font-family: Arial, sans-serif;
  font-size: 14px;
  font-weight: 700;
  z-index: 46;
  background: ${(p) =>
    p.mine
      ? 'linear-gradient(135deg, #e01e5a 0%, #f2762e 100%)'
      : 'linear-gradient(135deg, #b3123f 0%, #d94f16 100%)'};
  box-shadow: 0 10px 30px rgba(224, 30, 90, 0.4);
  animation: spot-in 0.3s ease;
  .live {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.7);
    animation: pulse 1.4s infinite;
  }
  button {
    display: flex;
    align-items: center;
    gap: 5px;
    border: none;
    cursor: pointer;
    border-radius: 999px;
    padding: 5px 12px;
    font-weight: 700;
    font-size: 12.5px;
    background: rgba(255, 255, 255, 0.22);
    color: #fff;
    &:hover {
      background: rgba(255, 255, 255, 0.34);
    }
  }
  @keyframes spot-in {
    from {
      opacity: 0;
      transform: translate(-50%, -8px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  @keyframes pulse {
    0% {
      box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.6);
    }
    100% {
      box-shadow: 0 0 0 8px rgba(255, 255, 255, 0);
    }
  }
`

export default function SpotlightBanner() {
  const [name, setName] = useState('')
  const [mine, setMine] = useState(false)

  useEffect(() => {
    const onChange = (sessionId: string, presenterName: string) => {
      if (!sessionId) {
        setName('')
        setMine(false)
        return
      }
      const mySessionId = gameScene()?.network?.mySessionId
      setMine(sessionId === mySessionId)
      setName(presenterName || 'Someone')
    }
    phaserEvents.on(Event.SPOTLIGHT_CHANGED, onChange)
    return () => {
      phaserEvents.off(Event.SPOTLIGHT_CHANGED, onChange)
    }
  }, [])

  if (!name) return null

  return (
    <Banner mine={mine}>
      <span className="live" />
      <CampaignIcon style={{ fontSize: 18 }} />
      {mine ? (
        <>
          You're presenting to everyone
          <button onClick={() => gameScene()?.network?.setSpotlight(false)} title="Stop presenting">
            <CloseIcon style={{ fontSize: 15 }} /> Stop
          </button>
        </>
      ) : (
        <>
          <b>{name}</b> is presenting to everyone
          <button onClick={() => gameScene()?.goToSpotlight?.()} title="Jump to the presenter">
            Go to stage
          </button>
        </>
      )}
    </Banner>
  )
}
