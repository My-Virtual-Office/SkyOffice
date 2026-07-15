import { Room, Client, ServerError } from 'colyseus'
import { Dispatcher } from '@colyseus/command'
import { Player, OfficeState, Computer, Whiteboard, getRoomId } from './schema/OfficeState'
import { Message } from '../../types/Messages'
import { COMPUTER_COUNT, WHITEBOARD_COUNT } from '../../types/Items'
import { IWorkspaceJoinOptions } from '../../types/Rooms'
import PlayerUpdateCommand from './commands/PlayerUpdateCommand'
import PlayerUpdateNameCommand from './commands/PlayerUpdateNameCommand'
import {
  ComputerAddUserCommand,
  ComputerRemoveUserCommand,
} from './commands/ComputerUpdateArrayCommand'
import {
  WhiteboardAddUserCommand,
  WhiteboardRemoveUserCommand,
} from './commands/WhiteboardUpdateArrayCommand'
import ChatMessageUpdateCommand from './commands/ChatMessageUpdateCommand'
import {
  verifyToken,
  getJoinValidation,
  getSessionConfig,
  syncPresence,
  syncPresenceBatch,
  pushPositions,
  JoinValidation,
  PresenceUpdate,
} from '../services/backend'

// Position snapshot is pushed to room-service this often for proximity voice (§4.2);
// presence (persistence) is flushed on a slower cadence (§2 — never per movement frame).
const POSITION_PUSH_INTERVAL = 2000
const PRESENCE_FLUSH_INTERVAL = 30000

export class SkyOffice extends Room<OfficeState> {
  private dispatcher = new Dispatcher(this)
  private workspaceId!: number
  private name = ''
  // Colyseus keys on sessionId; the backend keys on userId. Bridge them for every backend call.
  private sessionToUser = new Map<string, number>()
  private latestPosition = new Map<number, { x: number; y: number }>()
  private positionTimer?: NodeJS.Timeout
  private presenceTimer?: NodeJS.Timeout
  // Spotlight/broadcast: the sessionId currently presenting to the whole office ('' = nobody).
  private spotlightSessionId = ''
  // Room door states: zoneName -> 'OPEN' | 'CLOSED' | 'LOCKED' (absent = OPEN).
  private doors = new Map<string, string>()

  async onCreate(options: IWorkspaceJoinOptions) {
    this.workspaceId = Number(options.workspaceId)
    this.setMetadata({ workspaceId: this.workspaceId })
    this.setState(new OfficeState())

    const config = await getSessionConfig(this.workspaceId)
    this.name = config.name
    this.setMetadata({ workspaceId: this.workspaceId, name: config.name })

    // Interactive objects are keyed by index to match the bundled office map the client renders.
    // Keying by backend MapObject.id instead would not match the client's ids, so a
    // whiteboard/computer interaction would hit a missing entry on the server. The counts live in
    // types/Items.ts precisely because both sides have to agree on them.
    for (let i = 0; i < COMPUTER_COUNT; i++) {
      const computer = new Computer()
      computer.id = String(i)
      this.state.computers.set(String(i), computer)
    }
    for (let i = 0; i < WHITEBOARD_COUNT; i++) {
      const whiteboard = new Whiteboard()
      whiteboard.id = String(i)
      whiteboard.roomId = getRoomId()
      this.state.whiteboards.set(String(i), whiteboard)
    }

    this.registerMessageHandlers()
    this.startBackendFlush()
  }

  private registerMessageHandlers() {
    this.onMessage(Message.CONNECT_TO_COMPUTER, (client, message: { computerId: string }) => {
      this.dispatcher.dispatch(new ComputerAddUserCommand(), {
        client,
        computerId: message.computerId,
      })
    })

    this.onMessage(Message.DISCONNECT_FROM_COMPUTER, (client, message: { computerId: string }) => {
      this.dispatcher.dispatch(new ComputerRemoveUserCommand(), {
        client,
        computerId: message.computerId,
      })
    })

    this.onMessage(Message.STOP_SCREEN_SHARE, (client, message: { computerId: string }) => {
      const computer = this.state.computers.get(message.computerId)
      computer?.connectedUser.forEach((id) => {
        this.clients.forEach((cli) => {
          if (cli.sessionId === id && cli.sessionId !== client.sessionId) {
            cli.send(Message.STOP_SCREEN_SHARE, client.sessionId)
          }
        })
      })
    })

    this.onMessage(Message.CONNECT_TO_WHITEBOARD, (client, message: { whiteboardId: string }) => {
      this.dispatcher.dispatch(new WhiteboardAddUserCommand(), {
        client,
        whiteboardId: message.whiteboardId,
      })
    })

    this.onMessage(Message.DISCONNECT_FROM_WHITEBOARD, (client, message: { whiteboardId: string }) => {
      this.dispatcher.dispatch(new WhiteboardRemoveUserCommand(), {
        client,
        whiteboardId: message.whiteboardId,
      })
    })

    // Live state is updated every frame, but the backend is NOT called per frame (§2): the latest
    // position is accumulated and flushed on a timer.
    this.onMessage(Message.UPDATE_PLAYER, (client, message: { x: number; y: number; anim: string }) => {
      this.dispatcher.dispatch(new PlayerUpdateCommand(), {
        client,
        x: message.x,
        y: message.y,
        anim: message.anim,
      })
      const userId = this.sessionToUser.get(client.sessionId)
      if (userId !== undefined) {
        this.latestPosition.set(userId, { x: message.x, y: message.y })
      }
    })

    this.onMessage(Message.UPDATE_PLAYER_NAME, (client, message: { name: string }) => {
      this.dispatcher.dispatch(new PlayerUpdateNameCommand(), {
        client,
        name: message.name,
      })
    })

    // Status change in-session → push to workspace-service presence (§2 status-change handler).
    this.onMessage(
      Message.UPDATE_PLAYER_STATUS,
      (client, message: { status?: string; statusEmoji?: string; statusText?: string }) => {
        const userId = this.sessionToUser.get(client.sessionId)
        if (userId === undefined) return
        // Reflect the new status on the shared schema so every client sees it live.
        const player = this.state.players.get(client.sessionId)
        if (player) {
          if (message.status) player.status = message.status
          if (message.statusEmoji !== undefined) player.statusEmoji = message.statusEmoji
          if (message.statusText !== undefined) player.statusText = message.statusText
        }
        syncPresence(this.workspaceId, {
          userId,
          isOnline: true,
          status: message.status,
          statusEmoji: message.statusEmoji,
        })
      }
    )

    this.onMessage(Message.READY_TO_CONNECT, (client) => {
      const player = this.state.players.get(client.sessionId)
      if (player) player.readyToConnect = true
    })

    this.onMessage(Message.VIDEO_CONNECTED, (client) => {
      const player = this.state.players.get(client.sessionId)
      if (player) player.videoConnected = true
    })

    this.onMessage(Message.DISCONNECT_STREAM, (client, message: { clientId: string }) => {
      this.clients.forEach((cli) => {
        if (cli.sessionId === message.clientId) {
          cli.send(Message.DISCONNECT_STREAM, client.sessionId)
        }
      })
    })

    // Ephemeral emote/reaction — broadcast to everyone else in the room.
    this.onMessage(Message.REACTION, (client, message: { emoji: string }) => {
      this.broadcast(
        Message.REACTION,
        { clientId: client.sessionId, emoji: message.emoji },
        { except: client }
      )
    })

    this.onMessage(Message.ADD_CHAT_MESSAGE, (client, message: { content: string }) => {
      this.dispatcher.dispatch(new ChatMessageUpdateCommand(), {
        client,
        content: message.content,
      })
      this.broadcast(
        Message.ADD_CHAT_MESSAGE,
        { clientId: client.sessionId, content: message.content },
        { except: client }
      )
    })

    // Spotlight/broadcast: one presenter at a time. Toggling on claims it (overriding any current
    // presenter); toggling off only releases it if this client actually holds it.
    this.onMessage(Message.SPOTLIGHT, (client, message: { on: boolean }) => {
      if (message.on) {
        this.spotlightSessionId = client.sessionId
      } else if (this.spotlightSessionId === client.sessionId) {
        this.spotlightSessionId = ''
      }
      this.broadcastSpotlight()
    })

    // Knock-to-enter: relay a knock to every OTHER player currently standing inside the private
    // room's rectangle (geometry travels in the message — the server holds no zone config).
    this.onMessage(
      Message.KNOCK,
      (client, message: { zoneName: string; x: number; y: number; w: number; h: number }) => {
        const knocker = this.state.players.get(client.sessionId)
        const fromName = knocker?.name || 'Someone'
        this.clients.forEach((cli) => {
          if (cli.sessionId === client.sessionId) return
          const p = this.state.players.get(cli.sessionId)
          if (!p) return
          if (
            p.x >= message.x &&
            p.x <= message.x + message.w &&
            p.y >= message.y &&
            p.y <= message.y + message.h
          ) {
            cli.send(Message.KNOCK, {
              fromId: client.sessionId,
              fromName,
              zoneName: message.zoneName,
            })
          }
        })
      }
    )

    // Room doors: anyone can open/close/lock a room's door; the state is shared with everyone.
    this.onMessage(Message.SET_DOOR, (client, message: { zoneName: string; state: string }) => {
      if (!message?.zoneName) return;
      const state = ['OPEN', 'CLOSED', 'LOCKED'].includes(message.state) ? message.state : 'OPEN';
      if (state === 'OPEN') this.doors.delete(message.zoneName);
      else this.doors.set(message.zoneName, state);
      this.broadcast(Message.DOOR_STATE, { zoneName: message.zoneName, state });
    });

    // Multiple floors: a player picks a floor; others on a different floor are hidden client-side.
    this.onMessage(Message.SET_FLOOR, (client, message: { floor: number }) => {
      const player = this.state.players.get(client.sessionId);
      if (player && Number.isInteger(message.floor)) player.floor = message.floor;
    });

    // Knock-to-enter: an occupant answers — relay the verdict back to the knocker.
    this.onMessage(
      Message.KNOCK_RESPONSE,
      (client, message: { toId: string; zoneName: string; accepted: boolean }) => {
        const responder = this.state.players.get(client.sessionId)
        const fromName = responder?.name || 'Someone'
        const target = this.clients.find((c) => c.sessionId === message.toId)
        target?.send(Message.KNOCK_RESPONSE, {
          fromName,
          zoneName: message.zoneName,
          accepted: message.accepted,
        })
      }
    )
  }

  // Tell everyone who (if anyone) currently holds the spotlight.
  private broadcastSpotlight() {
    const name = this.spotlightSessionId
      ? this.state.players.get(this.spotlightSessionId)?.name || ''
      : ''
    this.broadcast(Message.SPOTLIGHT, { sessionId: this.spotlightSessionId, name })
  }

  /**
   * Identity bridge (§1): verify the JWT (shared secret), then confirm an active desk in the
   * workspace. The validated desk identity becomes `auth`, available to onJoin.
   */
  async onAuth(client: Client, options: IWorkspaceJoinOptions): Promise<JoinValidation> {
    let userId: number
    try {
      userId = verifyToken(options.token).userId
    } catch (e) {
      throw new ServerError(401, 'Invalid or expired token')
    }

    const validation = await getJoinValidation(this.workspaceId, userId)
    if (!validation.allowed) {
      throw new ServerError(403, 'Not a member of this workspace')
    }
    return validation
  }

  onJoin(client: Client, _options: IWorkspaceJoinOptions, auth: JoinValidation) {
    const player = new Player()
    // A non-empty name is required: clients only create a sprite/roster entry when
    // player.name is set, so an empty fullName would make this player invisible to
    // everyone already in the room.
    player.name = auth.fullName || `User ${auth.userId}`
    player.x = auth.spawnX
    player.y = auth.spawnY
    player.anim = `${auth.avatarCharacter.toLowerCase()}_idle_down`
    player.status = auth.status || 'ACTIVE'
    player.statusEmoji = auth.statusEmoji || ''
    player.statusText = auth.statusCustomText || ''
    this.state.players.set(client.sessionId, player)

    this.sessionToUser.set(client.sessionId, auth.userId)
    this.latestPosition.set(auth.userId, { x: auth.spawnX, y: auth.spawnY })

    syncPresence(this.workspaceId, {
      userId: auth.userId,
      isOnline: true,
      positionX: auth.spawnX,
      positionY: auth.spawnY,
    })
    // The fork gets workspace/room info from REST, so it registers no SEND_ROOM_DATA handler;
    // sending it just logged "onMessage() not registered for type" on every join.

    // If a spotlight is already live, tell the newcomer so they see the presenter banner too.
    if (this.spotlightSessionId) {
      const name = this.state.players.get(this.spotlightSessionId)?.name || ''
      client.send(Message.SPOTLIGHT, { sessionId: this.spotlightSessionId, name })
    }
    // Sync existing (non-open) door states so the newcomer sees closed/locked rooms.
    this.doors.forEach((state, zoneName) => client.send(Message.DOOR_STATE, { zoneName, state }))
  }

  onLeave(client: Client, _consented: boolean) {
    const userId = this.sessionToUser.get(client.sessionId)
    if (userId !== undefined) {
      const pos = this.latestPosition.get(userId)
      // Persist the last known position on disconnect (§2).
      syncPresence(this.workspaceId, {
        userId,
        isOnline: false,
        positionX: pos?.x,
        positionY: pos?.y,
      })
      this.sessionToUser.delete(client.sessionId)
      this.latestPosition.delete(userId)
    }

    this.state.players.delete(client.sessionId)
    this.state.computers.forEach((computer) => computer.connectedUser.delete(client.sessionId))
    this.state.whiteboards.forEach((whiteboard) => whiteboard.connectedUser.delete(client.sessionId))

    // If the presenter disconnected, release the spotlight so it doesn't stick forever.
    if (this.spotlightSessionId === client.sessionId) {
      this.spotlightSessionId = ''
      this.broadcastSpotlight()
    }
  }

  private startBackendFlush() {
    this.positionTimer = setInterval(() => {
      const positions = [...this.latestPosition.entries()].map(([userId, p]) => ({
        userId,
        x: p.x,
        y: p.y,
      }))
      pushPositions(this.workspaceId, positions)
    }, POSITION_PUSH_INTERVAL)

    this.presenceTimer = setInterval(() => {
      const updates: PresenceUpdate[] = [...this.latestPosition.entries()].map(([userId, p]) => ({
        userId,
        isOnline: true,
        positionX: p.x,
        positionY: p.y,
      }))
      syncPresenceBatch(this.workspaceId, updates)
    }, PRESENCE_FLUSH_INTERVAL)
  }

  onDispose() {
    if (this.positionTimer) clearInterval(this.positionTimer)
    if (this.presenceTimer) clearInterval(this.presenceTimer)
    console.log('workspace room', this.workspaceId, 'disposing...')
    this.dispatcher.stop()
  }
}
