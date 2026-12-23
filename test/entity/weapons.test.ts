import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { EventDelivery } from '../../../../shared/EventDelivery.ts';
import Vector from '../../../../shared/Vector.ts';
import { createEntityStub, createInertEngineApi, createInertGameApi } from '../../../../../test/support/entityMocks.ts';
import { statesOf } from '../../../../../test/support/entityStates.ts';
import { serializableFieldsOf } from '../../../../../test/support/serialization.ts';

await import('../../GameAPI.ts');

const { clientEvent, solid } = await import('../../Defs.ts');

const weaponsModule = await import('../../entity/Weapons.ts');

const { Backpack, Laser, Spike, Superspike } = weaponsModule;

void describe('Weapons projectile helpers', () => {
  void test('registers Backpack ammo and weapon fields through serializer decorators', () => {
    const serializableFields = serializableFieldsOf(Backpack);

    assert.equal(Array.isArray(serializableFields), true);
    assert.equal(serializableFields?.includes('ammo_shells'), true);
    assert.equal(serializableFields?.includes('ammo_nails'), true);
    assert.equal(serializableFields?.includes('ammo_rockets'), true);
    assert.equal(serializableFields?.includes('ammo_cells'), true);
    assert.equal(serializableFields?.includes('items'), true);
    assert.equal(serializableFields?.includes('weapon'), true);
  });

  void test('inherits the shared explosion state chain on projectile classes', () => {
    Spike._initStates();

    const states = statesOf(Spike);

    assert.equal(states.s_explode1.keyframe, 0);
    assert.equal(states.s_explode1.nextState, 's_explode2');
    assert.equal(states.s_explode5.nextState, 's_explode6');
    assert.equal(states.s_explode6.nextState, null);
    assert.equal(typeof states.s_explode6.handler, 'function');
  });

  void test('keeps spike speed serializable while helper wrappers stay runtime-only', () => {
    const spike = new Spike(null, createInertGameApi()).initializeEntity();
    const serialized = spike.serialize();

    assert.equal(spike.speed, 0);
    assert.ok('_damageInflictor' in spike);
    assert.ok('speed' in serialized);
    assert.ok(!('_damageInflictor' in serialized), '_damageInflictor should not be serialized');
    assert.ok(!('_explosions' in serialized), '_explosions should not be serialized');
  });
});

void describe('BaseSpike impacts', () => {
  for (const [Projectile, impactEvent] of [
    [Spike, clientEvent.EMIT_SPIKE_IMPACT],
    [Superspike, clientEvent.EMIT_SUPERSPIKE_IMPACT],
    [Laser, clientEvent.EMIT_GUNSHOT],
  ] as const) {
    void test(`a ${Projectile.classname} hitting a wall broadcasts its impact where it hit, after the entity updates`, () => {
      const events: Array<{ delivery: EventDelivery; eventCode: number; args: unknown[] }> = [];
      const engine = createInertEngineApi({
        DetermineStaticWorldContents() {
          return 0;
        },
        BroadcastClientEvent(delivery: EventDelivery, eventCode: number, ...args: unknown[]): void {
          events.push({ delivery, eventCode, args: args.map((arg) => (arg instanceof Vector ? Array.from(arg) : arg)) });
        },
      });
      const projectile = new Projectile(null, createInertGameApi({}, engine)).initializeEntity();
      const wall = createEntityStub({ solid: solid.SOLID_BSP, takedamage: 0, health: 0, equals: () => false });

      projectile.owner = createEntityStub({ classname: 'player' });
      projectile.solid = solid.SOLID_BBOX;
      projectile.origin.setTo(1, 2, 3);
      projectile.lazyRemove = () => {};
      projectile.startSound = () => {};
      projectile.touch(wall);

      assert.deepEqual(events, [{ delivery: EventDelivery.effect, eventCode: impactEvent, args: [[1, 2, 3]] }]);
    });
  }
});
