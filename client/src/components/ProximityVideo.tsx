import React, { useEffect, useRef } from 'react'
import styled from 'styled-components'
import { useAppSelector } from '../hooks'
import { PeerVideo } from '../services/AgoraVoice'
import { ICameraVideoTrack } from 'agora-rtc-sdk-ng'

/**
 * Webcams of the avatars you are currently standing near.
 *
 * Membership is not decided here — room-service works out who shares your proximity channel and
 * VoiceService reconciles Agora to it, so tiles appear and vanish purely as a consequence of
 * walking around.
 */
const Wrapper = styled.div`
  position: fixed;
  top: 16px;
  right: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 5;
  pointer-events: none;
`

const Tile = styled.div`
  width: 168px;
  height: 126px;
  border-radius: 10px;
  overflow: hidden;
  background: #1a1a2e;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
  border: 2px solid rgba(255, 255, 255, 0.18);
  position: relative;

  /* Agora injects its own <video> child; make it fill the tile. */
  video {
    width: 100% !important;
    height: 100% !important;
    object-fit: cover;
  }
`

const SelfTile = styled(Tile)`
  border-color: rgba(46, 182, 125, 0.9);
`

const Label = styled.span`
  position: absolute;
  left: 6px;
  bottom: 5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
`

function PeerTile({ peer }: { peer: PeerVideo }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current) peer.play(ref.current)
    return () => peer.stop()
  }, [peer])
  return (
    <Tile ref={ref}>
      <Label>{`User ${peer.uid}`}</Label>
    </Tile>
  )
}

function LocalTile({ track }: { track: ICameraVideoTrack }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (ref.current) track.play(ref.current)
    return () => track.stop()
  }, [track])
  return (
    <SelfTile ref={ref}>
      <Label>You</Label>
    </SelfTile>
  )
}

export default function ProximityVideo() {
  const channel = useAppSelector((state) => state.voice.channel)
  const peers = useAppSelector((state) => state.voice.peers)
  const localVideo = useAppSelector((state) => state.voice.localVideo)

  // Nothing to show when standing alone — no channel means no one is in range.
  if (!channel) return null

  return (
    <Wrapper>
      {localVideo && <LocalTile track={localVideo} />}
      {peers.map((peer) => (
        <PeerTile key={peer.uid} peer={peer} />
      ))}
    </Wrapper>
  )
}
