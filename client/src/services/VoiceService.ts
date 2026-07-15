/**
 * Proximity/zone voice + video signaling (workspace-service/INTEGRATION.md §4.3).
 *
 * room-service computes voice groups from avatar positions and broadcasts VOICE_GROUP_CHANGED over
 * STOMP. This service subscribes to that feed and, whenever this user's assigned Agora channel
 * changes, swaps the {@link AgoraVoice} adapter over — so walking toward someone joins their ad-hoc
 * channel (you hear and see each other) and walking away drops you out.
 *
 * The broadcast deliberately carries no token: it goes to the whole workspace, and an Agora token
 * is uid-bound, so publishing one would let anyone join as that person. We instead ask
 * POST /api/rooms/voice-token for our own, which room-service only mints if it actually placed us
 * in that channel. The App ID comes back with it, so nothing Agora-related is baked into this build.
 */
import { Client } from '@stomp/stompjs'
import store from '../stores'
import { setVoiceChannel, setVoicePeers, setLocalVideo } from '../stores/VoiceStore'
import { API_BASE_URL, TOKEN } from './Api'
import AgoraVoice from './AgoraVoice'

// Connect to room-service on whatever host served this page, so voice signaling works from any LAN
// device (a baked-in ws://localhost:8086 would point a remote phone at itself). An explicit
// non-localhost VITE_ROOM_WS_URL still wins for a real deployment.
const configuredRoomWs = import.meta.env.VITE_ROOM_WS_URL as string | undefined
const ROOM_WS_URL =
  configuredRoomWs && !/localhost|127\.0\.0\.1/.test(configuredRoomWs)
    ? configuredRoomWs
    : `${window.location.protocol.replace('http', 'ws')}//${window.location.hostname}:8086`
const ROOM_WS_ENDPOINT = '/ws/rooms'

interface VoiceGroupChange {
  userId: number
  channel: string | null
  peers: number[]
}

interface VoiceToken {
  /** null/absent when the server says we belong in no channel right now. */
  agoraAppId?: string
  agoraChannelName?: string
  agoraToken?: string
  uid: number
}

export default class VoiceService {
  private client?: Client
  private agora = new AgoraVoice()
  private myUserId = 0
  private workspaceId = 0
  /** Serialises channel switches: positions arrive faster than a join completes. */
  private pending: Promise<void> = Promise.resolve()

  async connect(workspaceId: number, myUserId: number): Promise<void> {
    this.myUserId = myUserId
    this.workspaceId = workspaceId

    this.agora.onPeersChanged((peers) => store.dispatch(setVoicePeers(peers)))
    this.agora.onLocalVideoChanged((track) => store.dispatch(setLocalVideo(track)))

    const ticket = await this.fetchTicket()
    const client = new Client({
      brokerURL: `${ROOM_WS_URL}${ROOM_WS_ENDPOINT}?ticket=${encodeURIComponent(ticket)}`,
      reconnectDelay: 5000,
      // A ws-ticket is single-use, so every reconnect needs a fresh one.
      beforeConnect: async () => {
        const fresh = await this.fetchTicket()
        client.brokerURL = `${ROOM_WS_URL}${ROOM_WS_ENDPOINT}?ticket=${encodeURIComponent(fresh)}`
      },
      onConnect: () => {
        client.subscribe(`/topic/workspace/${workspaceId}/voice`, (frame) =>
          this.onVoiceEvent(frame.body)
        )
        // The feed only carries *changes*. If our group already formed before this subscription
        // existed (the common case for whoever walks up second, and for every reconnect), no event
        // is coming — ask where we are instead of waiting forever.
        this.pending = this.pending
          .then(() => this.resync())
          .catch((err) => console.error('voice resync failed', err))
      },
    })
    client.activate()
    this.client = client
  }

  disconnect(): void {
    this.client?.deactivate()
    this.agora.leave().catch(() => undefined)
    store.dispatch(setVoiceChannel(null))
  }

  setMicMuted(muted: boolean) {
    return this.agora.setMicMuted(muted)
  }

  setCameraOff(off: boolean) {
    return this.agora.setCameraOff(off)
  }

  private onVoiceEvent(body: string): void {
    let event: { action: string; payload: VoiceGroupChange[] }
    try {
      event = JSON.parse(body)
    } catch {
      return
    }
    if (event.action !== 'VOICE_GROUP_CHANGED' || !Array.isArray(event.payload)) return

    const mine = event.payload.find((change) => change.userId === this.myUserId)
    if (!mine) return // this user's channel did not change

    // Chain switches so two rapid position batches cannot interleave join/leave on one client.
    this.pending = this.pending
      .then(() => this.switchTo(mine.channel))
      .catch((err) => console.error('voice channel switch failed', err))
  }

  /** Ask the server which channel we are in right now, and reconcile to it. */
  private async resync(): Promise<void> {
    const creds = await this.fetchVoiceToken(null)
    await this.applyCreds(creds)
  }

  private async switchTo(channel: string | null): Promise<void> {
    if (!channel) {
      await this.agora.leave()
      store.dispatch(setVoiceChannel(null))
      return
    }
    await this.applyCreds(await this.fetchVoiceToken(channel))
  }

  private async applyCreds(creds: VoiceToken): Promise<void> {
    // No channel (or no App ID configured server-side) means: be in no call.
    if (!creds.agoraChannelName || !creds.agoraAppId) {
      await this.agora.leave()
      store.dispatch(setVoiceChannel(null))
      return
    }
    await this.agora.setChannel(
      creds.agoraAppId,
      creds.agoraChannelName,
      creds.agoraToken ?? null,
      creds.uid
    )
    store.dispatch(setVoiceChannel(creds.agoraChannelName))
  }

  /** channel === null asks "which channel am I in?"; the response may name none. */
  private async fetchVoiceToken(channel: string | null): Promise<VoiceToken> {
    const res = await fetch(`${API_BASE_URL}/api/rooms/voice-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ workspaceId: this.workspaceId, channel }),
    })
    if (!res.ok) throw new Error(`voice-token failed: HTTP ${res.status}`)
    return (await res.json()) as VoiceToken
  }

  private async fetchTicket(): Promise<string> {
    const res = await fetch(`${API_BASE_URL}/api/rooms/ws-ticket`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}` },
    })
    if (!res.ok) throw new Error(`room ws-ticket failed: HTTP ${res.status}`)
    return ((await res.json()) as { ticket: string }).ticket
  }
}
