import {
  attn,
  channel,
  content,
  cvarFlags,
  effect,
  flags,
  hull,
  intermissionMode,
  modelFlags,
  moveType,
  solid,
  waterlevel,
} from '../../shared/Defs.ts';

export {
  attn,
  channel,
  content,
  cvarFlags,
  effect,
  flags,
  hull,
  intermissionMode,
  modelFlags,
  moveType,
  solid,
  waterlevel,
};

/**
 * Range values.
 */
export enum range {
  RANGE_MELEE = 0,
  RANGE_NEAR = 1,
  RANGE_MID = 2,
  RANGE_FAR = 3,
}

/**
 * Deadflag values.
 */
export enum dead {
  DEAD_NO = 0,
  DEAD_DYING = 1,
  DEAD_DEAD = 2,
  DEAD_RESPAWNABLE = 3,
}

/**
 * Takedamage values.
 */
export enum damage {
  DAMAGE_NO = 0,
  DAMAGE_YES = 1,
  DAMAGE_AIM = 2,
}

/**
 * Player items and weapons.
 */
export enum items {
  IT_AXE = 4096,
  IT_SHOTGUN = 1,
  IT_SUPER_SHOTGUN = 2,
  IT_NAILGUN = 4,
  IT_SUPER_NAILGUN = 8,
  IT_GRENADE_LAUNCHER = 16,
  IT_ROCKET_LAUNCHER = 32,
  IT_LIGHTNING = 64,
  IT_KEY1 = 131072,
  IT_KEY2 = 262144,
  IT_INVISIBILITY = 524288,
  IT_INVULNERABILITY = 1048576,
  IT_SUIT = 2097152,
  IT_QUAD = 4194304,
  IT_SHELLS = 256,
  IT_NAILS = 512,
  IT_ROCKETS = 1024,
  IT_CELLS = 2048,
  IT_ARMOR1 = 8192,
  IT_ARMOR2 = 16384,
  IT_ARMOR3 = 32768,
  IT_SUPERHEALTH = 65536,
  IT_SIGIL1 = 1 << 26,
  IT_SIGIL2 = 1 << 27,
  IT_SIGIL3 = 1 << 28,
  IT_SIGIL4 = 1 << 29,
}

const itemValues = Object.values(items).filter((value): value is items => typeof value === 'number');

/** All items combined into a single bitmask. */
export const allItems = itemValues.reduce((accumulator, value) => accumulator | value, 0);

export const deathType = Object.freeze({
  NONE: null,
  FALLING: 'falling',
} as const);

/**
 * Worldspawn worldtype values.
 */
export enum worldType {
  MEDIEVAL = 0,
  RUNES = 1,
  BASE = 2,
}

/**
 * Indexed palette colors used by gore and HUD effects.
 */
export const colors = Object.freeze({
  DUST: 0,
  BLOOD: 73,
  FIRE: 75,
  SPARK: 225,
  HUD_AMMO_NORMAL: 240,
  HUD_AMMO_WARNING: 250,
  HUD_CSHIFT_BONUSFLASH: 192,
  HUD_CSHIFT_DAMAGE: 193,
  HUD_CSHIFT_SECRET: 128,
  HUD_CSHIFT_POWERUP_QUAD: 208,
  HUD_CSHIFT_POWERUP_INVULN: 250,
  HUD_CSHIFT_POWERUP_SUIT: 192,
  HUD_CSHIFT_POWERUP_INVIS: 15,
  HUD_RANKING_TEXT: 240,
  HUD_RANKING_BACKGROUND: 16,
});

/**
 * Spawnflag bit values.
 */
export enum spawnflags {
  SPAWNFLAG_NOT_EASY = 256,
  SPAWNFLAG_NOT_MEDIUM = 512,
  SPAWNFLAG_NOT_HARD = 1024,
  SPAWNFLAG_NOT_DEATHMATCH = 2048,
}

/**
 * Decal identifiers.
 */
export enum decals {
  DECAL_BULLETHOLE = 1,
  DECAL_AXEHIT = 2,
}

/**
 * Client event opcodes emitted by the game code.
 * Custom client events should use opcodes above 100 to avoid conflicts with built-in events.
 */
export enum clientEvent {
  /** brief HUD bonus flash (void) */
  BONUS_FLASH = 1,
  /** HUD damage flash (void) @deprecated use DAMAGE_RECEIVED instead */
  DAMAGE_FLASH = 2,
  /** stats updated (slot: string, value: number, sourceEdict?: ServerEdict|number) */
  STATS_UPDATED = 3,
  /** stats initialized (slot: string, value: number) */
  STATS_INIT = 4,
  /** notify item pick up (itemEntity: object|null, itemNames: string[], netname: string|null, pickupItems: number) */
  ITEM_PICKED = 5,
  /** change the active weapon (weapon: number) */
  WEAPON_SELECTED = 6,
  /** report a player kill (victimEdictId: number|null, attackerEdictId: number|null, weapon: number, items: number) */
  OBITUARY = 7,
  /** start intermission (message: string|null, origin: Vector, angles: Vector) */
  INTERMISSION_START = 8,
  /** place a decal (origin: Vector, normal: Vector, texture: decals) */
  EMIT_DECAL = 9,
  /** arbitrary HUD message (message: string, color: Vector, duration: number) */
  HUD_MESSAGE = 10,
  /** damage received (damageReceived: number, armorLost: number, attackOrigin: Vector) */
  DAMAGE_RECEIVED = 11,
  /** launch a client-only gib (model: string, origin: Vector, velocity: Vector) */
  EMIT_GIB = 12,
  /** release a burst of client-only bubbles (origin: Vector, count: number) */
  EMIT_BUBBLES = 13,
  /** a rocket or grenade explodes, with its light and sound (origin: Vector) */
  EMIT_EXPLOSION = 14,
  /** a spawn explodes, with the explosion sound (origin: Vector) */
  EMIT_TAR_EXPLOSION = 15,
  /** a nail hits something, with a tink or a ricochet (origin: Vector) */
  EMIT_SPIKE_IMPACT = 16,
  /** a super nail hits something, with a tink or a ricochet (origin: Vector) */
  EMIT_SUPERSPIKE_IMPACT = 17,
  /** a shotgun pellet or a laser hits something, silently (origin: Vector) */
  EMIT_GUNSHOT = 18,
  /** a scrag's spit hits something, with its sound (origin: Vector) */
  EMIT_WIZARD_SPIKE_IMPACT = 19,
  /** lava splashes up (origin: Vector) */
  EMIT_LAVA_SPLASH = 20,
  /** something teleports in (origin: Vector) */
  EMIT_TELEPORT_SPLASH = 21,
  /** a beam (lightning) from an entity, replacing its last one (shooterEdictId: number, model: string, start: Vector, end: Vector) */
  EMIT_BEAM = 22,
  /** the shareware episode ended: show what the registered game has, Quake's sell screen (void) */
  SELL_SCREEN = 23,
  /** test hook; arbitrary arguments (any...) */
  TEST_EVENT = 254,
}

/**
 * Return the client event bus topic for a client event opcode.
 * @returns The client event topic string, as a literal type when the opcode is one.
 */
export function clientEventName<Opcode extends number>(eventId: Opcode): `client.event-received.${Opcode}` {
  return `client.event-received.${eventId}`;
}
