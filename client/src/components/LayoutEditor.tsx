import React, { useEffect, useState } from 'react'
import styled from 'styled-components'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'

import { phaserEvents, Event } from '../events/EventCenter'
import { gameScene } from '../utils/scene'
import { saveZones, WORKSPACE_ID, ZoneEdit } from '../services/Api'

interface Zone {
  name: string
  type: string
  x: number
  y: number
  w: number
  h: number
}

const TYPES = [
  { key: 'MEETING_ROOM', label: '📊 Meeting Room' },
  { key: 'TEAM', label: '🤝 Collaboration' },
  { key: 'SOCIAL', label: '☕ Lounge' },
  { key: 'FOCUS_AREA', label: '🔒 Focus Room (knock)' },
  { key: 'OPEN', label: 'Open Area' },
]

// Pre-defined room templates you drop into the office (game-builder style).
const TEMPLATES = [
  { label: 'Meeting Room', type: 'MEETING_ROOM', w: 260, h: 180, icon: '📊', color: '#5b8def' },
  { label: 'Collaboration', type: 'TEAM', w: 300, h: 220, icon: '🤝', color: '#2bac76' },
  { label: 'Lounge', type: 'SOCIAL', w: 240, h: 160, icon: '☕', color: '#e8a33d' },
  { label: 'Focus Room', type: 'FOCUS_AREA', w: 150, h: 150, icon: '🔒', color: '#8b5cf6' },
  { label: 'Phone Booth', type: 'FOCUS_AREA', w: 96, h: 96, icon: '📞', color: '#8b5cf6' },
  { label: 'Open Space', type: 'OPEN', w: 360, h: 260, icon: '🗺️', color: '#8b93a7' },
]

const Panel = styled.div`
  position: absolute;
  top: 0;
  right: 0;
  height: 100%;
  width: 340px;
  background: rgba(20, 22, 30, 0.97);
  backdrop-filter: blur(12px);
  border-left: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: -12px 0 40px rgba(0, 0, 0, 0.5);
  z-index: 60;
  display: flex;
  flex-direction: column;
  font-family: Arial, sans-serif;
  color: #e9ecf3;
`

const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  h3 {
    margin: 0;
    font-size: 15px;
  }
  .sub {
    font-size: 11.5px;
    color: #9aa0a6;
    margin-top: 2px;
  }
  button {
    background: transparent;
    border: none;
    color: #9aa0a6;
    cursor: pointer;
    display: flex;
    &:hover {
      color: #fff;
    }
  }
`

const List = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
`

const Card = styled.div`
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  padding: 10px;
  background: rgba(255, 255, 255, 0.03);
  .row {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-bottom: 6px;
  }
  input,
  select {
    background: rgba(0, 0, 0, 0.25);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 6px;
    color: #fff;
    font-size: 12.5px;
    padding: 6px 8px;
    outline: none;
    &:focus {
      border-color: #5b8def;
    }
  }
  input.name {
    flex: 1;
  }
  select {
    flex: 1;
  }
  input.num {
    width: 100%;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr 1fr;
    gap: 5px;
  }
  .lbl {
    font-size: 10px;
    color: #9aa0a6;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    margin-bottom: 2px;
  }
  .del {
    background: transparent;
    border: none;
    color: #e0648a;
    cursor: pointer;
    display: flex;
    padding: 3px;
    &:hover {
      color: #ff5c85;
    }
  }
`

const Foot = styled.div`
  padding: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 8px;
  .palette-head {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: #9aa0a6;
  }
  .palette {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 7px;
  }
  .tpl {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 9px 6px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-top: 3px solid var(--c);
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.03);
    color: #e9ecf3;
    cursor: pointer;
    transition: transform 0.1s, background 0.12s, box-shadow 0.12s;
  }
  .tpl:hover {
    background: rgba(255, 255, 255, 0.08);
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
  }
  .tpl-icon {
    font-size: 20px;
    line-height: 1;
  }
  .tpl-name {
    font-size: 11.5px;
    font-weight: 700;
    text-align: center;
  }
  .tpl-size {
    font-size: 10px;
    color: #9aa0a6;
  }
  .actions {
    display: flex;
    gap: 8px;
  }
  .actions button {
    flex: 1;
    padding: 10px;
    border: none;
    border-radius: 9px;
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  .save {
    background: linear-gradient(135deg, #5b8def, #7c5cf0);
    color: #fff;
    &:disabled {
      opacity: 0.6;
      cursor: default;
    }
  }
  .cancel {
    background: rgba(255, 255, 255, 0.07);
    color: #e9ecf3;
  }
`

export default function LayoutEditor({ onClose }: { onClose: () => void }) {
  const [zones, setZones] = useState<Zone[]>([])
  const [saving, setSaving] = useState(false)
  const [floor, setFloor] = useState<number>(() => gameScene()?.currentFloor?.() ?? 1)

  // Enter edit mode + load current rooms on open; leave edit mode on close.
  // Editing follows the floor you're on — each floor has its own layout.
  useEffect(() => {
    const scene = gameScene()
    scene?.setEditMode?.(true)
    setZones(scene?.getZones?.() || [])
    setFloor(scene?.currentFloor?.() ?? 1)
    const onDrag = (updated: Zone[]) => setZones(updated) // Phaser drag → sync the form
    const onFloor = (n: number) => { setFloor(n); setZones(gameScene()?.getZones?.() || []) }
    phaserEvents.on(Event.ZONES_EDITED, onDrag)
    phaserEvents.on(Event.FLOOR_CHANGED, onFloor)
    return () => {
      phaserEvents.off(Event.ZONES_EDITED, onDrag)
      phaserEvents.off(Event.FLOOR_CHANGED, onFloor)
      gameScene()?.setEditMode?.(false)
    }
  }, [])

  // Any form change repaints the office live.
  const apply = (next: Zone[]) => {
    setZones(next)
    gameScene()?.setZones?.(next)
  }

  const patch = (i: number, field: keyof Zone, value: string | number) => {
    const next = zones.map((z, idx) => (idx === i ? { ...z, [field]: value } : z))
    apply(next)
  }

  const addTemplate = (t: { label: string; type: string; w: number; h: number }) => {
    const p = gameScene()?.newRoomSpot?.(zones.length) || { x: 520, y: 380 }
    apply([...zones, { name: t.label, type: t.type, x: p.x, y: p.y, w: t.w, h: t.h }])
  }

  const removeZone = (i: number) => apply(zones.filter((_, idx) => idx !== i))

  const save = async () => {
    setSaving(true)
    try {
      if (floor === 1) {
        // Ground floor is shared across everyone — persist it to the backend.
        const payload: ZoneEdit[] = zones.map((z) => ({
          type: z.type,
          name: z.name,
          x: z.x,
          y: z.y,
          width: z.w,
          height: z.h,
        }))
        await saveZones(WORKSPACE_ID, payload)
      } else {
        // Upper floors persist locally per floor (already stored on drag/apply); ensure the latest.
        gameScene()?.setZones?.(zones)
      }
      gameScene()?.setEditMode?.(false)
      onClose()
    } catch (e: any) {
      setSaving(false)
      const status = e?.status
      // eslint-disable-next-line no-alert
      alert(
        status === 403
          ? 'Only workspace admins/owners can save the office layout.'
          : `Could not save the layout${status ? ` (HTTP ${status})` : ''}. Please try again.`,
      )
    }
  }

  const num = (i: number, field: keyof Zone) => (e: React.ChangeEvent<HTMLInputElement>) =>
    patch(i, field, Math.max(0, Math.round(Number(e.target.value) || 0)))

  return (
    <Panel>
      <Head>
        <div>
          <h3>Edit rooms · Floor {floor}</h3>
          <div className="sub">
            {floor === 1
              ? 'Ground floor · shared with everyone'
              : `Floor ${floor} · this floor's own layout`} · admins only
          </div>
        </div>
        <button onClick={onClose} title="Close">
          <CloseIcon />
        </button>
      </Head>

      <List>
        {zones.map((z, i) => (
          <Card key={i}>
            <div className="row">
              <input
                className="name"
                value={z.name}
                onChange={(e) => patch(i, 'name', e.target.value)}
                placeholder="Room name"
              />
              <button className="del" onClick={() => removeZone(i)} title="Delete room">
                <DeleteOutlineIcon style={{ fontSize: 18 }} />
              </button>
            </div>
            <div className="row">
              <select value={z.type} onChange={(e) => patch(i, 'type', e.target.value)}>
                {TYPES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid">
              <div>
                <div className="lbl">X</div>
                <input className="num" type="number" value={z.x} onChange={num(i, 'x')} />
              </div>
              <div>
                <div className="lbl">Y</div>
                <input className="num" type="number" value={z.y} onChange={num(i, 'y')} />
              </div>
              <div>
                <div className="lbl">W</div>
                <input className="num" type="number" value={z.w} onChange={num(i, 'w')} />
              </div>
              <div>
                <div className="lbl">H</div>
                <input className="num" type="number" value={z.h} onChange={num(i, 'h')} />
              </div>
            </div>
          </Card>
        ))}
      </List>

      <Foot>
        <div className="palette-head">Add a room — click a template, then drag it</div>
        <div className="palette">
          {TEMPLATES.map((t) => (
            <button
              key={t.label}
              className="tpl"
              style={{ ['--c' as any]: t.color }}
              onClick={() => addTemplate(t)}
              title={`Add a ${t.label}`}
            >
              <span className="tpl-icon">{t.icon}</span>
              <span className="tpl-name">{t.label}</span>
              <span className="tpl-size">{t.w}×{t.h}</span>
            </button>
          ))}
        </div>
        <div className="actions">
          <button className="cancel" onClick={onClose}>
            Cancel
          </button>
          <button className="save" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save layout'}
          </button>
        </div>
      </Foot>
    </Panel>
  )
}
