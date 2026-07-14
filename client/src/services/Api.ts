/**
 * Backend REST client for the forked SkyOffice client (workspace-service/INTEGRATION.md §3).
 *
 * The client is entered with a JWT + workspaceId taken from the URL query string — the website
 * (user-service login + workspace pick) redirects here with `?token=…&workspaceId=…`. For local
 * development they fall back to Vite env vars. Every call goes through the API gateway, which
 * validates the token and injects the trusted identity headers downstream.
 */

const params = new URLSearchParams(window.location.search)

/**
 * Gateway base URL (the gateway routes /api/workspace, /api/chat, /api/rooms to the services).
 *
 * Derived from the browser's own hostname at runtime so the office is reachable from ANY device on
 * the LAN: a phone that loaded http://<host-ip>:5000 must call http://<host-ip>:8080, not its own
 * localhost. An explicit VITE_API_URL still wins for a real deployment, but a baked-in
 * localhost/127.0.0.1 is ignored — it would point every remote device back at itself.
 */
const configuredApiUrl = import.meta.env.VITE_API_URL as string | undefined
export const API_BASE_URL: string =
  configuredApiUrl && !/localhost|127\.0\.0\.1/.test(configuredApiUrl)
    ? configuredApiUrl
    : `${window.location.protocol}//${window.location.hostname}:8080`

/** The signed user-service JWT (carries the userId claim the backend keys on). */
export const TOKEN: string = params.get('token') || import.meta.env.VITE_DEMO_TOKEN || ''

/** The workspace to enter. */
export const WORKSPACE_ID: number = Number(
  params.get('workspaceId') || import.meta.env.VITE_DEMO_WORKSPACE_ID || 0
)

export function hasCredentials(): boolean {
  return TOKEN !== '' && WORKSPACE_ID > 0
}

async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  })
  if (!res.ok) {
    throw new ApiError(res.status, `GET ${path} failed: HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

// ── Response shapes (subset of the workspace-service DTOs the client consumes) ─────────────────

export interface LayoutTileset {
  name: string
  imageUrl: string
  firstGid: number
  tileWidth: number
  tileHeight: number
  columns: number
  tileCount: number
}

export interface LayoutLayer {
  name: string
  layerIndex: number
  collides: boolean
  data: number[] // row-major gids, length = mapWidth * mapHeight
}

export interface LayoutZone {
  type: string // MEETING_ROOM | FOCUS_AREA | SOCIAL | TEAM | OPEN
  name: string
  x: number
  y: number
  width: number
  height: number
  voiceRoomId: string | null
  proximityRadius: number | null
}

export interface LayoutSpawnPoint {
  x: number
  y: number
  label: string | null
  isDefault: boolean
}

export interface Layout {
  workspaceId: number
  tileSize: number
  mapWidth: number
  mapHeight: number
  layoutVersion: number
  tilesets: LayoutTileset[]
  layers: LayoutLayer[]
  zones: LayoutZone[]
  spawnPoints: LayoutSpawnPoint[]
}

export interface MapObject {
  id: number
  type: string // COMPUTER | WHITEBOARD
  label: string
  positionX: number
  positionY: number
  roomId: string
  capacity: number
  isActive: boolean
}

export interface MyDesk {
  id: number
  userId: number
  fullName: string
  avatarCharacter: string // ADAM | ASH | LUCY | NANCY
  positionX: number
  positionY: number
  role: string
  status?: string
  statusEmoji?: string
  statusCustomText?: string
}

/** The full floorplan: tiles, tilesets, zones, spawn points (INTEGRATION.md §3, D2). */
export async function getLayout(workspaceId: number): Promise<Layout> {
  const layout = await apiGet<Layout>(`/api/workspace/${workspaceId}/layout`)
  // The backend serialises each layer's gid array as a JSON string; Phaser's tilemap needs a real
  // number[]. Without this the string is consumed char-by-char as gids and the floor renders as
  // garbage (the ASCII codes of "[412, 412, ...]").
  for (const layer of layout.layers) {
    if (typeof (layer.data as unknown) === 'string') {
      layer.data = JSON.parse(layer.data as unknown as string)
    }
  }
  return layout
}

/** Interactive objects — computers and whiteboards — with positions and stable roomIds. */
export function getMapObjects(workspaceId: number): Promise<MapObject[]> {
  return apiGet<MapObject[]>(`/api/workspace/${workspaceId}/map-objects`)
}

/** The caller's own desk: spawn point, avatar, and name (replaces the typed login dialog). */
export function getMyDesk(workspaceId: number): Promise<MyDesk> {
  return apiGet<MyDesk>(`/api/workspace/${workspaceId}/desks/me`)
}

export interface WorkspaceDesk {
  id: number
  userId: number
  fullName: string
  positionX: number
  positionY: number
}

/** All members' desks (with claimed positions) — used to reserve desks in the office. */
export async function getWorkspaceDesks(workspaceId: number): Promise<WorkspaceDesk[]> {
  const page = await apiGet<{ content: WorkspaceDesk[] }>(
    `/api/workspace/${workspaceId}/desks?page=0&size=100`,
  )
  return page.content ?? []
}

/** Claim/move my desk to (x, y) so others can't sit there. */
export async function claimDesk(workspaceId: number, deskId: number, x: number, y: number): Promise<void> {
  const res = await fetch(`${API_BASE_URL}/api/workspace/${workspaceId}/desks/${deskId}/position`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ positionX: Math.round(x), positionY: Math.round(y) }),
  })
  if (!res.ok) throw new ApiError(res.status, `claim desk failed: HTTP ${res.status}`)
}

/** An editable office room (world-pixel coords) used by the admin layout editor. */
export interface ZoneEdit {
  type: string // MEETING_ROOM | FOCUS_AREA | SOCIAL | TEAM | OPEN
  name: string
  x: number
  y: number
  width: number
  height: number
}

/**
 * Persist the office's rooms (ADMIN only). PUT /layout is a full replace, so we GET the current
 * layout, swap in the edited zones, and echo everything else back. Layer `data` is a JSON string
 * on the wire but getLayout() parses it to a number[], so re-stringify before sending.
 * Retries once on a 409 (a concurrent admin bumped the version).
 */
export async function saveZones(workspaceId: number, zones: ZoneEdit[]): Promise<Layout> {
  const put = async () => {
    const layout = await getLayout(workspaceId)
    const body = {
      expectedVersion: layout.layoutVersion,
      tileSize: layout.tileSize,
      mapWidth: layout.mapWidth,
      mapHeight: layout.mapHeight,
      mapGeometry: null,
      tilesets: layout.tilesets,
      layers: layout.layers.map((l) => ({
        name: l.name,
        layerIndex: l.layerIndex,
        collides: l.collides,
        data: typeof (l.data as unknown) === 'string' ? l.data : JSON.stringify(l.data),
      })),
      zones: zones.map((z) => ({
        type: z.type,
        name: z.name.trim() || 'Room',
        x: Math.round(z.x),
        y: Math.round(z.y),
        width: Math.round(z.width),
        height: Math.round(z.height),
        voiceRoomId: null,
        proximityRadius: null,
      })),
      spawnPoints: layout.spawnPoints,
    }
    return fetch(`${API_BASE_URL}/api/workspace/${workspaceId}/layout`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  let res = await put()
  if (res.status === 409) res = await put() // stale version — refetch and retry once
  if (!res.ok) throw new ApiError(res.status, `save layout failed: HTTP ${res.status}`)
  return getLayout(workspaceId)
}
