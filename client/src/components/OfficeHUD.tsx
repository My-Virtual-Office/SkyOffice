import React, { useEffect, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import styled from 'styled-components'
import HomeIcon from '@mui/icons-material/Home'
import EmojiEmotionsIcon from '@mui/icons-material/EmojiEmotions'
import CheckIcon from '@mui/icons-material/Check'

import { API_BASE_URL, TOKEN, WORKSPACE_ID, getMyDesk, MyDesk } from '../services/Api'
import { phaserEvents, Event } from '../events/EventCenter'
import LayoutEditor from './LayoutEditor'

const STATUS_OPTIONS = [
  { key: 'ACTIVE', label: 'Active', color: '#2bac76' },
  { key: 'AWAY', label: 'Away', color: '#e8a33d' },
  { key: 'DO_NOT_DISTURB', label: 'Do not disturb', color: '#e01e5a' },
  { key: 'FOCUS_MODE', label: 'Focused', color: '#8b5cf6' },
]
const colorOf = (s?: string) => STATUS_OPTIONS.find((o) => o.key === s)?.color || '#2bac76'
const labelOf = (s?: string) => STATUS_OPTIONS.find((o) => o.key === s)?.label || 'Active'

const Bar = styled.div`
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 14px;
  background: rgba(22, 24, 32, 0.72);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
  z-index: 40;
  font-family: 'Font_Pixel', Arial, sans-serif;
`

const DeskBtn = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  border: none;
  cursor: pointer;
  padding: 7px 11px;
  border-radius: 9px;
  color: #fff;
  font-weight: 700;
  font-size: 12px;
  white-space: nowrap;
  background: linear-gradient(135deg, #5b8def 0%, #7c5cf0 100%);
  box-shadow: 0 4px 14px rgba(92, 92, 240, 0.4);
  transition: transform 0.12s ease, filter 0.12s ease;
  &:hover {
    transform: translateY(-1px);
    filter: brightness(1.07);
  }
  &:active {
    transform: translateY(0);
  }
`

const FloorGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 3px 6px 3px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
  .fl-lbl {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: #9aa0a6;
    margin-right: 3px;
  }
  button {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    border: none;
    background: transparent;
    color: #c3c7d1;
    font-weight: 800;
    font-size: 13px;
    cursor: pointer;
  }
  button.on {
    background: linear-gradient(135deg, #5b8def, #7c5cf0);
    color: #fff;
  }
`

const StatusBtn = styled.button<{ dot: string }>`
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  cursor: pointer;
  padding: 7px 11px;
  border-radius: 9px;
  color: #e9ecf3;
  font-weight: 600;
  font-size: 12px;
  white-space: nowrap;
  background: rgba(255, 255, 255, 0.05);
  transition: background 0.12s ease;
  &:hover {
    background: rgba(255, 255, 255, 0.1);
  }
  &::before {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${(p) => p.dot};
  }
`

const Pop = styled.div`
  position: absolute;
  top: 60px;
  right: 0;
  width: 260px;
  background: rgba(26, 28, 38, 0.97);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 12px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
  padding: 10px;
`

const PopTitle = styled.div`
  font-size: 11px;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #9aa0a6;
  padding: 4px 6px 8px;
  font-weight: 700;
`

const CustomRow = styled.div`
  display: flex;
  gap: 6px;
  align-items: center;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 8px;
  padding: 4px 6px;
  margin-bottom: 8px;
  input {
    background: transparent;
    border: none;
    outline: none;
    color: #fff;
    font-size: 13px;
  }
  .emoji {
    width: 30px;
    text-align: center;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  button {
    background: #5b8def;
    border: none;
    border-radius: 6px;
    color: #fff;
    cursor: pointer;
    display: flex;
    padding: 4px;
  }
`

const Opt = styled.button<{ active: boolean }>`
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  border: none;
  cursor: pointer;
  padding: 8px 8px;
  border-radius: 8px;
  color: #e9ecf3;
  font-size: 13px;
  text-align: left;
  background: ${(p) => (p.active ? 'rgba(255,255,255,0.08)' : 'transparent')};
  &:hover {
    background: rgba(255, 255, 255, 0.08);
  }
  .dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
  }
  .lbl {
    flex: 1;
  }
`

// Grab the running Phaser game scene so React can drive in-world actions.
function gameScene(): any {
  const game = (window as any).game
  return game?.scene?.getScene?.('game')
}

export default function OfficeHUD() {
  const [desk, setDesk] = useState<MyDesk | null>(null)
  const [open, setOpen] = useState(false)
  const [emoji, setEmoji] = useState('')
  const [text, setText] = useState('')
  const [presenting, setPresenting] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const popRef = useRef<HTMLDivElement>(null)
  const isAdmin = desk?.role === 'ADMIN' || desk?.role === 'OWNER'

  useEffect(() => {
    if (!WORKSPACE_ID) return
    getMyDesk(WORKSPACE_ID)
      .then((d) => {
        setDesk(d)
        setEmoji(d.statusEmoji || '')
        setText(d.statusCustomText || '')
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    const onSpotlight = (sessionId: string) => {
      const mine = sessionId && sessionId === gameScene()?.network?.mySessionId
      setPresenting(!!mine)
    }
    phaserEvents.on(Event.SPOTLIGHT_CHANGED, onSpotlight)
    return () => {
      phaserEvents.off(Event.SPOTLIGHT_CHANGED, onSpotlight)
    }
  }, [])

  const togglePresent = () => gameScene()?.network?.setSpotlight(!presenting)

  // Floor switcher (stairs in-world also change this via FLOOR_CHANGED).
  const [floor, setFloor] = useState(1)
  useEffect(() => {
    const onFloor = (n: number) => setFloor(n)
    phaserEvents.on(Event.FLOOR_CHANGED, onFloor)
    return () => {
      phaserEvents.off(Event.FLOOR_CHANGED, onFloor)
    }
  }, [])
  const goFloor = (n: number) => { gameScene()?.changeFloor?.(n); setFloor(n) }

  // The room I'm standing in — used to gate "Present" to presentation-capable rooms only.
  const [presentRoom, setPresentRoom] = useState(false)
  useEffect(() => {
    const onRoom = (room: any) => setPresentRoom(!!room?.present)
    phaserEvents.on(Event.ROOM_CHANGED, onRoom)
    return () => { phaserEvents.off(Event.ROOM_CHANGED, onRoom) }
  }, [])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const goToDesk = () => gameScene()?.goToMyDesk?.()
  const claimDeskHere = () => gameScene()?.claimMyDesk?.()

  const apply = async (status: string, useCustom: boolean) => {
    const em = useCustom ? emoji : ''
    const tx = useCustom ? text : ''
    const scene = gameScene()
    // Live update: own avatar + broadcast to everyone in the room.
    scene?.myPlayer?.setStatusColor?.(status)
    scene?.myPlayer?.setCustomStatus?.(em, tx)
    scene?.network?.updateStatus?.(status, em, tx)
    setDesk((d) => (d ? { ...d, status, statusEmoji: em, statusCustomText: tx } : d))
    setOpen(false)
    // Persist to the desk so the web app + future joins reflect it.
    if (desk?.id && WORKSPACE_ID) {
      try {
        await fetch(`${API_BASE_URL}/api/workspace/${WORKSPACE_ID}/desks/${desk.id}/status`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, statusEmoji: em || null, statusCustomText: tx || null }),
        })
      } catch {
        /* best-effort */
      }
    }
  }

  return (
    <Bar>
      <FloorGroup>
        <span className="fl-lbl">Floor</span>
        {[1, 2, 3].map((n) => (
          <button key={n} className={floor === n ? 'on' : ''} onClick={() => goFloor(n)} title={`Go to floor ${n}`}>
            {n}
          </button>
        ))}
      </FloorGroup>

      <DeskBtn onClick={goToDesk} title="Move your character to your desk">
        <HomeIcon style={{ fontSize: 18 }} /> Go to my desk
      </DeskBtn>

      {/* Claiming a desk only makes sense on the office floor. */}
      {floor === 3 && (
        <StatusBtn dot="#7c5cf0" onClick={claimDeskHere} title="Reserve your current spot as your desk">
          📌 Claim desk here
        </StatusBtn>
      )}

      {/* Present is only available inside a presentation-capable room (a screen/whiteboard). */}
      {(presentRoom || presenting) && (
        <StatusBtn
          dot={presenting ? '#e01e5a' : '#9aa0a6'}
          onClick={togglePresent}
          title="Broadcast yourself to everyone in this room"
        >
          {presenting ? '⏹ Stop presenting' : '🔴 Present'}
        </StatusBtn>
      )}

      {isAdmin && (
        <StatusBtn
          dot="#ffd24a"
          onClick={() => setEditorOpen((o) => !o)}
          title="Add, move, and rename rooms (admins only)"
        >
          🛠 Edit rooms
        </StatusBtn>
      )}

      {editorOpen &&
        ReactDOM.createPortal(
          <LayoutEditor onClose={() => setEditorOpen(false)} />,
          document.body
        )}

      <div style={{ position: 'relative' }} ref={popRef}>
        <StatusBtn dot={colorOf(desk?.status)} onClick={() => setOpen((o) => !o)}>
          <EmojiEmotionsIcon style={{ fontSize: 16 }} />
          {desk?.statusCustomText
            ? `${desk.statusEmoji || ''} ${desk.statusCustomText}`.trim()
            : labelOf(desk?.status)}
        </StatusBtn>

        {open && (
          <Pop>
            <PopTitle>Set a status</PopTitle>
            <CustomRow>
              <input
                className="emoji"
                value={emoji}
                maxLength={2}
                placeholder="😀"
                onChange={(e) => setEmoji(e.target.value)}
              />
              <input
                className="text"
                value={text}
                maxLength={120}
                placeholder="What's your status?"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && text.trim() && apply('CUSTOM', true)}
              />
              <button title="Set" onClick={() => text.trim() && apply('CUSTOM', true)}>
                <CheckIcon style={{ fontSize: 16 }} />
              </button>
            </CustomRow>
            {STATUS_OPTIONS.map((o) => (
              <Opt
                key={o.key}
                active={desk?.status === o.key && !desk?.statusCustomText}
                onClick={() => apply(o.key, false)}
              >
                <span className="dot" style={{ background: o.color }} />
                <span className="lbl">{o.label}</span>
                {desk?.status === o.key && !desk?.statusCustomText && (
                  <CheckIcon style={{ fontSize: 16, color: '#5b8def' }} />
                )}
              </Opt>
            ))}
          </Pop>
        )}
      </div>
    </Bar>
  )
}
