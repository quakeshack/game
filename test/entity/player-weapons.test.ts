import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { PlayerEntity as Player } from '../../entity/Player.ts';
import { statesOf } from '../../../../../test/support/entityStates.ts';
import { serializableFieldsOf } from '../../../../../test/support/serialization.ts';

await import('../../GameAPI.ts');

const defsModule = await import('../../Defs.ts');
const playerModule = await import('../../entity/Player.ts');

const { items, waterlevel } = defsModule;
const { PlayerEntity } = playerModule;

PlayerEntity._initStates();

/**
 * Create a player-like object for weapon selection tests.
 * @param overrides Field overrides for the mock player.
 * @returns Mock player state.
 */
function createWeaponSelectionPlayer(overrides: Record<string, unknown> = {}) {
  return {
    items: items.IT_AXE,
    ammo_shells: 0,
    ammo_nails: 0,
    ammo_rockets: 0,
    ammo_cells: 0,
    waterlevel: waterlevel.WATERLEVEL_NONE,
    weapon: 0,
    ...overrides,
  };
}

/**
 * The player methods run on stand-ins that carry just the members the method reads.
 * @param standIn The object the method runs on.
 * @returns The same object, typed as the player the method expects.
 */
function asPlayer(standIn: object): Player {
  // A real player needs an edict and a whole game; chooseBestWeapon and applyBackpack read a handful of fields.
  return standIn as unknown as Player;
}

void describe('PlayerEntity save state', () => {
  void test('registers player-specific state through serializer decorators', () => {
    const serializableFields = serializableFieldsOf(PlayerEntity);

    assert.equal(serializableFields?.includes('_spawnParameters'), true);
    assert.equal(serializableFields?.includes('weapon'), true);
    assert.equal(serializableFields?.includes('invincible_sound_time'), true);
    assert.equal(serializableFields?.includes('_modelIndex'), true);
  });
});

void describe('PlayerEntity state machine', () => {
  void test('standing and running loops wrap correctly', () => {
    const states = statesOf(PlayerEntity);

    assert.equal(states.player_stand5.nextState, 'player_stand1');
    assert.equal(states.player_stand_axe12.nextState, 'player_stand_axe1');
    assert.equal(states.player_run6.nextState, 'player_run1');
    assert.equal(states.player_run_axe6.nextState, 'player_run_axe1');
  });

  // A player who ran exactly along a world axis kept the standing animation.
  void test('standing turns into running for a movement along either axis, and not for a jump on the spot', () => {
    const { handler } = statesOf(PlayerEntity).player_stand1;
    const entersRunning = (velocity: number[]): boolean => {
      let entered = false;
      const player = {
        velocity,
        weaponframe: 0,
        // The stand-in has no prototype of a player, so it brings the method the state calls.
        _stateAssertStanding: Reflect.get(PlayerEntity.prototype, '_stateAssertStanding') as () => boolean,
        _enterRunningState: (): void => { entered = true; },
      };

      handler!.call(asPlayer(player), asPlayer(player));
      return entered;
    };

    assert.equal(entersRunning([0, -320, 0]), true);
    assert.equal(entersRunning([320, 0, 0]), true);
    assert.equal(entersRunning([-110, -301, 0]), true);
    assert.equal(entersRunning([0, 0, 270]), false);
  });

  void test('continuous-fire states alternate correctly', () => {
    const states = statesOf(PlayerEntity);

    assert.equal(states.player_nail1.keyframe, 'nailatt1');
    assert.equal(states.player_nail1.nextState, 'player_nail2');
    assert.equal(states.player_nail2.nextState, 'player_nail1');

    assert.equal(states.player_light1.keyframe, 'nailatt1');
    assert.equal(states.player_light1.nextState, 'player_light2');
    assert.equal(states.player_light2.nextState, 'player_light1');
  });

  void test('pain and death chains terminate and keep handlers where needed', () => {
    const states = statesOf(PlayerEntity);

    assert.equal(states.player_pain6.nextState, null);
    assert.equal(states.player_pain_axe6.nextState, null);
    assert.equal(states.player_diea11.nextState, null);
    assert.equal(states.player_die_ax9.nextState, null);

    assert.equal(typeof states.player_stand1.handler, 'function');
    assert.equal(typeof states.player_shot1.handler, 'function');
    assert.equal(typeof states.player_nail1.handler, 'function');
    assert.equal(typeof states.player_light1.handler, 'function');
  });
});

void describe('PlayerEntity weapon selection', () => {
  void test('falls back to the axe when stronger owned weapons are out of ammo', () => {
    const player = createWeaponSelectionPlayer({
      items: items.IT_AXE | items.IT_SHOTGUN | items.IT_SUPER_SHOTGUN,
    });

    assert.equal(PlayerEntity.prototype.chooseBestWeapon.call(asPlayer(player)), items.IT_AXE);
  });

  void test('skips lightning underwater and keeps the best safe weapon', () => {
    const player = createWeaponSelectionPlayer({
      items: items.IT_AXE | items.IT_ROCKET_LAUNCHER | items.IT_LIGHTNING,
      ammo_rockets: 5,
      ammo_cells: 30,
      waterlevel: waterlevel.WATERLEVEL_WAIST,
    });

    assert.equal(PlayerEntity.prototype.chooseBestWeapon.call(asPlayer(player)), items.IT_ROCKET_LAUNCHER);
  });

  void test('prefers the highest-priority usable weapon', () => {
    const player = createWeaponSelectionPlayer({
      items: items.IT_AXE | items.IT_SHOTGUN | items.IT_SUPER_NAILGUN | items.IT_GRENADE_LAUNCHER,
      ammo_shells: 25,
      ammo_nails: 20,
      ammo_rockets: 1,
    });

    assert.equal(PlayerEntity.prototype.chooseBestWeapon.call(asPlayer(player)), items.IT_GRENADE_LAUNCHER);
  });

  void test('applyBackpack caps ammo and switches to the picked weapon outside deathmatch', () => {
    const selectedWeapons: number[] = [];
    const player = {
      ...createWeaponSelectionPlayer({
        ammo_shells: 95,
        ammo_rockets: 99,
        items: items.IT_AXE | items.IT_SHOTGUN,
        weapon: items.IT_SHOTGUN,
      }),
      constructor: PlayerEntity,
      game: { deathmatch: false },
      setWeapon(this: { weapon: number }, weapon: number) {
        selectedWeapons.push(weapon);
        this.weapon = weapon;
      },
    };

    const changed = PlayerEntity.prototype.applyBackpack.call(asPlayer(player), {
      ammo_shells: 10,
      ammo_nails: 0,
      ammo_rockets: 5,
      ammo_cells: 0,
      items: items.IT_ROCKET_LAUNCHER,
      weapon: items.IT_ROCKET_LAUNCHER,
    });

    assert.equal(changed, true);
    assert.equal(player.ammo_shells, 100);
    assert.equal(player.ammo_rockets, 100);
    assert.equal(player.items & items.IT_ROCKET_LAUNCHER, items.IT_ROCKET_LAUNCHER);
    assert.deepEqual(selectedWeapons, [items.IT_ROCKET_LAUNCHER]);
  });

  void test('applyBackpack does not switch weapons when only collecting ammo for an owned weapon', () => {
    const selectedWeapons: number[] = [];
    const player = {
      ...createWeaponSelectionPlayer({
        ammo_shells: 10,
        ammo_rockets: 5,
        items: items.IT_AXE | items.IT_SHOTGUN | items.IT_ROCKET_LAUNCHER,
        weapon: items.IT_ROCKET_LAUNCHER,
      }),
      constructor: PlayerEntity,
      game: { deathmatch: false },
      setWeapon(this: { weapon: number }, weapon: number) {
        selectedWeapons.push(weapon);
        this.weapon = weapon;
      },
    };

    // item_shells pickup: no item flags, but tags along a preferred weapon (the shotgun)
    // the player already owns.
    const changed = PlayerEntity.prototype.applyBackpack.call(asPlayer(player), {
      ammo_shells: 10,
      ammo_nails: 0,
      ammo_rockets: 0,
      ammo_cells: 0,
      items: 0,
      weapon: items.IT_SHOTGUN,
    });

    assert.equal(changed, true);
    assert.equal(player.ammo_shells, 20);
    assert.deepEqual(selectedWeapons, []);
    assert.equal(player.weapon, items.IT_ROCKET_LAUNCHER);
  });

  void test('applyBackpack does not switch weapons when re-collecting an already-owned weapon', () => {
    const selectedWeapons: number[] = [];
    const player = {
      ...createWeaponSelectionPlayer({
        ammo_rockets: 5,
        items: items.IT_AXE | items.IT_ROCKET_LAUNCHER,
        weapon: items.IT_AXE,
      }),
      constructor: PlayerEntity,
      game: { deathmatch: false },
      setWeapon(this: { weapon: number }, weapon: number) {
        selectedWeapons.push(weapon);
        this.weapon = weapon;
      },
    };

    // Walking over another rocket launcher pickup while already owning one still tops up ammo.
    const changed = PlayerEntity.prototype.applyBackpack.call(asPlayer(player), {
      ammo_shells: 0,
      ammo_nails: 0,
      ammo_rockets: 5,
      ammo_cells: 0,
      items: items.IT_ROCKET_LAUNCHER,
      weapon: items.IT_ROCKET_LAUNCHER,
    });

    assert.equal(changed, true);
    assert.equal(player.ammo_rockets, 10);
    assert.deepEqual(selectedWeapons, []);
    assert.equal(player.weapon, items.IT_AXE);
  });
});
