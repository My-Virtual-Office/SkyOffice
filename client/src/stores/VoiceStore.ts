import { createSlice, PayloadAction } from '@reduxjs/toolkit'
import { ICameraVideoTrack } from 'agora-rtc-sdk-ng'
import { PeerVideo } from '../services/AgoraVoice'

/**
 * Who this avatar currently shares a proximity/zone voice channel with.
 *
 * The tracks themselves are non-serialisable Agora objects; the store already disables redux's
 * serializable check for MediaStreams in ComputerStore, so keeping handles here is consistent.
 */
export const voiceSlice = createSlice({
  name: 'voice',
  initialState: {
    channel: null as string | null,
    peers: new Array<PeerVideo>(),
    localVideo: undefined as ICameraVideoTrack | undefined,
    micMuted: false,
    cameraOff: false,
  },
  reducers: {
    setVoiceChannel: (state, action: PayloadAction<string | null>) => {
      state.channel = action.payload
      if (!action.payload) state.peers = []
    },
    setVoicePeers: (state, action: PayloadAction<PeerVideo[]>) => {
      state.peers = action.payload
    },
    setLocalVideo: (state, action: PayloadAction<ICameraVideoTrack | undefined>) => {
      state.localVideo = action.payload
    },
    setMicMuted: (state, action: PayloadAction<boolean>) => {
      state.micMuted = action.payload
    },
    setCameraOff: (state, action: PayloadAction<boolean>) => {
      state.cameraOff = action.payload
    },
  },
})

export const { setVoiceChannel, setVoicePeers, setLocalVideo, setMicMuted, setCameraOff } =
  voiceSlice.actions

export default voiceSlice.reducer
