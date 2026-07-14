import Phaser from 'phaser'

// import { debugDraw } from '../utils/debug'
import { createCharacterAnims } from '../anims/CharacterAnims'

import Item from '../items/Item'
import Chair from '../items/Chair'
import Computer from '../items/Computer'
import Whiteboard from '../items/Whiteboard'
import VendingMachine from '../items/VendingMachine'
import '../characters/MyPlayer'
import '../characters/OtherPlayer'
import MyPlayer from '../characters/MyPlayer'
import OtherPlayer from '../characters/OtherPlayer'
import PlayerSelector from '../characters/PlayerSelector'
import Network from '../services/Network'
import { MyDesk, getMyDesk, getWorkspaceDesks, claimDesk, WORKSPACE_ID } from '../services/Api'
import { IPlayer } from '../../../types/IOfficeState'
import { PlayerBehavior } from '../../../types/PlayerBehavior'
import { ItemType } from '../../../types/Items'

import store from '../stores'
import { setFocused, setShowChat } from '../stores/ChatStore'
import { setLoggedIn } from '../stores/UserStore'
import { NavKeys, Keyboard } from '../../../types/KeyboardState'

// Radius (px) of the proximity voice zone drawn around the local player.
const VOICE_ZONE_RADIUS = 150

export default class Game extends Phaser.Scene {
  network!: Network
  private cursors!: NavKeys
  private keyE!: Phaser.Input.Keyboard.Key
  private keyR!: Phaser.Input.Keyboard.Key
  private map!: Phaser.Tilemaps.Tilemap
  myPlayer!: MyPlayer
  private playerSelector!: Phaser.GameObjects.Zone
  private otherPlayers!: Phaser.Physics.Arcade.Group
  private otherPlayerMap = new Map<string, OtherPlayer>()
  computerMap = new Map<string, Computer>()
  private whiteboardMap = new Map<string, Whiteboard>()
  private desk!: MyDesk
  private vignette?: Phaser.GameObjects.Image
  private voiceZone?: Phaser.GameObjects.Arc
  private deskPos = { x: 705, y: 500 }
  private lastStatusKey = ''
  private reservedDesks: { x: number; y: number; name: string }[] = []

  constructor() {
    super('game')
  }

  registerKeys() {
    this.cursors = {
      ...this.input.keyboard.createCursorKeys(),
      ...(this.input.keyboard.addKeys('W,S,A,D') as Keyboard),
    }

    // maybe we can have a dedicated method for adding keys if more keys are needed in the future
    this.keyE = this.input.keyboard.addKey('E')
    this.keyR = this.input.keyboard.addKey('R')
    this.input.keyboard.disableGlobalCapture()
    this.input.keyboard.on('keydown-ENTER', (event) => {
      store.dispatch(setShowChat(true))
      store.dispatch(setFocused(true))
    })
    this.input.keyboard.on('keydown-ESC', (event) => {
      store.dispatch(setShowChat(false))
    })
  }

  disableKeys() {
    this.input.keyboard.enabled = false
  }

  enableKeys() {
    this.input.keyboard.enabled = true
  }

  create(data: { network: Network; desk: MyDesk }) {
    if (!data.network) {
      throw new Error('server instance missing')
    }
    this.network = data.network
    this.desk = data.desk

    createCharacterAnims(this.anims)
    // The furnished office (walls, rooms, furniture) comes from the bundled Tiled map; the backend
    // still drives identity (the desk), multiplayer, chat and proximity voice. The map and all its
    // tileset images are preloaded in Bootstrap, so the scene can be assembled directly.
    this.buildScene()
  }

  private buildScene() {
    this.map = this.make.tilemap({ key: 'tilemap' })
    const FloorAndGround = this.map.addTilesetImage('FloorAndGround', 'tiles_wall')
    const groundLayer = this.map.createLayer('Ground', FloorAndGround)
    groundLayer.setCollisionByProperty({ collides: true })

    // Identity (name + avatar) comes from the user's desk; spawn at the claimed desk if any.
    const avatar = this.desk.avatarCharacter.toLowerCase()
    const spawnX = this.desk.positionX || 705
    const spawnY = this.desk.positionY || 500
    this.myPlayer = this.add.myPlayer(spawnX, spawnY, avatar, this.network.mySessionId)
    this.playerSelector = new PlayerSelector(this, 0, 0, 16, 16)

    // Chairs from the Tiled object layer.
    const chairs = this.physics.add.staticGroup({ classType: Chair })
    const chairLayer = this.map.getObjectLayer('Chair')
    chairLayer.objects.forEach((chairObj) => {
      const item = this.addObjectFromTiled(chairs, chairObj, 'chairs', 'chair') as Chair
      item.itemDirection = chairObj.properties[0].value
    })

    // Computers (interactive screen-share spots).
    const computers = this.physics.add.staticGroup({ classType: Computer })
    const computerLayer = this.map.getObjectLayer('Computer')
    computerLayer.objects.forEach((obj, i) => {
      const item = this.addObjectFromTiled(computers, obj, 'computers', 'computer') as Computer
      item.setDepth(item.y + item.height * 0.27)
      const id = `${i}`
      item.id = id
      this.computerMap.set(id, item)
    })

    // Whiteboards (interactive shared boards).
    const whiteboards = this.physics.add.staticGroup({ classType: Whiteboard })
    const whiteboardLayer = this.map.getObjectLayer('Whiteboard')
    whiteboardLayer.objects.forEach((obj, i) => {
      const item = this.addObjectFromTiled(whiteboards, obj, 'whiteboards', 'whiteboard') as Whiteboard
      const id = `${i}`
      item.id = id
      this.whiteboardMap.set(id, item)
    })

    // Vending machines.
    const vendingMachines = this.physics.add.staticGroup({ classType: VendingMachine })
    const vendingMachineLayer = this.map.getObjectLayer('VendingMachine')
    vendingMachineLayer.objects.forEach((obj) => {
      this.addObjectFromTiled(vendingMachines, obj, 'vendingmachines', 'vendingmachine')
    })

    // Walls (the rooms) and the rest of the furniture/decoration.
    this.addGroupFromTiled('Wall', 'tiles_wall', 'FloorAndGround', false)
    this.addGroupFromTiled('Objects', 'office', 'Modern_Office_Black_Shadow', false)
    this.addGroupFromTiled('ObjectsOnCollide', 'office', 'Modern_Office_Black_Shadow', true)
    this.addGroupFromTiled('GenericObjects', 'generic', 'Generic', false)
    this.addGroupFromTiled('GenericObjectsOnCollide', 'generic', 'Generic', true)
    this.addGroupFromTiled('Basement', 'basement', 'Basement', true)

    this.otherPlayers = this.physics.add.group({ classType: OtherPlayer })

    // Smoothly-lerped follow camera with a small deadzone feels far less rigid.
    this.cameras.main.zoom = 1.6
    this.cameras.main.startFollow(this.myPlayer, true, 0.12, 0.12)
    this.cameras.main.setDeadzone(48, 48)

    this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], groundLayer)
    this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], vendingMachines)

    this.physics.add.overlap(
      this.playerSelector,
      [chairs, computers, whiteboards, vendingMachines],
      this.handleItemSelectorOverlap,
      undefined,
      this
    )

    this.physics.add.overlap(
      this.myPlayer,
      this.otherPlayers,
      this.handlePlayersOverlap,
      undefined,
      this
    )

    // register network event listeners
    this.network.onPlayerJoined(this.handlePlayerJoined, this)
    this.network.onPlayerLeft(this.handlePlayerLeft, this)
    this.network.onMyPlayerReady(this.handleMyPlayerReady, this)
    this.network.onMyPlayerVideoConnected(this.handleMyVideoConnected, this)
    this.network.onPlayerUpdated(this.handlePlayerUpdated, this)
    this.network.onItemUserAdded(this.handleItemUserAdded, this)
    this.network.onItemUserRemoved(this.handleItemUserRemoved, this)
    this.network.onChatMessageAdded(this.handleChatMessageAdded, this)
    this.network.onReaction((clientId, emoji) => this.showEmoteFor(clientId, emoji), this)

    // Render players already in the room: their onAdd fired during join, before the listeners above
    // existed, so the late joiner would otherwise never see anyone already present.
    this.network.syncExistingPlayers()

    // Desk-driven identity replaces the typed login dialog: set name/avatar, wire input, signal
    // readiness to the server, then reveal the in-game UI.
    this.registerKeys()
    this.myPlayer.setPlayerName(this.desk.fullName || `User ${this.desk.userId}`)
    this.myPlayer.setPlayerTexture(avatar)
    this.myPlayer.setStatusColor(this.desk.status || 'ACTIVE')
    this.myPlayer.setCustomStatus(this.desk.statusEmoji, this.desk.statusCustomText)
    this.network.readyToConnect()
    store.dispatch(setLoggedIn(true))

    // Where "Go to my desk" sends the player. Desks without an assigned position
    // (0/undefined) fall back to the lobby spawn rather than the map corner.
    this.deskPos = {
      x: this.desk.positionX || 705,
      y: this.desk.positionY || 500,
    }

    this.addAtmosphere()
    this.startStatusSync()
    this.loadReservedDesks()
  }

  // Other members' claimed desk positions — chairs there are reserved.
  private async loadReservedDesks() {
    try {
      const desks = await getWorkspaceDesks(WORKSPACE_ID)
      this.reservedDesks = desks
        .filter((d) => d.userId !== this.desk.userId && d.positionX && d.positionY)
        .map((d) => ({ x: d.positionX, y: d.positionY, name: d.fullName || `User ${d.userId}` }))
    } catch {
      /* best-effort */
    }
  }

  // Owner's name if (x,y) is another member's reserved desk, else null.
  reservedDeskAt(x: number, y: number): string | null {
    for (const d of this.reservedDesks) {
      if (Phaser.Math.Distance.Between(x, y, d.x, d.y) < 48) return d.name
    }
    return null
  }

  // "Claim this desk" (from the HUD): reserve my current spot.
  async claimMyDesk() {
    if (!this.myPlayer || !this.desk?.id) return
    const x = Math.round(this.myPlayer.x)
    const y = Math.round(this.myPlayer.y)
    try {
      await claimDesk(WORKSPACE_ID, this.desk.id, x, y)
      this.desk.positionX = x
      this.desk.positionY = y
      this.deskPos = { x, y }
      this.cameras.main.flash(220, 40, 130, 90)
      this.loadReservedDesks()
    } catch {
      /* ignore */
    }
  }

  // Poll my desk so a status changed in the web app reflects live in the office.
  private startStatusSync() {
    this.lastStatusKey = this.statusKey(this.desk.status, this.desk.statusEmoji, this.desk.statusCustomText)
    this.time.addEvent({
      delay: 8000,
      loop: true,
      callback: async () => {
        try {
          const d = await getMyDesk(WORKSPACE_ID)
          // scene may have shut down while the request was in flight
          if (!this.scene.isActive() || !this.myPlayer) return
          const key = this.statusKey(d.status, d.statusEmoji, d.statusCustomText)
          if (key === this.lastStatusKey) return
          this.lastStatusKey = key
          this.myPlayer.setStatusColor(d.status || 'ACTIVE')
          this.myPlayer.setCustomStatus(d.statusEmoji, d.statusCustomText)
          this.network.updateStatus(d.status || 'ACTIVE', d.statusEmoji || '', d.statusCustomText || '')
        } catch {
          /* transient — try again next tick */
        }
      },
    })
  }

  private statusKey(status?: string, emoji?: string, text?: string) {
    return `${status || 'ACTIVE'}|${emoji || ''}|${text || ''}`
  }

  // Teleport the player back to their desk (invoked from the office HUD).
  goToMyDesk() {
    if (!this.myPlayer) return
    const { x, y } = this.deskPos
    this.myPlayer.setPosition(x, y)
    this.myPlayer.setVelocity(0, 0)
    this.myPlayer.playerContainer.setPosition(x, y - 30)
    this.myPlayer.setDepth(y)
    this.network.updatePlayer(x, y, this.myPlayer.anims.currentAnim.key)
    this.cameras.main.flash(220, 20, 30, 45)
  }

  // Walk-to / locate a teammate: teleport next to them (from the roster panel).
  goToPlayer(sessionId: string) {
    const target = this.otherPlayerMap.get(sessionId)
    if (!target || !this.myPlayer) return
    const x = target.x - 40
    const y = target.y
    this.myPlayer.setPosition(x, y)
    this.myPlayer.setVelocity(0, 0)
    this.myPlayer.playerContainer.setPosition(x, y - 30)
    this.myPlayer.setDepth(y)
    this.network.updatePlayer(x, y, this.myPlayer.anims.currentAnim.key)
    this.cameras.main.flash(220, 20, 30, 45)
  }

  // Show a floating emote above a player (self or, via network, others).
  showEmoteFor(sessionId: string, emoji: string) {
    if (sessionId === this.network.mySessionId) this.myPlayer?.showEmote(emoji)
    else this.otherPlayerMap.get(sessionId)?.showEmote(emoji)
  }

  // Depth + polish: a proximity voice ring on the floor and a camera vignette.
  private addAtmosphere() {
    this.voiceZone = this.add
      .circle(this.myPlayer.x, this.myPlayer.y, VOICE_ZONE_RADIUS, 0x5b8def, 0.015)
      .setStrokeStyle(1.5, 0x5b8def, 0.16)
      .setDepth(1)

    this.buildVignette()
    this.scale.on('resize', this.buildVignette, this)
    // remove the global-ScaleManager listener when this scene tears down
    this.events.once('shutdown', () => this.scale.off('resize', this.buildVignette, this))
  }

  // A radial-gradient vignette fixed to the camera adds atmosphere/depth.
  private buildVignette() {
    const w = Math.max(2, Math.floor(this.scale.width))
    const h = Math.max(2, Math.floor(this.scale.height))
    if (this.textures.exists('vignette')) this.textures.remove('vignette')
    const tex = this.textures.createCanvas('vignette', w, h)
    const ctx = tex.getContext()
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.3,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    )
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, 'rgba(0,0,0,0.42)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
    tex.refresh()

    if (this.vignette) this.vignette.destroy()
    this.vignette = this.add
      .image(0, 0, 'vignette')
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(100000)
  }

  private addObjectFromTiled(
    group: Phaser.Physics.Arcade.StaticGroup,
    object: Phaser.Types.Tilemaps.TiledObject,
    key: string,
    tilesetName: string
  ) {
    const actualX = object.x! + object.width! * 0.5
    const actualY = object.y! - object.height! * 0.5
    const obj = group
      .get(actualX, actualY, key, object.gid! - this.map.getTileset(tilesetName).firstgid)
      .setDepth(actualY)
    return obj
  }

  private addGroupFromTiled(
    objectLayerName: string,
    key: string,
    tilesetName: string,
    collidable: boolean
  ) {
    const group = this.physics.add.staticGroup()
    const objectLayer = this.map.getObjectLayer(objectLayerName)
    objectLayer.objects.forEach((object) => {
      const actualX = object.x! + object.width! * 0.5
      const actualY = object.y! - object.height! * 0.5
      group
        .get(actualX, actualY, key, object.gid! - this.map.getTileset(tilesetName).firstgid)
        .setDepth(actualY)
    })
    if (this.myPlayer && collidable)
      this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], group)
  }

  private handleItemSelectorOverlap(playerSelector, selectionItem) {
    const currentItem = playerSelector.selectedItem as Item
    // currentItem is undefined if nothing was perviously selected
    if (currentItem) {
      // if the selection has not changed, do nothing
      if (currentItem === selectionItem || currentItem.depth >= selectionItem.depth) {
        return
      }
      // if selection changes, clear pervious dialog
      if (this.myPlayer.playerBehavior !== PlayerBehavior.SITTING) currentItem.clearDialogBox()
    }

    // set selected item and set up new dialog
    playerSelector.selectedItem = selectionItem
    selectionItem.onOverlapDialog()
  }

  // function to add new player to the otherPlayer group
  private handlePlayerJoined(newPlayer: IPlayer, id: string) {
    if (this.otherPlayerMap.has(id)) return // idempotent: onAdd and the initial onChange can both fire
    // Their avatar comes from their anim key (e.g. "lucy_idle_down"); default to adam.
    const texture = newPlayer.anim?.split('_')[0] || 'adam'
    const otherPlayer = this.add.otherPlayer(newPlayer.x, newPlayer.y, texture, id, newPlayer.name)
    otherPlayer.setStatusColor(newPlayer.status)
    otherPlayer.setCustomStatus(newPlayer.statusEmoji, newPlayer.statusText)
    this.otherPlayers.add(otherPlayer)
    this.otherPlayerMap.set(id, otherPlayer)
  }

  // function to remove the player who left from the otherPlayer group
  private handlePlayerLeft(id: string) {
    if (this.otherPlayerMap.has(id)) {
      const otherPlayer = this.otherPlayerMap.get(id)
      if (!otherPlayer) return
      this.otherPlayers.remove(otherPlayer, true, true)
      this.otherPlayerMap.delete(id)
    }
  }

  private handleMyPlayerReady() {
    this.myPlayer.readyToConnect = true
  }

  private handleMyVideoConnected() {
    this.myPlayer.videoConnected = true
  }

  // function to update target position upon receiving player updates
  private handlePlayerUpdated(field: string, value: number | string, id: string) {
    const otherPlayer = this.otherPlayerMap.get(id)
    otherPlayer?.updateOtherPlayer(field, value)
  }

  private handlePlayersOverlap(myPlayer, otherPlayer) {
    otherPlayer.makeCall(myPlayer, this.network?.webRTC)
  }

  private handleItemUserAdded(playerId: string, itemId: string, itemType: ItemType) {
    if (itemType === ItemType.COMPUTER) {
      const computer = this.computerMap.get(itemId)
      computer?.addCurrentUser(playerId)
    } else if (itemType === ItemType.WHITEBOARD) {
      const whiteboard = this.whiteboardMap.get(itemId)
      whiteboard?.addCurrentUser(playerId)
    }
  }

  private handleItemUserRemoved(playerId: string, itemId: string, itemType: ItemType) {
    if (itemType === ItemType.COMPUTER) {
      const computer = this.computerMap.get(itemId)
      computer?.removeCurrentUser(playerId)
    } else if (itemType === ItemType.WHITEBOARD) {
      const whiteboard = this.whiteboardMap.get(itemId)
      whiteboard?.removeCurrentUser(playerId)
    }
  }

  private handleChatMessageAdded(playerId: string, content: string) {
    const otherPlayer = this.otherPlayerMap.get(playerId)
    otherPlayer?.updateDialogBubble(content)
  }

  update(t: number, dt: number) {
    if (this.myPlayer && this.network) {
      this.playerSelector.update(this.myPlayer, this.cursors)
      this.myPlayer.update(this.playerSelector, this.cursors, this.keyE, this.keyR, this.network)

      // Voice zone follows the player, pulses, and turns green when another
      // person is within range (i.e. you're in earshot / voice-connected).
      if (this.voiceZone) {
        this.voiceZone.setPosition(this.myPlayer.x, this.myPlayer.y)
        let someoneInRange = false
        this.otherPlayerMap.forEach((op) => {
          const d = Phaser.Math.Distance.Between(this.myPlayer.x, this.myPlayer.y, op.x, op.y)
          if (d <= VOICE_ZONE_RADIUS) someoneInRange = true
        })
        const color = someoneInRange ? 0x2bac76 : 0x5b8def
        const pulse = 0.35 + Math.abs(Math.sin(t / 500)) * 0.25
        this.voiceZone.setStrokeStyle(2, color, pulse)
        this.voiceZone.setFillStyle(color, someoneInRange ? 0.1 : 0.05)
      }
    }
  }
}
