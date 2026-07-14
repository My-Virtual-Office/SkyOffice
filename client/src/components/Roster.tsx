import React, { useState } from 'react'
import styled from 'styled-components'
import PeopleAltIcon from '@mui/icons-material/PeopleAlt'
import MyLocationIcon from '@mui/icons-material/MyLocation'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'

import { useAppSelector } from '../hooks'
import { gameScene } from '../utils/scene'

const Panel = styled.div`
  position: absolute;
  top: 16px;
  right: 16px;
  width: 220px;
  background: rgba(22, 24, 32, 0.72);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 12px;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
  z-index: 39;
  overflow: hidden;
  font-family: Arial, sans-serif;
`

const Header = styled.button`
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: transparent;
  border: none;
  color: #e9ecf3;
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  .count {
    margin-left: auto;
    background: #2bac76;
    color: #fff;
    border-radius: 10px;
    padding: 1px 8px;
    font-size: 11px;
  }
  svg.chev {
    color: #9aa0a6;
  }
`

const List = styled.div`
  max-height: 320px;
  overflow-y: auto;
  padding: 4px 6px 8px;
`

const Row = styled.div`
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 6px;
  border-radius: 8px;
  color: #d7dae2;
  font-size: 13px;
  &:hover {
    background: rgba(255, 255, 255, 0.06);
  }
  .avatar {
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: #5b8def;
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .name {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .me {
    color: #9aa0a6;
    font-size: 11px;
  }
  button.locate {
    background: transparent;
    border: none;
    color: #7c9cff;
    cursor: pointer;
    display: flex;
    padding: 3px;
    border-radius: 6px;
  }
  button.locate:hover {
    background: rgba(124, 156, 255, 0.16);
  }
`

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?'

export default function Roster() {
  const [open, setOpen] = useState(true)
  const playerNameMap = useAppSelector((s) => s.user.playerNameMap)
  const mySessionId = useAppSelector((s) => s.user.sessionId)

  const people = Array.from(playerNameMap.entries()).map(([id, name]) => ({ id, name }))

  return (
    <Panel>
      <Header onClick={() => setOpen((o) => !o)}>
        <PeopleAltIcon style={{ fontSize: 17 }} />
        In the office
        <span className="count">{people.length}</span>
        {open ? (
          <ExpandLessIcon className="chev" style={{ fontSize: 18 }} />
        ) : (
          <ExpandMoreIcon className="chev" style={{ fontSize: 18 }} />
        )}
      </Header>
      {open && (
        <List>
          {people.length === 0 && (
            <Row>
              <span className="name" style={{ color: '#9aa0a6' }}>
                Just you so far…
              </span>
            </Row>
          )}
          {people.map((p) => {
            const isMe = p.id === mySessionId
            return (
              <Row key={p.id}>
                <span className="avatar">{initials(p.name)}</span>
                <span className="name">{p.name}</span>
                {isMe ? (
                  <span className="me">you</span>
                ) : (
                  <button
                    className="locate"
                    title={`Go to ${p.name}`}
                    onClick={() => gameScene()?.goToPlayer(p.id)}
                  >
                    <MyLocationIcon style={{ fontSize: 16 }} />
                  </button>
                )}
              </Row>
            )
          })}
        </List>
      )}
    </Panel>
  )
}
