/**
 * Agora media adapter for proximity/zone voice + video (workspace-service/INTEGRATION.md §4).
 *
 * room-service decides which Agora channel an avatar belongs in and signals it; this adapter only
 * reconciles to that decision — join/leave, publish mic + camera, subscribe to peers' audio and
 * video. Walking near someone puts you both in the same channel, so you hear and see each other;
 * walking away drops you out.
 *
 * The token is minted per-user by room-service and bound to the uid, so it must be passed through
 * unchanged: a secured-mode Agora project rejects a null token outright.
 */
import AgoraRTC, {
  IAgoraRTCClient,
  IAgoraRTCRemoteUser,
  ICameraVideoTrack,
  IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng'

AgoraRTC.setLogLevel(2) // warn + error only

export interface PeerVideo {
  uid: number
  play: (el: HTMLElement) => void
  stop: () => void
}

/** Called whenever the set of peers publishing video changes. */
type PeersChanged = (peers: PeerVideo[]) => void
type LocalVideoChanged = (track: ICameraVideoTrack | undefined) => void

export default class AgoraVoice {
  private client?: IAgoraRTCClient
  private micTrack?: IMicrophoneAudioTrack
  private camTrack?: ICameraVideoTrack
  private currentChannel: string | null = null
  private remotes = new Map<number, IAgoraRTCRemoteUser>()

  private onPeers: PeersChanged = () => undefined
  private onLocalVideo: LocalVideoChanged = () => undefined

  onPeersChanged(cb: PeersChanged) {
    this.onPeers = cb
  }

  onLocalVideoChanged(cb: LocalVideoChanged) {
    this.onLocalVideo = cb
  }

  /** Reconcile to the backend-assigned channel: no-op if unchanged, else leave then (re)join. */
  async setChannel(
    appId: string,
    channel: string | null,
    token: string | null,
    uid: number
  ): Promise<void> {
    if (channel === this.currentChannel) return
    await this.leave()
    if (!channel || !appId) return

    const client = AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' })

    client.on('user-published', async (user, mediaType) => {
      await client.subscribe(user, mediaType)
      if (mediaType === 'audio') user.audioTrack?.play()
      this.remotes.set(user.uid as number, user)
      this.emitPeers()
    })
    client.on('user-unpublished', (user, mediaType) => {
      if (mediaType === 'video') this.emitPeers()
    })
    client.on('user-left', (user) => {
      this.remotes.delete(user.uid as number)
      this.emitPeers()
    })

    // An empty token means room-service has no App Certificate configured (App-ID-only mode);
    // Agora wants null for that, not "".
    await client.join(appId, channel, token || null, uid)
    this.client = client
    this.currentChannel = channel

    // Publish whatever the device actually grants: a missing camera should not cost us audio.
    try {
      this.micTrack = await AgoraRTC.createMicrophoneAudioTrack()
      await client.publish([this.micTrack])
    } catch (err) {
      console.error('proximity voice: microphone unavailable', err)
    }
    try {
      this.camTrack = await AgoraRTC.createCameraVideoTrack()
      await client.publish([this.camTrack])
      this.onLocalVideo(this.camTrack)
    } catch (err) {
      console.error('proximity voice: camera unavailable', err)
    }
  }

  async leave(): Promise<void> {
    for (const track of [this.micTrack, this.camTrack]) {
      track?.stop()
      track?.close()
    }
    this.micTrack = undefined
    this.camTrack = undefined
    this.onLocalVideo(undefined)

    if (this.client) {
      await this.client.leave().catch(() => undefined)
      this.client.removeAllListeners()
      this.client = undefined
    }
    this.currentChannel = null
    this.remotes.clear()
    this.emitPeers()
  }

  setMicMuted(muted: boolean): Promise<void> {
    return this.micTrack ? this.micTrack.setMuted(muted) : Promise.resolve()
  }

  setCameraOff(off: boolean): Promise<void> {
    return this.camTrack ? this.camTrack.setMuted(off) : Promise.resolve()
  }

  private emitPeers(): void {
    const peers: PeerVideo[] = []
    for (const user of this.remotes.values()) {
      if (!user.videoTrack) continue
      peers.push({
        uid: user.uid as number,
        play: (el) => user.videoTrack?.play(el),
        stop: () => user.videoTrack?.stop(),
      })
    }
    this.onPeers(peers)
  }
}
