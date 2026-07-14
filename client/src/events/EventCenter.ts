import Phaser from 'phaser'

export const phaserEvents = new Phaser.Events.EventEmitter()

export enum Event {
  PLAYER_JOINED = 'player-joined',
  PLAYER_UPDATED = 'player-updated',
  PLAYER_LEFT = 'player-left',
  PLAYER_DISCONNECTED = 'player-disconnected',
  MY_PLAYER_READY = 'my-player-ready',
  MY_PLAYER_NAME_CHANGE = 'my-player-name-change',
  MY_PLAYER_TEXTURE_CHANGE = 'my-player-texture-change',
  MY_PLAYER_VIDEO_CONNECTED = 'my-player-video-connected',
  ITEM_USER_ADDED = 'item-user-added',
  ITEM_USER_REMOVED = 'item-user-removed',
  UPDATE_DIALOG_BUBBLE = 'update-dialog-bubble',
  PLAYER_REACTION = 'player-reaction',
  // Rooms / spotlight / knock-to-enter
  ROOM_CHANGED = 'room-changed',
  SPOTLIGHT_CHANGED = 'spotlight-changed',
  KNOCK_REQUEST = 'knock-request',
  KNOCK_RESPONSE = 'knock-response',
  ZONES_EDITED = 'zones-edited',
  DOOR_CHANGED = 'door-changed',
  FLOOR_CHANGED = 'floor-changed',
}
