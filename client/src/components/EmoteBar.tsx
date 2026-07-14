import React from 'react'
import styled from 'styled-components'

import { gameScene } from '../utils/scene'

const EMOTES = ['👋', '🎉', '👍', '❤️', '😂', '🤔', '🔥', '☕']

const Bar = styled.div`
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 4px;
  padding: 6px 8px;
  border-radius: 14px;
  background: rgba(22, 24, 32, 0.72);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  z-index: 39;

  @media (max-width: 650px) {
    display: none;
  }
`

const EmoteBtn = styled.button`
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 9px;
  background: transparent;
  font-size: 19px;
  cursor: pointer;
  transition: transform 0.1s ease, background 0.1s ease;
  &:hover {
    background: rgba(255, 255, 255, 0.1);
    transform: translateY(-2px) scale(1.15);
  }
`

export default function EmoteBar() {
  const react = (emoji: string) => {
    const scene = gameScene()
    if (!scene) return
    scene.myPlayer?.showEmote(emoji) // instant local feedback
    scene.network?.sendReaction(emoji) // broadcast to everyone else
  }

  return (
    <Bar>
      {EMOTES.map((e) => (
        <EmoteBtn key={e} onClick={() => react(e)} title="React">
          {e}
        </EmoteBtn>
      ))}
    </Bar>
  )
}
