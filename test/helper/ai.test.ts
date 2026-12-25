import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import Vector from '../../../../shared/Vector.ts';
import {
  createGameTrace,
  createInertEdict,
  createInertGameApi,
  createMutableEngineApi,
  type EntityConstructor,
  type MutableEngineApi,
} from '../../../../../test/support/entityMocks.ts';

import { damage, flags, items, worldType } from '../../Defs.ts';
import type BaseEntityClass from '../../entity/BaseEntity.ts';
import type BaseMonster from '../../entity/monster/BaseMonster.ts';

await import('../../GameAPI.ts');
const { QuakeEntityAI } = await import('../../helper/AI.ts');
const { default: BaseEntity } = await import('../../entity/BaseEntity.ts');
const { default: OgreEntity } = await import('../../entity/monster/Ogre.ts');
const { default: ShamblerEntity } = await import('../../entity/monster/Shambler.ts');
const { ArmySoldierMonster } = await import('../../entity/monster/Soldier.ts');
const { PlayerEntity } = await import('../../entity/Player.ts');

/** A monster whose scheduled thinks are recorded instead of queued. */
type ObservedMonster = BaseMonster & { _scheduledThinkArgs: unknown[] | undefined; engine: MutableEngineApi };

/**
 * The AI a monster thinks with.
 * @param monster The monster.
 * @returns Its Quake AI.
 */
function aiOf(monster: ObservedMonster): InstanceType<typeof QuakeEntityAI> {
  assert.ok(monster._ai instanceof QuakeEntityAI);
  return monster._ai;
}

/**
 * Create the minimal engine surface required by the AI harness.
 * @returns Mock engine API, with the members a test replaces writable.
 */
function createMockEngine(): MutableEngineApi {
  return createMutableEngineApi({
    GetPHS() {
      return null;
    },
    GetAreaForPoint() {
      return 0;
    },
    AreasConnected() {
      return true;
    },
    NavigateAsync() {
      return Promise.resolve(null);
    },
    StartParticles() {},
    ConsoleDebug() {},
    eventBus: {
      publish() {},
    },
  });
}

/**
 * Create shared game-wide AI state for the harness.
 * @returns Mock game AI state.
 */
function createMockGameAI(): object {
  return {
    _sightEntity: null,
    _sightEntityTime: 0,
    _sightEntityLastOrigin: new Vector(),
  };
}

/**
 * Create a monster fixture with a minimal engine API.
 * @param MonsterClass The kind of monster, an ogre unless a test needs another one.
 * @returns The monster.
 */
function createMonsterFixture(MonsterClass: EntityConstructor<BaseMonster> = OgreEntity): ObservedMonster {
  const edict = createInertEdict();
  const engine = createMockEngine();

  const gameAPI = createInertGameApi({
    time: 1,
    coop: 0,
    worldspawn: {
      worldtype: worldType.MEDIEVAL,
    },
    gameAI: createMockGameAI(),
  }, engine);

  const entity = new MonsterClass(edict, gameAPI).initializeEntity() as ObservedMonster;
  edict.entity = entity;

  entity.health = 200;
  entity.origin = new Vector();
  entity.view_ofs = new Vector();
  entity.angles = new Vector();
  entity.enemy = null;
  entity.goalentity = null;
  entity.movetarget = null;
  entity.show_hostile = 0;
  entity.spawnflags = 0;
  entity.effects = 0;
  entity.flags = 0;
  entity.ideal_yaw = 0;
  entity.attack_finished = 0;
  entity.nextthink = 0;
  entity.yaw_speed = 20;
  entity.pausetime = Infinity;
  entity.sightSound = () => {};
  entity.thinkRun = () => {};
  entity.thinkStand = () => {};
  entity.thinkWalk = () => {};
  entity._scheduleThink = (...args: unknown[]) => {
    entity._scheduledThinkArgs = args;
  };
  entity.attackFinished = (delay: number) => {
    entity.attack_finished = gameAPI.time + delay;
  };
  entity.getNextBestClient = () => null;

  return entity;
}

/**
 * Create a player fixture compatible with the monster AI routines.
 * @returns Mock player entity.
 */
function createPlayerFixture(): InstanceType<typeof PlayerEntity> {
  const edict = createInertEdict();
  const engine = createMockEngine();

  const gameAPI = createInertGameApi({
    time: 0,
    coop: 0,
    worldspawn: {
      worldtype: worldType.MEDIEVAL,
    },
    gameAI: createMockGameAI(),
    stats: {
      sendToPlayer() {},
    },
  }, engine);

  const player = new PlayerEntity(edict, gameAPI).initializeEntity();
  edict.entity = player;

  player.health = 100;
  player.origin = new Vector(64, 0, 0);
  player.view_ofs = new Vector(0, 0, 22);
  player.flags = flags.FL_CLIENT;
  player.effects = 0;
  player.items = 0;
  player.show_hostile = 0;

  return player;
}

void describe('QuakeEntityAI._isVisible', () => {
  void test('treats a clear ignoreMonsters traceline as visible even when no entity is returned', () => {
    const entity = createMonsterFixture();
    const target = createMonsterFixture();

    entity.engine.Traceline = () => createGameTrace({
      fraction: 1.0,
      contents: { inOpen: false, inWater: false },
    });

    assert.equal(aiOf(entity)._isVisible(target), true);
  });

  void test('rejects blocked sight lines when the trace stops short', () => {
    const entity = createMonsterFixture();
    const target = createMonsterFixture();

    entity.engine.Traceline = () => createGameTrace({
      fraction: 0.5,
      contents: { inOpen: false, inWater: false },
    });

    assert.equal(aiOf(entity)._isVisible(target), false);
  });
});

void describe('QuakeEntityAI.findTarget', () => {
  void test('acquires a visible player and schedules a run state', () => {
    const monster = createMonsterFixture();
    const player = createPlayerFixture();

    monster.getNextBestClient = () => player;
    monster.engine.Traceline = () => createGameTrace({
      fraction: 1.0,
      contents: { inOpen: false, inWater: false },
    });

    const found = aiOf(monster).findTarget();

    assert.equal(found, true);
    assert.equal(monster.enemy, player);
    assert.equal(monster.goalentity, player);
    assert.equal(monster.show_hostile, monster.game.time + 1.0);
    assert.deepEqual(monster.game.gameAI._sightEntityLastOrigin, player.origin);
    assert.equal(monster._scheduledThinkArgs?.[0], monster.game.time + 0.05);
    assert.equal(typeof monster._scheduledThinkArgs?.[1], 'function');
    assert.equal(monster._scheduledThinkArgs?.[2], 'animation-state-machine');
  });

  void test('rejects invisible players before visibility and range checks', () => {
    const monster = createMonsterFixture();
    const player = createPlayerFixture();

    player.items = items.IT_INVISIBILITY;

    let visibilityChecks = 0;
    monster.getNextBestClient = () => player;
    monster.engine.Traceline = () => {
      visibilityChecks += 1;
      return createGameTrace({
        fraction: 1.0,
        contents: { inOpen: false, inWater: false },
      });
    };

    const found = aiOf(monster).findTarget();

    assert.equal(found, false);
    assert.equal(monster.enemy, null);
    assert.equal(visibilityChecks, 0);
  });

  void test('ignores undefined client lookups without throwing', () => {
    const monster = createMonsterFixture();

    // A client lookup that answers undefined instead of null, which the engine's callers may do.
    monster.getNextBestClient = (() => undefined) as unknown as () => null;

    assert.doesNotThrow(() => {
      assert.equal(aiOf(monster).findTarget(), false);
    });
    assert.equal(monster.enemy, null);
  });
});

/**
 * A monster that is after the player, as it is when another monster's stray shot hits it.
 * @param MonsterClass The kind of monster.
 * @returns The monster and the player it is after.
 */
function createMonsterHuntingPlayer(MonsterClass: EntityConstructor<BaseMonster> = OgreEntity): { monster: ObservedMonster; player: InstanceType<typeof PlayerEntity> } {
  const monster = createMonsterFixture(MonsterClass);
  const player = createPlayerFixture();

  monster.enemy = player;
  monster.goalentity = player;

  return { monster, player };
}

void describe('QuakeEntityAI.reactToDamage', () => {
  void test('puts up with friendly fire from a monster of its own kind', () => {
    const { monster, player } = createMonsterHuntingPlayer();
    const otherOgre = createMonsterFixture();

    aiOf(monster).reactToDamage(otherOgre);

    assert.equal(monster.enemy, player);
  });

  void test('soldiers shoot back at soldiers, the one kind that does not put up with its own', () => {
    const { monster } = createMonsterHuntingPlayer(ArmySoldierMonster);
    const otherSoldier = createMonsterFixture(ArmySoldierMonster);

    aiOf(monster).reactToDamage(otherSoldier);

    assert.equal(monster.enemy, otherSoldier);
  });

  void test('does not turn on itself when it hurts itself, such as in lava', () => {
    const { monster, player } = createMonsterHuntingPlayer();

    aiOf(monster).reactToDamage(monster);

    assert.equal(monster.enemy, player);
  });

  void test('goes back to the player after infighting two other monsters in a row', () => {
    // the second infight used to replace the remembered player with the first monster, so the player was forgotten
    const { monster, player } = createMonsterHuntingPlayer();
    const shambler = createMonsterFixture(ShamblerEntity);
    const soldier = createMonsterFixture(ArmySoldierMonster);

    aiOf(monster).reactToDamage(shambler);
    aiOf(monster).reactToDamage(soldier);
    assert.equal(monster.enemy, soldier);

    shambler.health = 0;
    soldier.health = 0;
    monster.engine.Traceline = () => createGameTrace();
    monster.checkAttack = () => null;
    monster.moveToGoal = () => true;

    aiOf(monster).run(10);

    assert.equal(monster.enemy, player);
  });
});

/** Something a game adds that is neither player nor monster, but fights: a turret for example. */
class CombatProp extends BaseEntity {
  static override classname = 'test_combat_prop';

  override isCombatTarget(): boolean {
    return true;
  }
}

/** Something that can hurt a monster and does not fight: a trap for example. */
class TrapProp extends BaseEntity {
  static override classname = 'test_trap_prop';
}

/**
 * Create an entity that hurts a monster.
 * @param PropClass The kind of entity.
 * @returns The entity, alive.
 */
function createPropFixture(PropClass: EntityConstructor): BaseEntityClass {
  const edict = createInertEdict();
  const prop = new PropClass(edict, createInertGameApi()).initializeEntity();

  edict.entity = prop;
  prop.health = 100;

  return prop;
}

void describe('QuakeEntityAI and a combat target that is neither player nor monster', () => {
  /** @returns A monster in a place without walls, that never gets to attack. */
  function createPassiveHunter(): ReturnType<typeof createMonsterHuntingPlayer> {
    const hunt = createMonsterHuntingPlayer();

    hunt.monster.engine.Traceline = () => createGameTrace();
    hunt.monster.checkAttack = () => null;
    hunt.monster.moveToGoal = () => true;

    return hunt;
  }

  void test('turns on it when it is hurt, stays on it while it lives, and goes back to its player when it is dead', () => {
    const { monster, player } = createPassiveHunter();
    const turret = createPropFixture(CombatProp);

    aiOf(monster).reactToDamage(turret);
    aiOf(monster).run(10);

    assert.equal(monster.enemy, turret, 'run() used to drop every enemy that was neither player nor monster');

    turret.health = 0;
    aiOf(monster).run(10);

    assert.equal(monster.enemy, player);
  });

  void test('ignores what hurt it when that is no combat target', () => {
    const { monster, player } = createPassiveHunter();
    const trap = createPropFixture(TrapProp);

    aiOf(monster).reactToDamage(trap);
    assert.equal(monster.enemy, player);

    aiOf(monster).foundTarget(trap);
    assert.equal(monster.enemy, player);
  });
});

void describe('QuakeEntityAI and an attacker that holds itself back', () => {
  void test('stays with its enemy as long as the attacker does not provoke it', () => {
    const { monster, player } = createMonsterHuntingPlayer();
    const turret = createPropFixture(CombatProp);
    let isHoldingBack = true;
    turret.provokes = () => !isHoldingBack;

    aiOf(monster).reactToDamage(turret);
    assert.equal(monster.enemy, player);

    isHoldingBack = false;
    aiOf(monster).reactToDamage(turret);
    assert.equal(monster.enemy, turret);
  });

  void test('knows since when it has its enemy, and being hurt by the same one again does not start that over', () => {
    const { monster } = createMonsterHuntingPlayer();
    const turret = createPropFixture(CombatProp);

    monster.game.time = 50;
    aiOf(monster).reactToDamage(turret);
    monster.game.time = 53;
    aiOf(monster).reactToDamage(turret);
    aiOf(monster).foundTarget(turret);

    assert.equal(aiOf(monster).enemySince, 50);
  });
});

void describe('BaseMonster damage reaction', () => {
  void test('a monster that does not flinch still starts running at the player who hurt it', () => {
    // the pain handler used to pick the enemy without starting the run state, so a shambler shot while
    // standing or walking its path kept doing so with the player as its enemy, and never looked for it again
    const shambler = createMonsterFixture(ShamblerEntity);
    const player = createPlayerFixture();
    shambler.takedamage = damage.DAMAGE_AIM; // as spawning it would
    let ranAtEnemy = false;
    shambler.thinkRun = () => {
      ranAtEnemy = true;
    };

    const originalRandom = Math.random;
    Math.random = () => 0.99; // 0.99 * 400 is more than the damage, so it does not flinch
    try {
      player.damage(shambler, 10);
    } finally {
      Math.random = originalRandom;
    }

    assert.equal(shambler.enemy, player);
    assert.equal(shambler._scheduledThinkArgs?.[2], 'animation-state-machine');
    const runThink = shambler._scheduledThinkArgs?.[1] as (this: BaseMonster, entity: BaseMonster) => void;
    runThink.call(shambler, shambler);
    assert.equal(ranAtEnemy, true);
  });
});

void describe('QuakeEntityAI hive mind', () => {
  void test('infighting does not move where monsters think the player is', () => {
    // foundTarget wrote any new enemy's position there, so a brawl redirected every monster chasing the player
    const { monster } = createMonsterHuntingPlayer();
    const shambler = createMonsterFixture(ShamblerEntity);
    shambler.origin = new Vector(900, 900, 0);
    monster.game.gameAI._sightEntityLastOrigin.set(new Vector(100, 0, 0));

    aiOf(monster).reactToDamage(shambler);

    assert.deepEqual([...monster.game.gameAI._sightEntityLastOrigin], [100, 0, 0]);
  });

  void test('a monster woken by another one heads where the player was last seen, not where it is', () => {
    const monster = createMonsterFixture();
    const sightMonster = createMonsterFixture();
    const player = createPlayerFixture();
    sightMonster.origin = new Vector(0, 64, 0);
    sightMonster.enemy = player;
    sightMonster.show_hostile = Infinity;
    monster.game.gameAI._sightEntity = sightMonster;
    monster.game.gameAI._sightEntityTime = monster.game.time;
    monster.game.gameAI._sightEntityLastOrigin.set(new Vector(500, 0, 0));

    // the monster that saw the player is in view, the player itself behind a wall
    const playerEye = player.origin.copy().add(player.view_ofs);
    monster.engine.Traceline = (_start: Vector, end: Vector) => createGameTrace({
      fraction: end.equals(playerEye) ? 0.5 : 1.0,
      contents: { inOpen: false, inWater: false },
    });

    assert.equal(aiOf(monster).findTarget(), true);
    assert.equal(monster.enemy, player);
    assert.deepEqual([...aiOf(monster).navigator.lastKnownOrigin!], [500, 0, 0]);
  });
});
