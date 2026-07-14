import { Client, Room } from 'colyseus.js'
import { IComputer, IOfficeState, IPlayer, IWhiteboard } from '../../../types/IOfficeState'
import { Message } from '../../../types/Messages'
import { IRoomData, RoomType } from '../../../types/Rooms'
import { ItemType } from '../../../types/Items'
import WebRTC from '../web/WebRTC'
import { persistChatMessage } from './ChatService'
import { phaserEvents, Event } from '../events/EventCenter'
import store from '../stores'
import { setSessionId, setPlayerNameMap, removePlayerNameMap } from '../stores/UserStore'
import {
  setJoinedRoomData,
  setAvailableRooms,
  addAvailableRooms,
  removeAvailableRooms,
} from '../stores/RoomStore'
import {
  pushChatMessage,
  pushPlayerJoinedMessage,
  pushPlayerLeftMessage,
} from '../stores/ChatStore'
import { setWhiteboardUrls } from '../stores/WhiteboardStore'

export default class Network {
  private client: Client
  private room?: Room<IOfficeState>
  private lobby!: Room
  webRTC?: WebRTC

  mySessionId!: string

  constructor() {
    const protocol = window.location.protocol.replace('http', 'ws')
    // Target the Colyseus server on whatever host served this page, so the office works from any
    // device on the LAN (a baked-in ws://localhost:2567 would point a remote phone at itself). An
    // explicit non-localhost VITE_SERVER_URL still wins for a real deployment.
    const configuredServerUrl = import.meta.env.VITE_SERVER_URL as string | undefined
    const endpoint =
      configuredServerUrl && !/localhost|127\.0\.0\.1/.test(configuredServerUrl)
        ? configuredServerUrl
        : `${protocol}//${window.location.hostname}:2567`
    this.client = new Client(endpoint)
    // The fork drops the room picker and drops users straight into their workspace, so we do not
    // join Colyseus' LobbyRoom (the forked server only defines the WORKSPACE room — joining a
    // 'lobby' it never registers would just throw). joinWorkspace() is called from Bootstrap.

    phaserEvents.on(Event.MY_PLAYER_NAME_CHANGE, this.updatePlayerName, this)
    phaserEvents.on(Event.MY_PLAYER_TEXTURE_CHANGE, this.updatePlayer, this)
    phaserEvents.on(Event.PLAYER_DISCONNECTED, this.playerStreamDisconnect, this)
  }

  /**
   * method to join Colyseus' built-in LobbyRoom, which automatically notifies
   * connected clients whenever rooms with "realtime listing" have updates
   */
  async joinLobbyRoom() {
    this.lobby = await this.client.joinOrCreate(RoomType.LOBBY)

    this.lobby.onMessage('rooms', (rooms) => {
      store.dispatch(setAvailableRooms(rooms))
    })

    this.lobby.onMessage('+', ([roomId, room]) => {
      store.dispatch(addAvailableRooms({ roomId, room }))
    })

    this.lobby.onMessage('-', (roomId) => {
      store.dispatch(removeAvailableRooms(roomId))
    })
  }

  // method to join the public lobby
  async joinOrCreatePublic() {
    this.room = await this.client.joinOrCreate(RoomType.PUBLIC)
    this.initialize()
  }

  /**
   * Join this user's workspace room (INTEGRATION.md §1). The backend identity bridge runs in the
   * server's onAuth: the JWT is verified and the desk membership checked, so the spawn point,
   * avatar, and name all come from the user's Desk — nothing is typed in a login dialog.
   * filterBy(workspaceId) on the server makes a workspace always share one room.
   */
  async joinWorkspace(workspaceId: number, token: string) {
    this.room = await this.client.joinOrCreate(RoomType.WORKSPACE, { workspaceId, token })
    this.initialize()
  }

  /**
   * Emit PLAYER_JOINED for everyone already in the room. initialize() runs at join time — before
   * the Game scene mounts its PLAYER_JOINED listener — so onAdd for players already present fires
   * into the void, and the late joiner never sees them. The Game scene calls this once its
   * listeners are wired; handlePlayerJoined is idempotent, so this can't duplicate sprites.
   */
  syncExistingPlayers() {
    if (!this.room) return
    this.room.state.players.forEach((player, key) => {
      if (key !== this.mySessionId && player.name) {
        phaserEvents.emit(Event.PLAYER_JOINED, player, key)
      }
    })
  }

  // method to join a custom room
  async joinCustomById(roomId: string, password: string | null) {
    this.room = await this.client.joinById(roomId, { password })
    this.initialize()
  }

  // method to create a custom room
  async createCustom(roomData: IRoomData) {
    const { name, description, password, autoDispose } = roomData
    this.room = await this.client.create(RoomType.CUSTOM, {
      name,
      description,
      password,
      autoDispose,
    })
    this.initialize()
  }

  // set up all network listeners before the game starts
  initialize() {
    if (!this.room) return

    this.lobby?.leave() // the workspace fork never joins the lobby; guard for that
    this.mySessionId = this.room.sessionId
    store.dispatch(setSessionId(this.room.sessionId))
    this.webRTC = new WebRTC(this.mySessionId, this)

    // new instance added to the players MapSchema
    this.room.state.players.onAdd = (player: IPlayer, key: string) => {
      if (key === this.mySessionId) return

      // The fork sets each player's name/avatar at join time on the server, so create their sprite
      // on add. Colyseus fires onChange for the fields of players ALREADY in the room (during the
      // initial state decode) but NOT for the add-time fields of players that join LATER — so
      // deferring sprite creation to a name-change made late joiners invisible to everyone already
      // in the room. handlePlayerJoined is idempotent, so a later onChange won't duplicate them.
      if (player.name) {
        phaserEvents.emit(Event.PLAYER_JOINED, player, key)
        store.dispatch(setPlayerNameMap({ id: key, name: player.name }))
        store.dispatch(pushPlayerJoinedMessage(player.name))
      }

      // track changes on every child object inside the players MapSchema
      player.onChange = (changes) => {
        changes.forEach((change) => {
          const { field, value } = change
          phaserEvents.emit(Event.PLAYER_UPDATED, field, value, key)

          // when a new player finished setting up player name
          if (field === 'name' && value !== '') {
            phaserEvents.emit(Event.PLAYER_JOINED, player, key)
            store.dispatch(setPlayerNameMap({ id: key, name: value }))
            store.dispatch(pushPlayerJoinedMessage(value))
          }
        })
      }
    }

    // an instance removed from the players MapSchema
    this.room.state.players.onRemove = (player: IPlayer, key: string) => {
      phaserEvents.emit(Event.PLAYER_LEFT, key, player.name)
      this.webRTC?.deleteVideoStream(key)
      this.webRTC?.deleteOnCalledVideoStream(key)
      store.dispatch(pushPlayerLeftMessage(player.name))
      store.dispatch(removePlayerNameMap(key))
    }

    // new instance added to the computers MapSchema
    this.room.state.computers.onAdd = (computer: IComputer, key: string) => {
      // track changes on every child object's connectedUser
      computer.connectedUser.onAdd = (item, index) => {
        phaserEvents.emit(Event.ITEM_USER_ADDED, item, key, ItemType.COMPUTER)
      }
      computer.connectedUser.onRemove = (item, index) => {
        phaserEvents.emit(Event.ITEM_USER_REMOVED, item, key, ItemType.COMPUTER)
      }
    }

    // new instance added to the whiteboards MapSchema
    this.room.state.whiteboards.onAdd = (whiteboard: IWhiteboard, key: string) => {
      store.dispatch(
        setWhiteboardUrls({
          whiteboardId: key,
          roomId: whiteboard.roomId,
        })
      )
      // track changes on every child object's connectedUser
      whiteboard.connectedUser.onAdd = (item, index) => {
        phaserEvents.emit(Event.ITEM_USER_ADDED, item, key, ItemType.WHITEBOARD)
      }
      whiteboard.connectedUser.onRemove = (item, index) => {
        phaserEvents.emit(Event.ITEM_USER_REMOVED, item, key, ItemType.WHITEBOARD)
      }
    }

    // new instance added to the chatMessages ArraySchema
    this.room.state.chatMessages.onAdd = (item, index) => {
      store.dispatch(pushChatMessage(item))
    }

    // when the server sends room data
    this.room.onMessage(Message.SEND_ROOM_DATA, (content) => {
      store.dispatch(setJoinedRoomData(content))
    })

    // when a user sends a message
    this.room.onMessage(Message.ADD_CHAT_MESSAGE, ({ clientId, content }) => {
      phaserEvents.emit(Event.UPDATE_DIALOG_BUBBLE, clientId, content)
    })

    // when a user sends an emote/reaction
    this.room.onMessage(Message.REACTION, ({ clientId, emoji }) => {
      phaserEvents.emit(Event.PLAYER_REACTION, clientId, emoji)
    })

    // spotlight/broadcast: exactly one presenter at a time (or '' for nobody). Sent to everyone
    // on toggle and to each client on join so late joiners see an active spotlight.
    this.room.onMessage(Message.SPOTLIGHT, ({ sessionId, name }) => {
      phaserEvents.emit(Event.SPOTLIGHT_CHANGED, sessionId, name)
    })

    // knock-to-enter: someone is knocking on a private room I'm inside.
    this.room.onMessage(Message.KNOCK, ({ fromId, fromName, zoneName }) => {
      phaserEvents.emit(Event.KNOCK_REQUEST, fromId, fromName, zoneName)
    })

    // knock-to-enter: an occupant answered my knock.
    this.room.onMessage(Message.KNOCK_RESPONSE, ({ fromName, zoneName, accepted }) => {
      phaserEvents.emit(Event.KNOCK_RESPONSE, fromName, zoneName, accepted)
    })

    // a room's door was opened/closed/locked by someone.
    this.room.onMessage(Message.DOOR_STATE, ({ zoneName, state }) => {
      phaserEvents.emit(Event.DOOR_CHANGED, zoneName, state)
    })

    // when a peer disconnects with myPeer
    this.room.onMessage(Message.DISCONNECT_STREAM, (clientId: string) => {
      this.webRTC?.deleteOnCalledVideoStream(clientId)
    })

    // when a computer user stops sharing screen
    this.room.onMessage(Message.STOP_SCREEN_SHARE, (clientId: string) => {
      const computerState = store.getState().computer
      computerState.shareScreenManager?.onUserLeft(clientId)
    })
  }

  // method to register event listener and call back function when a item user added
  onChatMessageAdded(callback: (playerId: string, content: string) => void, context?: any) {
    phaserEvents.on(Event.UPDATE_DIALOG_BUBBLE, callback, context)
  }

  // method to register event listener and call back function when a item user added
  onItemUserAdded(
    callback: (playerId: string, key: string, itemType: ItemType) => void,
    context?: any
  ) {
    phaserEvents.on(Event.ITEM_USER_ADDED, callback, context)
  }

  // method to register event listener and call back function when a item user removed
  onItemUserRemoved(
    callback: (playerId: string, key: string, itemType: ItemType) => void,
    context?: any
  ) {
    phaserEvents.on(Event.ITEM_USER_REMOVED, callback, context)
  }

  // method to register event listener and call back function when a player joined
  onPlayerJoined(callback: (Player: IPlayer, key: string) => void, context?: any) {
    phaserEvents.on(Event.PLAYER_JOINED, callback, context)
  }

  // method to register event listener and call back function when a player left
  onPlayerLeft(callback: (key: string) => void, context?: any) {
    phaserEvents.on(Event.PLAYER_LEFT, callback, context)
  }

  // method to register event listener and call back function when myPlayer is ready to connect
  onMyPlayerReady(callback: (key: string) => void, context?: any) {
    phaserEvents.on(Event.MY_PLAYER_READY, callback, context)
  }

  // method to register event listener and call back function when my video is connected
  onMyPlayerVideoConnected(callback: (key: string) => void, context?: any) {
    phaserEvents.on(Event.MY_PLAYER_VIDEO_CONNECTED, callback, context)
  }

  // method to register event listener and call back function when a player updated
  onPlayerUpdated(
    callback: (field: string, value: number | string, key: string) => void,
    context?: any
  ) {
    phaserEvents.on(Event.PLAYER_UPDATED, callback, context)
  }

  // method to send player updates to Colyseus server
  updatePlayer(currentX: number, currentY: number, currentAnim: string) {
    this.room?.send(Message.UPDATE_PLAYER, { x: currentX, y: currentY, anim: currentAnim })
  }

  // method to send player name to Colyseus server
  updatePlayerName(currentName: string) {
    this.room?.send(Message.UPDATE_PLAYER_NAME, { name: currentName })
  }

  // method to broadcast a presence-status change to the room (ring + floating label)
  updateStatus(status: string, statusEmoji: string, statusText: string) {
    this.room?.send(Message.UPDATE_PLAYER_STATUS, { status, statusEmoji, statusText })
  }

  // method to broadcast an ephemeral emote/reaction
  sendReaction(emoji: string) {
    this.room?.send(Message.REACTION, { emoji })
  }

  onReaction(callback: (clientId: string, emoji: string) => void, context?: any) {
    phaserEvents.on(Event.PLAYER_REACTION, callback, context)
  }

  // Toggle spotlight/broadcast on myself (true) or release it (false).
  setSpotlight(on: boolean) {
    this.room?.send(Message.SPOTLIGHT, { on })
  }

  // Knock on a private room; occupants get a KNOCK_REQUEST with my name + the zone.
  knock(zoneName: string, x: number, y: number, w: number, h: number) {
    this.room?.send(Message.KNOCK, { zoneName, x, y, w, h })
  }

  // Answer a knock (as an occupant): admit/decline the knocker.
  respondKnock(toId: string, zoneName: string, accepted: boolean) {
    this.room?.send(Message.KNOCK_RESPONSE, { toId, zoneName, accepted })
  }

  // Open/close/lock a room's door (shared with everyone).
  setDoor(zoneName: string, state: string) {
    this.room?.send(Message.SET_DOOR, { zoneName, state })
  }

  // Move myself to another floor.
  setFloor(floor: number) {
    this.room?.send(Message.SET_FLOOR, { floor })
  }

  // method to send ready-to-connect signal to Colyseus server
  readyToConnect() {
    this.room?.send(Message.READY_TO_CONNECT)
    phaserEvents.emit(Event.MY_PLAYER_READY)
  }

  // method to send ready-to-connect signal to Colyseus server
  videoConnected() {
    this.room?.send(Message.VIDEO_CONNECTED)
    phaserEvents.emit(Event.MY_PLAYER_VIDEO_CONNECTED)
  }

  // method to send stream-disconnection signal to Colyseus server
  playerStreamDisconnect(id: string) {
    this.room?.send(Message.DISCONNECT_STREAM, { clientId: id })
    this.webRTC?.deleteVideoStream(id)
  }

  connectToComputer(id: string) {
    this.room?.send(Message.CONNECT_TO_COMPUTER, { computerId: id })
  }

  disconnectFromComputer(id: string) {
    this.room?.send(Message.DISCONNECT_FROM_COMPUTER, { computerId: id })
  }

  connectToWhiteboard(id: string) {
    this.room?.send(Message.CONNECT_TO_WHITEBOARD, { whiteboardId: id })
  }

  disconnectFromWhiteboard(id: string) {
    this.room?.send(Message.DISCONNECT_FROM_WHITEBOARD, { whiteboardId: id })
  }

  onStopScreenShare(id: string) {
    this.room?.send(Message.STOP_SCREEN_SHARE, { computerId: id })
  }

  addChatMessage(content: string) {
    this.room?.send(Message.ADD_CHAT_MESSAGE, { content: content })
    // Colyseus broadcasts live; chat-service persists (INTEGRATION.md §5).
    persistChatMessage(content)
  }
}
