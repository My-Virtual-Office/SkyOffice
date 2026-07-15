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
import { MyDesk, getMyDesk, getWorkspaceDesks, claimDesk, getLayout, WORKSPACE_ID } from '../services/Api'
import { IPlayer } from '../../../types/IOfficeState'
import { PlayerBehavior } from '../../../types/PlayerBehavior'
import { ItemType, TILED_COMPUTER_COUNT, WORKSTATION_COUNT } from '../../../types/Items'

import store from '../stores'
import { setFocused, setShowChat } from '../stores/ChatStore'
import { setLoggedIn } from '../stores/UserStore'
import { NavKeys, Keyboard } from '../../../types/KeyboardState'
import { phaserEvents, Event } from '../events/EventCenter'

// Radius (px) of the proximity voice zone drawn around the local player.
const VOICE_ZONE_RADIUS = 150

// A named area of the office. Coordinates are in world pixels (the bundled map is 1280×960).
export interface OfficeZone {
  name: string
  type: string
  x: number
  y: number
  w: number
  h: number
  capacity?: number // people the room seats (meeting/office rooms)
  status?: string // Available | Reserved | Occupied | Presenting
  present?: boolean // presentation-capable (has a screen/whiteboard) — gates the Present control
}

// Per-type appearance + behaviour. `knock` marks a private room you must be admitted into.
export const ZONE_STYLE: Record<string, { color: number; icon: string; knock: boolean }> = {
  MEETING_ROOM: { color: 0x5b8def, icon: '📊', knock: false },
  TEAM: { color: 0x2bac76, icon: '🤝', knock: false },
  SOCIAL: { color: 0xe8a33d, icon: '🎮', knock: false },
  FOCUS_AREA: { color: 0x8b5cf6, icon: '🔒', knock: true },
  OPEN: { color: 0x8b93a7, icon: '🖥', knock: false },
}
const zoneStyle = (type: string) => ZONE_STYLE[type] || ZONE_STYLE.OPEN

// SINGLE floor: one map holds every zone (games, café, meetings, office). Rooms are named + carry
// metadata (capacity/status/present) so each area's purpose is clear from its entrance label.
const FLOOR_ZONES: Record<number, OfficeZone[]> = {
  1: [
    { name: 'Games Lounge', type: 'SOCIAL', x: 40, y: 60, w: 360, h: 380 },
    { name: 'Meeting Room', type: 'MEETING_ROOM', x: 440, y: 60, w: 290, h: 360, capacity: 6, status: 'Available', present: true },
    { name: 'Café & Social', type: 'SOCIAL', x: 440, y: 470, w: 290, h: 420 },
    { name: 'Boardroom', type: 'MEETING_ROOM', x: 40, y: 560, w: 380, h: 340, capacity: 10, status: 'Available', present: true },
    { name: 'Open Office', type: 'OPEN', x: 760, y: 90, w: 470, h: 800, capacity: 12 },
  ],
}
const DEFAULT_ZONES: OfficeZone[] = FLOOR_ZONES[1]

// Classify furniture by WHERE it sits on the map. Tile rows don't separate themes (the same
// desk/table tiles are reused everywhere), but the map author DID group furniture by area:
// office workstations on the right, the pool-table lounge top-left, the conference table bottom-left.
function furnitureRegion(x: number, y: number): string {
  if (x >= 860 && y >= 440) return 'OFFICE' // right-side workstations
  if (x < 640 && y < 440) return 'LOUNGE' // top-left pool table + lounge
  if (x < 660 && y >= 600) return 'MEETING' // bottom-left conference table
  return 'COMMON' // decor, bathrooms, screens, plants, sofas — kept on every floor
}

// Which regions each floor shows (COMMON is always on):
//  F1 Entertainment = lounge (pool), no meeting table, no office desks
//  F2 Café/Social   = the big social/meeting table, no pool, no office desks
//  F3 Office        = workstations + boardroom, no pool
// Single floor: show the real lounge (pool/sofas), the conference table and all the common decor;
// the office area is furnished by the reserved workstations, and café seating fills the gaps.
const FLOOR_REGIONS: Record<number, Set<string>> = {
  1: new Set(['COMMON', 'LOUNGE', 'MEETING']),
  2: new Set(['COMMON', 'MEETING']),
  3: new Set(['COMMON']),
}

// So no floor looks half-empty: after hiding the off-theme regions, fill the emptied space by
// CLONING the floor's signature area into it (decorative copies). Boxes are in map pixels.
const REGION_BOX: Record<string, { x: number; y: number; w: number; h: number }> = {
  LOUNGE: { x: 40, y: 30, w: 600, h: 420 }, // pool table + lounge (top-left)
  MEETING: { x: 40, y: 590, w: 640, h: 370 }, // conference table (bottom-left)
  OFFICE: { x: 840, y: 430, w: 440, h: 530 }, // workstations (right)
}
// Each floor's signature area — tiled across the WHOLE walkable floor so nothing is left bare.
const FLOOR_SIGNATURE: Record<number, string> = { 1: 'LOUNGE', 2: 'MEETING', 3: 'OFFICE' }
// Object layers to clone from, with the spritesheet key + tileset each uses.
const CLONE_LAYERS: { layer: string; key: string; ts: string }[] = [
  { layer: 'ObjectsOnCollide', key: 'office', ts: 'Modern_Office_Black_Shadow' },
  { layer: 'Objects', key: 'office', ts: 'Modern_Office_Black_Shadow' },
  { layer: 'GenericObjects', key: 'generic', ts: 'Generic' },
  { layer: 'Basement', key: 'basement', ts: 'Basement' },
  { layer: 'Chair', key: 'chairs', ts: 'chair' },
  { layer: 'Computer', key: 'computers', ts: 'computer' },
]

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
  private chairSpots: { x: number; y: number }[] = []
  // Per-person desks: a stable grid of spots on the office floor; each member gets a unique one
  // by their rank among all members, so nobody shares a desk.
  private deskSpots: { x: number; y: number }[] = []
  private memberRank = 0
  private readonly DESK_FLOOR = 1
  // The office floor's fixed workstations (PC + chair) — one reserved desk per member.
  private workstations: Phaser.GameObjects.GameObject[] = []
  private deskNameplates: Phaser.GameObjects.Container[] = []
  // One desk per member, and the office should not read as half-empty: the layout grid below has
  // 24 slots, and the workspace has more members than the old cap of 12 — which left real people
  // with no desk at all. Server-side state is allocated to match (types/Items.ts).
  private readonly DESK_COUNT = WORKSTATION_COUNT
  // Themed seating that fills floors 1 (lounge) & 2 (café) so they aren't bare.
  private themedFurniture: Record<number, Phaser.GameObjects.GameObject[]> = { 1: [], 2: [] }
  private lastStatusKey = ''
  private reservedDesks: { x: number; y: number; name: string }[] = []
  private keyK!: Phaser.Input.Keyboard.Key
  // Rooms / zones (each floor keeps its own set; `zones` points at the current floor's).
  private zones: OfficeZone[] = []
  private floorZones: Record<number, OfficeZone[]> = {}
  // Map visuals we re-theme per floor so each floor looks like a different space.
  private groundLayer?: Phaser.Tilemaps.TilemapLayer
  private tintTargets: Phaser.Physics.Arcade.StaticGroup[] = []
  private decorGroups: Record<string, Phaser.Physics.Arcade.StaticGroup> = {}
  // Every decorative furniture sprite, tagged with a region, so we can show a themed set per floor.
  private furnitureSprites: Phaser.GameObjects.GameObject[] = []
  // Solid furniture copies stamped in to fill each floor (rebuilt per floor); they collide with the
  // player so you walk around them — you can't step onto a pool table or a desk.
  private cloneGroup?: Phaser.Physics.Arcade.StaticGroup
  /** Desk PCs — interactive Computers, so they get a typed group of their own. */
  private workstationComputers?: Phaser.Physics.Arcade.StaticGroup
  // Ground-tile indices that count as real, walkable office floor (sampled under real furniture),
  // so fill-clones never land on the sky/clouds around the building.
  private floorTileIndices = new Set<number>()
  private zoneGraphics?: Phaser.GameObjects.Graphics
  private zoneLabels: Phaser.GameObjects.Text[] = []
  private currentZone: OfficeZone | null = null
  private admittedZones = new Set<string>()
  private lastKnockAt = 0
  // Doors (per zone): 'OPEN' | 'CLOSED' | 'LOCKED'
  private doorStates = new Map<string, string>()
  private doorMarkers: Phaser.GameObjects.Container[] = []
  // Multiple floors: which floor I'm on; others on a different floor are hidden.
  private floor = 1
  private otherFloors = new Map<string, number>()
  // Physical stairs on the office's bottom staircase (walkable strip x 608–1248, y ≥ 800).
  // Single floor now — no elevator/stairs, so there are no floor portals.
  private floorPortals: { x: number; y: number; dir: 'up' | 'down' }[] = []
  private floorPortalObjs: Phaser.GameObjects.GameObject[] = []
  private onPortalIdx: number | null = null
  // Spotlight / broadcast
  private spotlightId = ''
  private spotlightRing?: Phaser.GameObjects.Arc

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
    this.keyK = this.input.keyboard.addKey('K')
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
    this.groundLayer = groundLayer

    // Identity (name + avatar) comes from the user's desk; spawn at the claimed desk if any.
    const avatar = this.desk.avatarCharacter.toLowerCase()
    const spawnX = this.desk.positionX || 705
    const spawnY = this.desk.positionY || 500
    this.myPlayer = this.add.myPlayer(spawnX, spawnY, avatar, this.network.mySessionId)
    this.playerSelector = new PlayerSelector(this, 0, 0, 16, 16)

    // Solid fill-furniture group (collides with the player); refilled per floor.
    this.cloneGroup = this.physics.add.staticGroup()
    this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], this.cloneGroup)

    // Desk PCs are interactive Computers, so they need their own typed group rather than living in
    // cloneGroup as plain sprites. Created here (not in buildWorkstations) because the overlap and
    // collider below must be registered against the group before it is populated.
    this.workstationComputers = this.physics.add.staticGroup({ classType: Computer })
    this.physics.add.collider(
      [this.myPlayer, this.myPlayer.playerContainer],
      this.workstationComputers
    )

    // Chairs from the Tiled object layer.
    const chairs = this.physics.add.staticGroup({ classType: Chair })
    const chairLayer = this.map.getObjectLayer('Chair')
    chairLayer.objects.forEach((chairObj) => {
      const item = this.addObjectFromTiled(chairs, chairObj, 'chairs', 'chair') as Chair
      item.itemDirection = chairObj.properties[0].value
      this.chairSpots.push({ x: item.x, y: item.y })
      item.setData('reg', furnitureRegion(item.x, item.y))
      this.furnitureSprites.push(item)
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
      item.setData('reg', furnitureRegion(item.x, item.y))
      this.furnitureSprites.push(item)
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
    const wall = this.addGroupFromTiled('Wall', 'tiles_wall', 'FloorAndGround', false)
    const objects = this.addGroupFromTiled('Objects', 'office', 'Modern_Office_Black_Shadow', false)
    const objectsC = this.addGroupFromTiled('ObjectsOnCollide', 'office', 'Modern_Office_Black_Shadow', true)
    const generic = this.addGroupFromTiled('GenericObjects', 'generic', 'Generic', false)
    const genericC = this.addGroupFromTiled('GenericObjectsOnCollide', 'generic', 'Generic', true)
    const basement = this.addGroupFromTiled('Basement', 'basement', 'Basement', true)

    // Keep handles so we can recolour the whole environment per floor. The two decorative
    // (non-colliding) furniture groups get hidden on some floors so each floor reads differently.
    this.tintTargets = [wall, objects, objectsC, generic, genericC, basement, chairs, vendingMachines]
    this.decorGroups = { Objects: objects, GenericObjects: generic }
    // Learn which ground tiles are real floor (they sit under the map's own furniture) so the
    // per-floor fill never spills furniture onto the surrounding sky/clouds.
    this.furnitureSprites.forEach((s) => {
      const t = this.groundLayer?.getTileAtWorldXY((s as any).x, (s as any).y)
      if (t) this.floorTileIndices.add(t.index)
    })
    this.applyFloorTheme(this.floor)
    this.applyFloorFurniture(this.floor)

    this.otherPlayers = this.physics.add.group({ classType: OtherPlayer })

    // Smoothly-lerped follow camera with a small deadzone feels far less rigid.
    this.cameras.main.zoom = 1.6
    this.cameras.main.startFollow(this.myPlayer, true, 0.12, 0.12)
    this.cameras.main.setDeadzone(48, 48)

    this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], groundLayer)
    this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], vendingMachines)

    this.physics.add.overlap(
      this.playerSelector,
      [chairs, computers, this.workstationComputers, whiteboards, vendingMachines],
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

    // Where "Go to my desk" sends the player. A claimed desk wins; otherwise every member gets
    // their OWN reserved workstation on the office floor (rank-based; names fill in once the roster loads).
    this.buildWorkstations()
    this.buildThemedFurniture()
    this.deskPos = this.assignedDeskPos()

    this.addAtmosphere()
    this.startStatusSync()
    this.loadReservedDesks()
    this.loadZones()
    this.registerRoomListeners()
    this.loadFloorPortals()
    this.drawFloorPortals()
  }

  // ── Rooms / zones ────────────────────────────────────────────────────────────────────────────

  // Load room zones (admin-defined, persisted in the backend layout); fall back to sensible
  // defaults on the bundled map. Only pixel-scale zones are trusted (guards legacy tile-unit data).
  private floorZonesKey(f: number) {
    // v2: bumped so previously-saved per-floor layouts don't override the redesigned default rooms.
    return `office:zones:v2:${WORKSPACE_ID}:floor${f}`
  }
  private loadLocalFloor(f: number): OfficeZone[] | null {
    try {
      const raw = localStorage.getItem(this.floorZonesKey(f))
      if (!raw) return null
      const arr = JSON.parse(raw)
      if (Array.isArray(arr) && arr.length &&
          arr.every((z) => typeof z?.x === 'number' && typeof z?.w === 'number')) {
        return arr.map((z) => ({ name: z.name, type: z.type, x: z.x, y: z.y, w: z.w, h: z.h }))
      }
    } catch { /* ignore malformed cache */ }
    return null
  }
  // Floor 1 is shared via the backend; floors 2 & 3 persist per-floor in the browser.
  private persistCurrentFloor() {
    this.floorZones[this.floor] = this.zones
    if (this.floor !== 1) {
      try { localStorage.setItem(this.floorZonesKey(this.floor), JSON.stringify(this.zones)) } catch { /* ignore */ }
    }
  }

  private async loadZones() {
    // Floor 1 — the shared ground floor: backend layout if any, else the built-in default.
    let floor1: OfficeZone[] = FLOOR_ZONES[1].map((z) => ({ ...z }))
    try {
      const layout = await getLayout(WORKSPACE_ID)
      const backend = (layout.zones || [])
        .filter((z) => z.width > 64 && z.height > 64) // pixel-scale only
        .map((z) => ({ name: z.name, type: z.type, x: z.x, y: z.y, w: z.width, h: z.height }))
      if (backend.length) floor1 = backend
    } catch {
      /* backend layout optional — use defaults */
    }
    this.floorZones[1] = floor1
    // Floors 2 & 3 — themed, editable, remembered locally per floor.
    this.floorZones[2] = this.loadLocalFloor(2) || FLOOR_ZONES[2].map((z) => ({ ...z }))
    this.floorZones[3] = this.loadLocalFloor(3) || FLOOR_ZONES[3].map((z) => ({ ...z }))
    if (!this.scene.isActive()) return
    this.zones = this.floorZones[this.floor] || floor1
    this.drawZones()
    this.drawDoors()
  }

  // Draw each room's ENTRANCE label (name + optional capacity/status) on a small pill near the top
  // of the room. The translucent boundary rectangle is only shown while editing rooms — during
  // normal play it's hidden so the map isn't covered in debug polygons or labels over avatars.
  drawZones() {
    this.zoneGraphics?.destroy()
    this.zoneLabels.forEach((l) => l.destroy())
    this.zoneLabels = []
    const g = this.add.graphics().setDepth(1)
    for (const z of this.zones) {
      const st = zoneStyle(z.type)
      if (this.editMode) {
        g.fillStyle(st.color, 0.07)
        g.fillRoundedRect(z.x, z.y, z.w, z.h, 10)
        g.lineStyle(1.5, st.color, 0.4)
        g.strokeRoundedRect(z.x, z.y, z.w, z.h, 10)
      }
      // Name near the entrance (top-centre), with capacity/status for bookable rooms.
      let text = `${st.icon} ${z.name}`
      if (z.capacity) text += `  · ${z.capacity}`
      if (z.status) text += `  · ${z.status}`
      const t = this.add
        .text(0, 0, text, { fontFamily: 'Font_Pixel, Arial, sans-serif', fontSize: '12px', color: '#e9ecf3' })
        .setOrigin(0.5)
      const pw = t.width + 16
      const ph = 20
      const cx = z.x + z.w / 2
      const cy = z.y + 12
      const pill = this.add.graphics().setDepth(1.9)
      pill.fillStyle(0x161820, 0.82)
      pill.fillRoundedRect(cx - pw / 2, cy - ph / 2, pw, ph, 9)
      pill.lineStyle(1, st.color, 0.6)
      pill.strokeRoundedRect(cx - pw / 2, cy - ph / 2, pw, ph, 9)
      t.setPosition(cx, cy).setDepth(2)
      this.zoneLabels.push(t, pill as unknown as Phaser.GameObjects.Text)
    }
    this.zoneGraphics = g
    this.drawDoors()
  }

  // ── Doors ────────────────────────────────────────────────────────────────────────────────────

  private doorState(zoneName: string): string {
    return this.doorStates.get(zoneName) || 'OPEN'
  }

  private doorIcon(state: string): string {
    return state === 'LOCKED' ? '🔒' : state === 'CLOSED' ? '🚪' : '🚪'
  }
  private doorColor(state: string): number {
    return state === 'LOCKED' ? 0xe01e5a : state === 'CLOSED' ? 0xe8a33d : 0x2bac76
  }

  // A clickable door marker at each room's top edge; clicking cycles open → closed → locked.
  private drawDoors() {
    this.doorMarkers.forEach((m) => m.destroy())
    this.doorMarkers = []
    for (const z of this.zones) {
      const state = this.doorState(z.name)
      const x = z.x + z.w / 2
      const y = z.y
      const ring = this.add.circle(0, 0, 15, 0x161820, 0.9).setStrokeStyle(2.5, this.doorColor(state), 1)
      const icon = this.add
        .text(0, 0, this.doorIcon(state), { fontSize: '15px' })
        .setOrigin(0.5)
      const c = this.add.container(x, y, [ring, icon]).setDepth(2).setSize(30, 30)
      c.setInteractive(new Phaser.Geom.Circle(0, 0, 16), Phaser.Geom.Circle.Contains)
      c.on('pointerover', () => this.input.setDefaultCursor('pointer'))
      c.on('pointerout', () => this.input.setDefaultCursor('default'))
      c.on('pointerdown', () => this.cycleDoor(z.name))
      this.doorMarkers.push(c)
    }
  }

  // Cycle a door's state and share it with everyone.
  private cycleDoor(zoneName: string) {
    const cur = this.doorState(zoneName)
    const next = cur === 'OPEN' ? 'CLOSED' : cur === 'CLOSED' ? 'LOCKED' : 'OPEN'
    this.network.setDoor(zoneName, next)
  }

  // A door state arrived from the server (someone opened/closed/locked a room).
  private handleDoorChanged(zoneName: string, state: string) {
    if (state === 'OPEN') this.doorStates.delete(zoneName)
    else this.doorStates.set(zoneName, state)
    this.drawDoors()
    // Re-announce the room I'm in so the banner reflects the new door state.
    this.currentZone = null
    this.updateCurrentZone()
  }

  // ── Floors ───────────────────────────────────────────────────────────────────────────────────

  // Whether another player shares my floor (drives visibility + proximity voice).
  private onMyFloor(sessionId: string): boolean {
    return (this.otherFloors.get(sessionId) ?? 1) === this.floor
  }

  private applyFloorFor(sessionId: string) {
    const op = this.otherPlayerMap.get(sessionId)
    if (!op) return
    const vis = this.onMyFloor(sessionId)
    op.setVisible(vis)
    op.playerContainer?.setVisible(vis)
  }

  // Move to another floor (from the floor selector or the stairs). Others on other floors vanish.
  // Show only the furniture that belongs to this floor's theme; hide the rest (and disable any
  // collider on the hidden pieces so there are no invisible walls where furniture used to be).
  private applyFloorFurniture(floor: number) {
    const allow = FLOOR_REGIONS[floor] || FLOOR_REGIONS[1]
    this.furnitureSprites.forEach((s) => {
      const show = allow.has((s.getData('reg') as string) || 'COMMON')
      ;(s as any).setVisible?.(show)
      const body = (s as any).body
      if (body) body.enable = show
    })
    // The office floor is furnished by the fixed 20 reserved workstations; floors 1 & 2 by their
    // own themed seating. Only the current floor's set is shown.
    this.setWorkstationsVisible(floor === this.DESK_FLOOR)
    this.themedFurniture[1]?.forEach((o) => (o as any).setVisible?.(floor === 1))
    this.themedFurniture[2]?.forEach((o) => (o as any).setVisible?.(floor === 2))
  }

  // Tile the signature area across the map on a grid (no overlap → furniture clumps with walking
  // aisles between them) so every floor is furnished without becoming a maze.
  private tileFloor(src: { x: number; y: number; w: number; h: number }, tint: number) {
    const stepX = Math.max(180, src.w)
    const stepY = Math.max(180, src.h)
    for (let gy = 24; gy < this.map.heightInPixels - 24; gy += stepY) {
      for (let gx = 24; gx < this.map.widthInPixels - 24; gx += stepX) {
        this.cloneBox(src, gx - src.x, gy - src.y, tint)
      }
    }
  }

  // Stamp SOLID copies of every furniture object inside `src` at an (dx,dy) offset. Copies collide
  // with the player, only land on real walkable floor, and never block the desk or the stairs.
  private cloneBox(src: { x: number; y: number; w: number; h: number }, dx: number, dy: number, tint: number) {
    for (const cfg of CLONE_LAYERS) {
      const layer = this.map.getObjectLayer(cfg.layer)
      if (!layer) continue
      let firstgid: number
      try { firstgid = this.map.getTileset(cfg.ts).firstgid } catch { continue }
      for (const o of layer.objects) {
        const ox = o.x! + o.width! * 0.5
        const oy = o.y! - o.height! * 0.5
        if (ox < src.x || ox >= src.x + src.w || oy < src.y || oy >= src.y + src.h) continue
        const nx = ox + dx
        const ny = oy + dy
        // Only place on real office floor — skip walls, gaps, and the surrounding sky/clouds.
        const t = this.groundLayer?.getTileAtWorldXY(nx, ny)
        if (!t || t.collides || !this.floorTileIndices.has(t.index)) continue
        // Keep my desk, wherever I'm standing, and the staircases clear so I'm never boxed in.
        if (Phaser.Math.Distance.Between(nx, ny, this.deskPos.x, this.deskPos.y) < 80) continue
        if (this.myPlayer && Phaser.Math.Distance.Between(nx, ny, this.myPlayer.x, this.myPlayer.y) < 70) continue
        if (this.floorPortals.some((p) => Phaser.Math.Distance.Between(nx, ny, p.x, p.y) < 72)) continue
        const img = this.cloneGroup!.create(nx, ny, cfg.key, o.gid! - firstgid) as Phaser.Physics.Arcade.Sprite
        img.setDepth(ny).setTint(tint)
      }
    }
  }

  // Give each floor a distinct look on the shared map: recolour the floor + furniture and hide
  // some decorative furniture, so the three floors don't feel identical.
  private applyFloorTheme(floor: number) {
    // Subtle per-floor wash on top of the different furniture (F2 cool, F3 warm, F1 neutral).
    const tint = floor === 2 ? 0xd6e4ff : floor === 3 ? 0xffe9cf : 0xffffff
    this.groundLayer?.forEachTile((t) => { t.tint = tint })
    this.tintTargets.forEach((g) => g.getChildren().forEach((c) => (c as any).setTint?.(tint)))
  }

  changeFloor(n: number) {
    if (n === this.floor || n < 1 || n > 3) return
    this.floor = n
    // Swap to this floor's own layout (each floor is a different space) and repaint it.
    this.zones = this.floorZones[n] || (this.floorZones[n] = FLOOR_ZONES[n].map((z) => ({ ...z })))
    this.currentZone = null
    this.network.setFloor(n)
    this.otherPlayerMap.forEach((_op, id) => this.applyFloorFor(id))
    this.applyFloorTheme(n)
    this.applyFloorFurniture(n)
    this.drawZones()
    this.drawDoors()
    if (this.editMode) this.buildEditHandles()
    // Arrive beside the floor-navigation point (the "elevator") on a walkable tile, so you never
    // land inside furniture or a wall. Desk claim + multiplayer identity are untouched.
    const p = this.floorPortals[0]
    if (p && this.myPlayer) {
      let sx = p.x
      let sy = p.y - 52
      const t = this.groundLayer?.getTileAtWorldXY(sx, sy)
      if (!t || t.collides) { sx = p.x + 44; sy = p.y }
      this.myPlayer.setPosition(sx, sy)
      this.myPlayer.setVelocity(0, 0)
      this.myPlayer.playerContainer.setPosition(sx, sy - 30)
      this.myPlayer.setDepth(sy)
      this.network.updatePlayer(sx, sy, this.myPlayer.anims.currentAnim.key)
    }
    this.cameras.main.flash(240, 20, 30, 45)
    phaserEvents.emit(Event.FLOOR_CHANGED, n)
  }

  currentFloor() {
    return this.floor
  }

  // Clean teleport-pad markers for the stairs: a soft pulsing glow, a crisp chevron,
  // and a tidy label pill — styled to fit the pixel-art office.
  // Stair-pad positions are draggable in edit mode and remembered per workspace, so an admin can
  // place them exactly on this map's staircase once instead of us guessing pixel coordinates.
  private floorPortalsKey() {
    return `office:floorPortals:${WORKSPACE_ID}`
  }
  private loadFloorPortals() {
    try {
      const raw = localStorage.getItem(this.floorPortalsKey())
      if (!raw) return
      const saved = JSON.parse(raw) as { x: number; y: number }[]
      if (Array.isArray(saved) && saved.length === this.floorPortals.length) {
        saved.forEach((s, i) => {
          if (typeof s?.x === 'number' && typeof s?.y === 'number') {
            this.floorPortals[i].x = s.x
            this.floorPortals[i].y = s.y
          }
        })
      }
    } catch {
      /* ignore malformed cache */
    }
  }
  private saveFloorPortals() {
    try {
      const data = this.floorPortals.map((p) => ({ x: p.x, y: p.y }))
      localStorage.setItem(this.floorPortalsKey(), JSON.stringify(data))
    } catch {
      /* storage may be unavailable */
    }
  }

  private drawFloorPortals() {
    this.floorPortalObjs.forEach((o) => o.destroy())
    this.floorPortalObjs = []
    for (const p of this.floorPortals) {
      const color = p.dir === 'up' ? 0x5b8def : 0x8b5cf6
      const up = p.dir === 'up'

      // Floor disc (like a lit pad) + a faint pulsing halo.
      const halo = this.add.circle(p.x, p.y, 21, color, 0.14).setDepth(0.5)
      const disc = this.add
        .circle(p.x, p.y, 15, color, 0.92)
        .setStrokeStyle(2, 0xffffff, 0.85)
        .setDepth(0.6)
      this.tweens.add({
        targets: halo,
        scale: { from: 0.85, to: 1.35 },
        alpha: { from: 0.28, to: 0 },
        duration: 1500,
        repeat: -1,
        ease: 'Sine.easeOut',
      })

      // Crisp chevron drawn as a triangle (no emoji), white on the disc.
      const chevron = up
        ? this.add.triangle(p.x, p.y + 1, 0, 6, 8, -5, -8, -5, 0xffffff)
        : this.add.triangle(p.x, p.y - 1, 0, -6, 8, 5, -8, 5, 0xffffff)
      chevron.setDepth(0.7)

      // Minimal label pill above the pad, sized to its text.
      const text = this.add
        .text(0, 0, up ? 'Floor up' : 'Floor down', {
          fontFamily: 'Font_Pixel, Arial, sans-serif',
          fontSize: '11px',
          color: '#ffffff',
        })
        .setOrigin(0.5)
      const pw = text.width + 20
      const ph = 20
      const pill = this.add.graphics()
      pill.fillStyle(0x1a1c26, 0.94)
      pill.fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 10)
      pill.lineStyle(1.5, color, 0.9)
      pill.strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 10)
      const label = this.add.container(p.x, p.y - 34, [pill, text]).setDepth(0.7)

      this.floorPortalObjs.push(halo, disc, chevron, label)
    }
  }

  // Each frame: if I step onto a stair pad, change floor once (reset when I leave it).
  private checkFloorPortals() {
    let idx: number | null = null
    for (let i = 0; i < this.floorPortals.length; i++) {
      const p = this.floorPortals[i]
      if (Phaser.Math.Distance.Between(this.myPlayer.x, this.myPlayer.y, p.x, p.y) < 34) {
        idx = i
        break
      }
    }
    if (idx !== null && this.onPortalIdx === null) {
      this.onPortalIdx = idx
      const dir = this.floorPortals[idx].dir
      const next = dir === 'up' ? this.floor + 1 : this.floor - 1
      if (next >= 1 && next <= 3) this.changeFloor(next)
      else this.cameras.main.shake(120, 0.004) // already at the top/bottom floor
    } else if (idx === null) {
      this.onPortalIdx = null
    }
  }

  // Which zone (if any) contains a point.
  private zoneAt(x: number, y: number): OfficeZone | null {
    for (const z of this.zones) {
      if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z
    }
    return null
  }

  // Is a private zone currently occupied by someone other than me?
  private zoneOccupiedByOthers(z: OfficeZone): boolean {
    let occupied = false
    this.otherPlayerMap.forEach((op) => {
      if (op.x >= z.x && op.x <= z.x + z.w && op.y >= z.y && op.y <= z.y + z.h) occupied = true
    })
    return occupied
  }

  // Called each frame: detect the room the local player is standing in and announce changes.
  private updateCurrentZone() {
    const z = this.zoneAt(this.myPlayer.x, this.myPlayer.y)
    if (z === this.currentZone) return
    this.currentZone = z
    if (!z) {
      phaserEvents.emit(Event.ROOM_CHANGED, null)
      return
    }
    const st = zoneStyle(z.type)
    const door = this.doorState(z.name)
    // A room needs knocking if its door is closed/locked OR it's a private Focus room — and it's
    // occupied by someone else and I haven't been admitted.
    const gated = door !== 'OPEN' || st.knock
    const needsKnock = gated && !this.admittedZones.has(z.name) && this.zoneOccupiedByOthers(z)
    phaserEvents.emit(Event.ROOM_CHANGED, {
      name: z.name,
      type: z.type,
      label: `${st.icon} ${z.name}`,
      knock: gated,
      needsKnock,
      door,
      present: !!z.present,
      capacity: z.capacity,
      status: z.status,
    })
  }

  // Knock on the private room I'm standing in (from pressing K or the banner button).
  knockCurrentZone() {
    const z = this.currentZone
    if (!z) return
    const gated = this.doorState(z.name) !== 'OPEN' || zoneStyle(z.type).knock
    if (!gated) return
    if (this.admittedZones.has(z.name)) return
    const now = this.time.now
    if (now - this.lastKnockAt < 4000) return // rate-limit knocking
    this.lastKnockAt = now
    this.network.knock(z.name, z.x, z.y, z.w, z.h)
    this.cameras.main.flash(160, 60, 90, 160)
  }

  // Mark a room as admitted (after an occupant accepts my knock).
  admitToZone(zoneName: string) {
    this.admittedZones.add(zoneName)
    if (this.currentZone?.name === zoneName) {
      const st = zoneStyle(this.currentZone.type)
      phaserEvents.emit(Event.ROOM_CHANGED, {
        name: this.currentZone.name,
        type: this.currentZone.type,
        label: `${st.icon} ${this.currentZone.name}`,
        knock: st.knock,
        needsKnock: false,
        present: !!this.currentZone.present,
      })
    }
  }

  // ── Spotlight / broadcast ────────────────────────────────────────────────────────────────────

  private registerRoomListeners() {
    phaserEvents.on(Event.SPOTLIGHT_CHANGED, this.handleSpotlight, this)
    phaserEvents.on(Event.KNOCK_RESPONSE, this.handleKnockResponse, this)
    phaserEvents.on(Event.DOOR_CHANGED, this.handleDoorChanged, this)
    this.events.once('shutdown', () => {
      phaserEvents.off(Event.SPOTLIGHT_CHANGED, this.handleSpotlight, this)
      phaserEvents.off(Event.KNOCK_RESPONSE, this.handleKnockResponse, this)
      phaserEvents.off(Event.DOOR_CHANGED, this.handleDoorChanged, this)
    })
  }

  private handleSpotlight(sessionId: string) {
    this.spotlightId = sessionId || ''
    if (!this.spotlightId) {
      this.spotlightRing?.destroy()
      this.spotlightRing = undefined
      return
    }
    if (!this.spotlightRing) {
      this.spotlightRing = this.add
        .circle(0, 0, 34, 0xffd24a, 0.12)
        .setStrokeStyle(3, 0xffd24a, 0.9)
        .setDepth(0.5)
    }
  }

  private handleKnockResponse(_fromName: string, zoneName: string, accepted: boolean) {
    if (accepted) {
      this.admitToZone(zoneName)
      this.cameras.main.flash(200, 40, 130, 90)
    }
  }

  // ── Admin layout editor (rooms/zones) ────────────────────────────────────────────────────────

  private editHandles: Phaser.GameObjects.Rectangle[] = []
  private editMode = false

  // The current rooms (a copy) so the React editor can populate its form.
  getZones(): OfficeZone[] {
    return this.zones.map((z) => ({ ...z }))
  }

  // Where a newly-added room should appear: centred on what the admin is currently looking at,
  // nudged per existing room so successive adds don't stack on the exact same spot.
  newRoomSpot(count: number): { x: number; y: number } {
    const view = this.cameras.main.worldView
    const cx = view.centerX + (count % 5) * 26
    const cy = view.centerY + (count % 5) * 26
    return { x: Math.round(cx - 120), y: Math.round(cy - 90) }
  }

  // Replace the CURRENT floor's rooms and repaint (live preview while the admin edits).
  setZones(zones: OfficeZone[]) {
    this.zones = zones.map((z) => ({ ...z }))
    this.persistCurrentFloor()
    this.drawZones()
    if (this.editMode) this.buildEditHandles()
  }

  // Enter/leave edit mode: in edit mode every room becomes drag-to-move.
  setEditMode(on: boolean) {
    this.editMode = on
    if (on) this.buildEditHandles()
    else {
      this.editHandles.forEach((h) => h.destroy())
      this.editHandles = []
    }
  }

  private buildEditHandles() {
    this.editHandles.forEach((h) => h.destroy())
    this.editHandles = []
    this.zones.forEach((z, i) => {
      // Move handle: drag anywhere in the room to reposition it.
      const rect = this.add
        .rectangle(z.x + z.w / 2, z.y + z.h / 2, z.w, z.h, 0xffffff, 0.001)
        .setStrokeStyle(2, 0xffd24a, 0.9)
        .setDepth(2)
        .setInteractive({ draggable: true, useHandCursor: true })
      this.input.setDraggable(rect)

      // Resize handle: drag the bottom-right grip to resize.
      const grip = this.add
        .rectangle(z.x + z.w, z.y + z.h, 14, 14, 0xffd24a, 1)
        .setStrokeStyle(2, 0x161820, 1)
        .setDepth(3)
        .setInteractive({ draggable: true, useHandCursor: true })
      this.input.setDraggable(grip)

      rect.on('drag', (_p: Phaser.Input.Pointer, dragX: number, dragY: number) => {
        this.zones[i].x = Math.round(dragX - this.zones[i].w / 2)
        this.zones[i].y = Math.round(dragY - this.zones[i].h / 2)
        rect.setPosition(dragX, dragY)
        grip.setPosition(this.zones[i].x + this.zones[i].w, this.zones[i].y + this.zones[i].h)
        this.drawZones()
        phaserEvents.emit(Event.ZONES_EDITED, this.getZones())
      })
      rect.on('dragend', () => this.persistCurrentFloor())
      grip.on('drag', (_p: Phaser.Input.Pointer, dragX: number, dragY: number) => {
        this.zones[i].w = Math.max(60, Math.round(dragX - this.zones[i].x))
        this.zones[i].h = Math.max(60, Math.round(dragY - this.zones[i].y))
        grip.setPosition(this.zones[i].x + this.zones[i].w, this.zones[i].y + this.zones[i].h)
        this.drawZones()
        phaserEvents.emit(Event.ZONES_EDITED, this.getZones())
      })
      // After a resize, rebuild so the move handle's hit area matches the new size.
      grip.on('dragend', () => { this.persistCurrentFloor(); this.buildEditHandles() })

      this.editHandles.push(rect, grip)
    })

    // Stair pads are draggable in edit mode too, so an admin can drop them onto the real staircase.
    this.floorPortals.forEach((p, i) => {
      const handle = this.add
        .circle(p.x, p.y, 20, 0x5bd0ef, 0.001)
        .setStrokeStyle(2, 0x5bd0ef, 0.95)
        .setDepth(3)
        .setInteractive({ draggable: true, useHandCursor: true })
      this.input.setDraggable(handle)
      handle.on('drag', (_pt: Phaser.Input.Pointer, dragX: number, dragY: number) => {
        this.floorPortals[i].x = Math.round(dragX)
        this.floorPortals[i].y = Math.round(dragY)
        handle.setPosition(dragX, dragY)
        this.drawFloorPortals()
      })
      handle.on('dragend', () => this.saveFloorPortals())
      this.editHandles.push(handle)
    })
  }

  // Toggle my own spotlight (from the HUD).
  toggleSpotlight() {
    const on = this.spotlightId !== this.network.mySessionId
    this.network.setSpotlight(on)
  }

  // Jump the camera/player to whoever is presenting.
  goToSpotlight() {
    if (!this.spotlightId || this.spotlightId === this.network.mySessionId) return
    this.goToPlayer(this.spotlightId)
  }

  // Other members' claimed desk positions — chairs there are reserved.
  private async loadReservedDesks() {
    try {
      const desks = await getWorkspaceDesks(WORKSPACE_ID)
      this.reservedDesks = desks
        .filter((d) => d.userId !== this.desk.userId && d.positionX && d.positionY)
        .map((d) => ({ x: d.positionX, y: d.positionY, name: d.fullName || `User ${d.userId}` }))
      // My reserved desk = my rank among all members (sorted by id) → a distinct workstation.
      const members = desks
        .filter((d) => d.userId)
        .map((d) => ({ userId: d.userId, name: d.fullName || `User ${d.userId}` }))
      const ids = members.map((m) => m.userId).sort((a, b) => a - b)
      this.memberRank = Math.max(0, ids.indexOf(this.desk.userId))
      if (!(this.desk.positionX && this.desk.positionY)) {
        this.deskPos = this.assignedDeskPos()
      }
      this.refreshDeskLabels(members)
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

  // A claimed desk position, else my UNIQUE grid desk (by member rank), else a chair, else the lobby.
  private assignedDeskPos(): { x: number; y: number } {
    if (this.desk.positionX && this.desk.positionY) {
      return { x: this.desk.positionX, y: this.desk.positionY }
    }
    if (this.deskSpots.length) {
      return this.deskSpots[this.memberRank % this.deskSpots.length]
    }
    if (this.chairSpots.length) {
      return this.chairSpots[Math.abs(this.desk.userId || 0) % this.chairSpots.length]
    }
    return { x: 705, y: 500 }
  }

  // Build the office floor's fixed, non-overlapping workstations (a PC + chair each). Every member
  // is reserved exactly one by rank, so nobody shares a desk. Spots avoid walls, sky and other
  // furniture so shapes never intersect.
  private buildWorkstations() {
    // Drop the previous desks' computer registrations first — the sprites are about to be
    // destroyed, and a stale computerMap entry would hand back a dead object on interaction.
    for (const [id, computer] of this.computerMap) {
      if (Number(id) >= TILED_COMPUTER_COUNT) {
        computer.clearDialogBox?.()
        this.computerMap.delete(id)
      }
    }
    this.workstations.forEach((w) => w.destroy())
    this.workstations = []
    this.deskNameplates = []
    this.deskSpots = []
    // Workstations live in the Open Office on the right side of the single floor. Five columns
    // across the ~410px-wide room rather than four, so there are comfortably more slots than the
    // workspace has members even after the clash filter rejects some.
    const cols = [800, 900, 1000, 1100, 1190]
    const rows = [180, 320, 460, 600, 740, 870]
    for (const y of rows) {
      for (const x of cols) {
        if (this.deskSpots.length >= this.DESK_COUNT) break
        // A workstation is the PC (y-20), the chair (y+12) and the nameplate (y-42) — check that
        // whole column, not just the centre point, or the desk ends up embedded in the wall.
        if (!this.isFootprintClear(x, y, 24, -50, 28)) continue
        // Never sit a desk on top of the map's own furniture — but only furniture that is actually
        // shown on the desk floor counts. The Open Office is deliberately emptied here (its OFFICE
        // region is not in FLOOR_REGIONS[DESK_FLOOR]) so that workstations can furnish it; letting
        // those hidden sprites veto placements emptied the room and then blocked refilling it,
        // which is why only 5 of 24 desks existed for a workspace with more members than that.
        const allow = FLOOR_REGIONS[this.DESK_FLOOR] || FLOOR_REGIONS[1]
        const clash = this.furnitureSprites.some((f) => {
          const region = ((f as any).getData?.('reg') as string) || 'COMMON'
          if (!allow.has(region)) return false // hidden on this floor — not in the way
          return Phaser.Math.Distance.Between(x, y, (f as any).x, (f as any).y) < 64
        })
        if (clash) continue
        this.deskSpots.push({ x, y })
      }
    }
    this.deskSpots.forEach((s, i) => {
      // Every desk PC is a real screen-share station, not scenery: walk up, press R, share.
      // Ids continue after the map's fixed computers so the two sets never collide, and the
      // server allocates state for both ranges (types/Items.ts).
      const pc = this.workstationComputers!.get(s.x, s.y - 20, 'computers', 0) as Computer
      pc.setDepth(s.y - 20)
      pc.id = String(TILED_COMPUTER_COUNT + i)
      this.computerMap.set(pc.id, pc)
      const chair = this.add.image(s.x, s.y + 12, 'chairs', 0).setDepth(s.y + 12)
      const plate = this.add.container(s.x, s.y - 42).setDepth(100000)
      this.workstations.push(pc, chair, plate)
      this.deskNameplates.push(plate)
    })
    this.setWorkstationsVisible(this.floor === this.DESK_FLOOR)
  }

  /**
   * True when a sprite's whole footprint sits on real floor.
   *
   * Sampling only the centre tile is what put desks half-inside the office wall and café tables
   * hanging over the map edge: the centre can be walkable floor while the sprite's edges — and the
   * chair/nameplate above and below it — reach into a wall or the void.
   */
  private isFootprintClear(x: number, y: number, halfW: number, top: number, bottom: number): boolean {
    // The centre must be genuine floor (floorTileIndices keeps furniture off the sky and off
    // decorative non-floor tiles).
    const centre = this.groundLayer?.getTileAtWorldXY(x, y)
    if (!centre || centre.collides || !this.floorTileIndices.has(centre.index)) return false

    // The edges only have to be walkable and real. Demanding the exact floor-tile index out here
    // too is what deleted every lounge table: rugs, thresholds and patterned floor are perfectly
    // valid ground but carry different tile indices. Walls already announce themselves via
    // `collides`, and the void via a missing tile — that is all an edge sample needs to reject.
    const offsetsX = [-halfW, -halfW / 2, halfW / 2, halfW]
    const offsetsY = [top, (top + bottom) / 2, bottom]
    for (const dx of offsetsX) {
      for (const dy of offsetsY) {
        const tile = this.groundLayer?.getTileAtWorldXY(x + dx, y + dy)
        if (!tile || tile.collides) return false
      }
    }
    return true
  }

  private setWorkstationsVisible(v: boolean) {
    this.workstations.forEach((w) => {
      ;(w as any).setVisible?.(v)
      const body = (w as any).body
      if (body) body.enable = v
    })
  }

  // Fill floors 1 (lounge, dark wood tables) & 2 (café, light tables) with tidy seating clusters
  // (a table + two chairs) on a non-overlapping grid, so neither floor looks bare.
  private buildThemedFurniture() {
    this.themedFurniture[1] = this.buildSeatingGrid(0x6f4a2a, 46, 28)
    this.themedFurniture[2] = this.buildSeatingGrid(0xd8c6a4, 30, 30)
    // Reveal whichever set belongs to the floor we start on (default floor 1).
    this.themedFurniture[this.floor]?.forEach((o) => (o as any).setVisible?.(true))
  }

  private buildSeatingGrid(tableColor: number, tw: number, th: number): Phaser.GameObjects.GameObject[] {
    const out: Phaser.GameObjects.GameObject[] = []
    // Café/social seating lives on the LEFT/centre; the right side is the Open Office (workstations).
    const cols: number[] = []
    for (let x = 110; x <= 610; x += 120) cols.push(x)
    const rows: number[] = []
    for (let y = 170; y <= 860; y += 122) rows.push(y)
    for (const y of rows) {
      for (const x of cols) {
        // Keep the central corridor clear so there's always a walkable route.
        if (x >= 620 && x <= 810) continue
        // The cluster is the table plus a chair hanging off each end, so it is much wider than the
        // centre tile: check the real span or the pair ends up sunk into a wall.
        if (!this.isFootprintClear(x, y, tw / 2 + 28, -24, 24)) continue
        const clash = this.furnitureSprites.some(
          (f) => Phaser.Math.Distance.Between(x, y, (f as any).x, (f as any).y) < 50,
        )
        if (clash) continue
        if (this.floorPortals.some((p) => Phaser.Math.Distance.Between(x, y, p.x, p.y) < 70)) continue
        const g = this.add.graphics().setDepth(y).setVisible(false)
        g.fillStyle(tableColor, 1)
        g.fillRoundedRect(x - tw / 2, y - th / 2, tw, th, 7)
        g.lineStyle(2, 0x241d18, 0.35)
        g.strokeRoundedRect(x - tw / 2, y - th / 2, tw, th, 7)
        const c1 = this.add.image(x - tw / 2 - 12, y, 'chairs', 0).setDepth(y).setVisible(false)
        const c2 = this.add.image(x + tw / 2 + 12, y, 'chairs', 0).setDepth(y).setVisible(false)
        out.push(g, c1, c2)
      }
    }
    return out
  }

  // Put each member's name on their own reserved desk (sorted by id → desk index); highlight mine.
  private refreshDeskLabels(members: { userId: number; name: string }[]) {
    const sorted = [...members].sort((a, b) => a.userId - b.userId)
    this.deskNameplates.forEach((plate, i) => {
      plate.removeAll(true)
      const m = sorted[i]
      const mine = !!m && m.userId === this.desk.userId
      const text = this.add
        .text(0, 0, mine ? 'Your desk' : m ? m.name : 'Open desk', {
          fontFamily: 'Font_Pixel, Arial, sans-serif',
          fontSize: '10px',
          color: mine ? '#ffffff' : '#cfd3db',
        })
        .setOrigin(0.5)
      const pw = text.width + 14
      const bg = this.add.graphics()
      bg.fillStyle(mine ? 0x2bac76 : 0x1a1c26, 0.95)
      bg.fillRoundedRect(-pw / 2, -9, pw, 18, 9)
      plate.add([bg, text])
    })
    this.setWorkstationsVisible(this.floor === this.DESK_FLOOR)
  }

  // Teleport the player back to their own desk (invoked from the office HUD). Unclaimed desks live
  // on the office floor, so switch there first; a claimed desk keeps whatever floor you're on.
  goToMyDesk() {
    if (!this.myPlayer) return
    const claimed = !!(this.desk.positionX && this.desk.positionY)
    if (!claimed && this.floor !== this.DESK_FLOOR) this.changeFloor(this.DESK_FLOOR)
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

  // Depth + polish: a proximity voice ring on the floor and a camera vignette. The ring is kept
  // very subtle so it hints at the voice range without visually dominating the room.
  private addAtmosphere() {
    this.voiceZone = this.add
      .circle(this.myPlayer.x, this.myPlayer.y, VOICE_ZONE_RADIUS, 0x5b8def, 0.006)
      .setStrokeStyle(1, 0x5b8def, 0.06)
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
  ): Phaser.Physics.Arcade.StaticGroup {
    const group = this.physics.add.staticGroup()
    const objectLayer = this.map.getObjectLayer(objectLayerName)
    const firstgid = this.map.getTileset(tilesetName).firstgid
    objectLayer.objects.forEach((object) => {
      const actualX = object.x! + object.width! * 0.5
      const actualY = object.y! - object.height! * 0.5
      const frameIdx = object.gid! - firstgid
      const item = group.get(actualX, actualY, key, frameIdx).setDepth(actualY)
      // Tag furniture by region so we can show only what fits each floor's theme (walls stay).
      if (key === 'office' || key === 'generic' || key === 'basement') {
        item.setData('reg', furnitureRegion(actualX, actualY))
        this.furnitureSprites.push(item)
      }
    })
    if (this.myPlayer && collidable)
      this.physics.add.collider([this.myPlayer, this.myPlayer.playerContainer], group)
    return group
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
    // Play the anim they are ALREADY in, rather than leaving the constructor's idle default:
    // 'anim' only arrives via onChange, which fires on later updates — so anyone sitting when we
    // joined rendered standing on their chair until they next moved.
    if (newPlayer.anim) otherPlayer.anims.play(newPlayer.anim, true)
    otherPlayer.setStatusColor(newPlayer.status)
    otherPlayer.setCustomStatus(newPlayer.statusEmoji, newPlayer.statusText)
    this.otherPlayers.add(otherPlayer)
    this.otherPlayerMap.set(id, otherPlayer)
    this.otherFloors.set(id, (newPlayer as any).floor ?? 1)
    this.applyFloorFor(id) // hide players who aren't on my floor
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
    if (field === 'floor') {
      this.otherFloors.set(id, Number(value))
      this.applyFloorFor(id)
      return
    }
    const otherPlayer = this.otherPlayerMap.get(id)
    otherPlayer?.updateOtherPlayer(field, value)
  }

  private handlePlayersOverlap(myPlayer, otherPlayer) {
    // Proximity voice/video is no longer opened from here.
    //
    // room-service owns the decision now: the office server feeds it avatar positions, it clusters
    // whoever is within reach into one Agora channel (VoiceGrouping) and pushes VOICE_GROUP_CHANGED,
    // which VoiceService reconciles. Calling PeerJS on overlap as well would put every nearby pair
    // on two media paths at once and you would hear each other twice.
    //
    // The overlap callback stays registered because the physics body is still the thing that
    // decides "near", and floor-aware UI hangs off it.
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

      // Room awareness: announce the zone the player is in; knock on private rooms with K.
      this.updateCurrentZone()
      this.checkFloorPortals()
      if (Phaser.Input.Keyboard.JustDown(this.keyK)) this.knockCurrentZone()

      // Keep the golden spotlight ring under whoever is currently presenting.
      if (this.spotlightRing && this.spotlightId) {
        const target =
          this.spotlightId === this.network.mySessionId
            ? this.myPlayer
            : this.otherPlayerMap.get(this.spotlightId)
        if (target) {
          this.spotlightRing.setPosition(target.x, target.y + 8)
          this.spotlightRing.setStrokeStyle(3, 0xffd24a, 0.6 + Math.abs(Math.sin(t / 350)) * 0.4)
        }
      }

      // Voice zone follows the player, pulses, and turns green when another
      // person is within range (i.e. you're in earshot / voice-connected).
      if (this.voiceZone) {
        this.voiceZone.setPosition(this.myPlayer.x, this.myPlayer.y)
        let someoneInRange = false
        this.otherPlayerMap.forEach((op, id) => {
          if (!this.onMyFloor(id)) return // different floor → not in earshot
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
