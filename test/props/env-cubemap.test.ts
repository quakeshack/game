import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { createInertGameApi } from '../../../../../test/support/entityMocks.ts';

const { entityClasses } = await import('../../GameAPI.ts');
const { EnvCubemapEntity } = await import('../../entity/props/Misc.ts');

void describe('EnvCubemapEntity', () => {
  void test('is registered under the classname the map editors place', () => {
    assert.ok(entityClasses.includes(EnvCubemapEntity));
    assert.equal(EnvCubemapEntity.classname, 'env_cubemap');
  });

  void test('removes itself on spawn, the engine reads the probe from the entity lump', () => {
    const gameAPI = createInertGameApi();
    const entity = new EnvCubemapEntity(null, gameAPI).initializeEntity();
    let removed = false;

    entity.remove = (): void => {
      removed = true;
    };
    entity.assignInitialData({ origin: '1 2 3', size: '128' });
    entity.spawn();

    assert.ok(removed);
  });
});
