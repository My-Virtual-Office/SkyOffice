export enum ItemType {
  CHAIR,
  COMPUTER,
  WHITEBOARD,
  VENDINGMACHINE,
}

/**
 * How many interactive objects exist, shared by the client (which renders them) and the server
 * (which allocates one state entry per id). Both sides key these by index, so the two MUST agree:
 * a client id the server never allocated silently no-ops on interaction.
 *
 * Computers come from two places, numbered in this order:
 *   ids [0, TILED_COMPUTER_COUNT)                     — the fixed ones drawn in map.json
 *   ids [TILED_COMPUTER_COUNT, COMPUTER_COUNT)        — one per generated workstation desk
 * The server allocating a few spare entries is harmless; a client outrunning it is not.
 */
export const TILED_COMPUTER_COUNT = 5

/** Upper bound on generated desks; the real count is lower wherever the map is already furnished. */
export const WORKSTATION_COUNT = 30

export const COMPUTER_COUNT = TILED_COMPUTER_COUNT + WORKSTATION_COUNT

export const WHITEBOARD_COUNT = 3
