import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import Vector from '../../../../shared/Vector.ts';
import { asClientEngineAPI, createMockClientEngine, type MockClientEngine } from './fixtures.ts';

const { clientEvent, clientEventName } = await import('../../Defs.ts');
await import('../../GameAPI.ts');
const { EffectEvents } = await import('../../client/EffectEvents.ts');

/**
 * Effect events listening on a mock engine, with the chances they draw taken from a list.
 * @param chances What `random()` returns, in order; once they run out it says 0.5.
 * @returns The mock engine, whose bus the test publishes on.
 */
function listen(chances: number[] = []): MockClientEngine {
  const engine = createMockClientEngine({ Time: { local: 10 } });
  const remaining = [...chances];

  new EffectEvents(asClientEngineAPI(engine), () => remaining.shift() ?? 0.5).init();

  return engine;
}

/**
 * @returns The names of the sounds the engine played at a place.
 */
function soundsPlayedAt(engine: MockClientEngine): string[] {
  return engine.soundsAt.map(({ sound }) => sound.name);
}

void describe('EffectEvents nail impacts', () => {
  void test('a nail tinks four times in five, else ricochets, ric3 twice as often as ric1 or ric2, as Quake picked', () => {
    const counts: Record<string, number> = {};

    // Every pair of the two draws, each in the middle of its bucket: rand() % 5, then rand() & 3.
    for (let first = 0; first < 5; first++) {
      for (let second = 0; second < 4; second++) {
        const engine = listen([(first + 0.5) / 5, (second + 0.5) / 4]);

        engine.eventBus.publish(clientEventName(clientEvent.EMIT_SPIKE_IMPACT), new Vector(1, 2, 3));

        for (const name of soundsPlayedAt(engine)) {
          counts[name] = (counts[name] ?? 0) + 1;
        }
      }
    }

    assert.deepEqual(counts, {
      'weapons/tink1.wav': 16,
      'weapons/ric1.wav': 1,
      'weapons/ric2.wav': 1,
      'weapons/ric3.wav': 2,
    });
  });

  void test('a super nail sounds the same, with twice the particles', () => {
    const engine = listen([0.9]);

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_SUPERSPIKE_IMPACT), new Vector(1, 2, 3));

    assert.deepEqual(engine.effectCalls, [{ name: 'ParticleBurst', args: [new Vector(1, 2, 3), 0, 20] }]);
    assert.deepEqual(soundsPlayedAt(engine), ['weapons/tink1.wav']);
    assert.deepEqual(Array.from(engine.soundsAt[0]!.origin), [1, 2, 3]);
  });

  void test('a gunshot throws up particles and stays silent, as in Quake', () => {
    const engine = listen();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_GUNSHOT), new Vector(1, 2, 3));

    assert.deepEqual(engine.effectCalls, [{ name: 'ParticleBurst', args: [new Vector(1, 2, 3), 0, 20] }]);
    assert.deepEqual(soundsPlayedAt(engine), []);
  });
});

void describe('EffectEvents explosions', () => {
  void test('a rocket\'s explosion has a light that shrinks for half a second, and its sound', () => {
    const lights: Array<Record<string, unknown>> = [];
    const engine = createMockClientEngine({
      Time: {
        local: 10,
      },
      AllocateDynamicLight(entityId: number) {
        const light = { entityId };
        lights.push(light);
        return light;
      },
    });

    new EffectEvents(asClientEngineAPI(engine)).init();
    engine.eventBus.publish(clientEventName(clientEvent.EMIT_EXPLOSION), new Vector(1, 2, 3));

    assert.deepEqual(engine.effectCalls.map(({ name }) => name), ['Explosion']);
    assert.deepEqual(lights, [{ entityId: 0, origin: new Vector(1, 2, 3), radius: 350, die: 10.5, decay: 300 }]);
    assert.deepEqual(soundsPlayedAt(engine), ['weapons/r_exp3.wav']);
  });

  void test('a spawn\'s explosion has its own particles and the same sound, without a light', () => {
    const engine = listen();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_TAR_EXPLOSION), new Vector(1, 2, 3));

    assert.deepEqual(engine.effectCalls.map(({ name }) => name), ['BlobExplosion']);
    assert.deepEqual(soundsPlayedAt(engine), ['weapons/r_exp3.wav']);
  });
});

void describe('EffectEvents beams', () => {
  void test('draws the beam from the shooter with the model the server names', () => {
    const engine = listen();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_BEAM), 7, 'progs/bolt2.mdl', new Vector(0, 0, 0), new Vector(100, 0, 0));

    assert.deepEqual(engine.effectCalls, [{ name: 'Beam', args: [7, 'progs/bolt2.mdl', new Vector(0, 0, 0), new Vector(100, 0, 0)] }]);
  });
});
