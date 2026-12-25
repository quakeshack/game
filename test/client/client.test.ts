import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import Vector from '../../../../shared/Vector.ts';
import type { ClientEdict, ClientEventValue } from '../../../../shared/GameInterfaces.ts';
import type { ClientGameAPI as ClientGame, Id1Clientdata } from '../../client/ClientAPI.ts';
import { asClientEngineAPI, createMockClientEngine, createMockTexture, type MockClientEngine } from './fixtures.ts';

const { clientEvent, clientEventName, effect, intermissionMode, items } = await import('../../Defs.ts');
await import('../../GameAPI.ts');

const syncModule = await import('../../client/Sync.ts');
const hudModule = await import('../../client/HUD.ts');
const clientApiModule = await import('../../client/ClientAPI.ts');

const { ClientStats, ServerInfo } = syncModule;
const { Q1HUD } = hudModule;
const { ClientGameAPI } = clientApiModule;
const { GibClientEdictHandler } = await import('../../client/entity/Gibs.ts');
const { default: Id1Menu } = await import('../../client/Menu.ts');
const { AirBubblesClientEdictHandler, BubbleClientEdictHandler } = await import('../../client/entity/Bubbles.ts');

type Hud = InstanceType<typeof Q1HUD>;

/** The HUD state that tests read and set, which the HUD keeps to itself. */
class HudInspector extends Q1HUD {
  static damageOf(hud: Hud) {
    return (hud as HudInspector).damage;
  }

  static intermissionOf(hud: Hud) {
    return (hud as HudInspector).intermission;
  }

  static statsOf(hud: Hud) {
    const { stats } = hud as HudInspector;
    assert.ok(stats, 'the HUD has stats after init()');
    return stats;
  }
}

/**
 * Create a minimal clientdata map for HUD and client API tests.
 * @param overrides Override values.
 * @returns Mock clientdata.
 */
function createClientdata(overrides: Partial<Id1Clientdata> = {}): Id1Clientdata {
  return {
    health: 100,
    armorvalue: 0,
    armortype: 0,
    items: 0,
    ammo_shells: 0,
    ammo_nails: 0,
    ammo_rockets: 0,
    ammo_cells: 0,
    weapon: 0,
    weaponframe: 0,
    effects: 0,
    ...overrides,
  };
}

/**
 * The game a HUD is built around: the player's clientdata and the server info.
 * @param engine The mock engine.
 * @param clientdata What the HUD reads of the player.
 * @returns The game, typed as the client game API the HUD takes.
 */
function createGame(engine: MockClientEngine, clientdata: Id1Clientdata = createClientdata()): ClientGame {
  // The HUD reads these two members of the game.
  return {
    clientdata,
    serverInfo: new ServerInfo(asClientEngineAPI(engine)),
  } as unknown as ClientGame;
}

void describe('id1 client sync', () => {
  void test('updates stats and server info from client events', () => {
    const engine = createMockClientEngine();
    const stats = new ClientStats(asClientEngineAPI(engine));
    const serverInfo = new ServerInfo(asClientEngineAPI(engine));

    engine.eventBus.publish(clientEventName(clientEvent.STATS_INIT), 'monsters_total', 13);
    engine.eventBus.publish(clientEventName(clientEvent.STATS_UPDATED), 'secrets_found', 2);
    engine.eventBus.publish('client.server-info.ready', {
      hostname: 'Shub Hub',
      coop: '1',
      deathmatch: '0',
      skill: '3',
      map: 'e1m8',
    });
    engine.eventBus.publish('client.server-info.updated', 'hostname', 'Slipgate Complex');

    assert.equal(stats.monsters_total, 13);
    assert.equal(stats.secrets_found, 2);
    assert.equal(serverInfo.hostname, 'Slipgate Complex');
    assert.equal(serverInfo.coop, '1');
    // the server info grows a field for every server cvar the engine announces
    assert.equal(Object.fromEntries(Object.entries(serverInfo)).map, 'e1m8');
  });

  void test('parses numeric stat strings and ignores non-numeric stat strings', () => {
    const engine = createMockClientEngine();
    const stats = new ClientStats(asClientEngineAPI(engine));

    engine.eventBus.publish(clientEventName(clientEvent.STATS_INIT), 'monsters_total', '13');
    engine.eventBus.publish(clientEventName(clientEvent.STATS_UPDATED), 'secrets_found', ' 2 ');
    engine.eventBus.publish(clientEventName(clientEvent.STATS_UPDATED), 'monsters_killed', 'not-a-number');

    assert.equal(stats.monsters_total, 13);
    assert.equal(stats.secrets_found, 2);
    assert.equal(stats.monsters_killed, 0);
  });
});

void describe('id1 client HUD state', () => {
  void test('restores saved vectors and stat counters when loading HUD state', () => {
    const engine = createMockClientEngine();
    const game = createGame(engine, createClientdata());
    const hud = new Q1HUD(game, asClientEngineAPI(engine));

    hud.init();
    HudInspector.damageOf(hud).time = 4;
    HudInspector.damageOf(hud).attackOrigin = new Vector(1, 2, 3);
    HudInspector.damageOf(hud).damageReceived = 9;
    HudInspector.intermissionOf(hud).running = true;
    HudInspector.intermissionOf(hud).message = 'Episode complete';
    HudInspector.intermissionOf(hud).mapCompletedTime = 17;
    HudInspector.statsOf(hud).monsters_total = 10;
    HudInspector.statsOf(hud).monsters_killed = 7;
    HudInspector.statsOf(hud).secrets_total = 5;
    HudInspector.statsOf(hud).secrets_found = 4;

    const savedState = hud.saveState();

    HudInspector.damageOf(hud).time = 0;
    HudInspector.damageOf(hud).attackOrigin = new Vector();
    HudInspector.damageOf(hud).damageReceived = 0;
    HudInspector.intermissionOf(hud).running = false;
    HudInspector.intermissionOf(hud).message = null;
    HudInspector.intermissionOf(hud).mapCompletedTime = 0;
    HudInspector.statsOf(hud).monsters_total = 0;
    HudInspector.statsOf(hud).monsters_killed = 0;
    HudInspector.statsOf(hud).secrets_total = 0;
    HudInspector.statsOf(hud).secrets_found = 0;

    hud.loadState(savedState);

    assert.ok(HudInspector.damageOf(hud).attackOrigin instanceof Vector);
    assert.deepEqual(Array.from(HudInspector.damageOf(hud).attackOrigin), [1, 2, 3]);
    assert.equal(HudInspector.damageOf(hud).damageReceived, 9);
    assert.equal(HudInspector.intermissionOf(hud).message, 'Episode complete');
    assert.equal(HudInspector.statsOf(hud).monsters_killed, 7);
  });

  void test('draws the invulnerability disc and 666 armor value', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata({
          items: items.IT_INVULNERABILITY,
          armorvalue: 42,
        }));
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'DISC'), true);
      assert.equal(engine.drawPics.filter(({ pic }) => pic.name === 'ANUM_6').length, 3);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('frees loaded HUD textures and unregisters score commands on shutdown', () => {
    const loadedTextures: Array<ReturnType<typeof createMockTexture>> = [];
    const engine = createMockClientEngine({
      LoadPicFromWad(name: string) {
        const texture = createMockTexture(name);
        loadedTextures.push(texture);
        return texture;
      },
      LoadPicFromLump(name: string) {
        const texture = createMockTexture(name, 64, 16);
        loadedTextures.push(texture);
        return texture;
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    assert.equal(loadedTextures.length > 0, true);
    assert.equal(engine.commands.has('+showscores'), true);
    assert.equal(engine.commands.has('-showscores'), true);

    Q1HUD.Shutdown(asClientEngineAPI(engine));

    assert.equal(loadedTextures.every((texture) => texture.freed), true);
    assert.equal(engine.commands.has('+showscores'), false);
    assert.equal(engine.commands.has('-showscores'), false);
  });

  void test('lists who can be heard, also during an intermission', () => {
    const names = ['Ranger', 'Grunt', 'Ogre'];
    const engine = createMockClientEngine({
      Session: { GetScore: (slot: number) => ({ isActive: true, frags: 0, name: names[slot], ping: 0, colors: 0 }) },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const hud = new Q1HUD(createGame(engine), asClientEngineAPI(engine));

      hud.init();
      engine.Voice.speakers = [2, 0];

      for (const mode of [intermissionMode.NONE, intermissionMode.FINALE]) {
        engine.Session.intermission = mode;
        engine.drawStrings.length = 0;
        hud.draw();

        const lines = engine.drawStrings.filter(({ text }) => names.some((name) => text.startsWith(name)));

        assert.deepEqual(lines.map(({ text }) => text.split(' ')[0]), ['Ogre', 'Ranger']);
        assert.ok(lines[0].y + 8 * lines[0].scale <= lines[1].y, 'the lines are apart');

        for (const { x, text, scale } of lines) {
          assert.ok(x + text.length * 8 * scale <= engine.Screen.width);
        }
      }
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('shows the solo scoreboard automatically when the player is dead', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata({ health: 0 }));
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SCOREBAR'), true);
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SBAR'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('+showscores/-showscores toggle the scoreboard through draw()', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();

      engine.drawPics.length = 0;
      hud.draw();
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SCOREBAR'), false);

      void engine.commands.get('+showscores')?.();
      engine.drawPics.length = 0;
      hud.draw();
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SCOREBAR'), true);

      void engine.commands.get('-showscores')?.();
      engine.drawPics.length = 0;
      hud.draw();
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SCOREBAR'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  // id1 starts its intermission with its own client event, not svc.intermission: the engine only takes the whole screen
  // for it, and refuses to save, when the HUD tells it.
  void test('its intermission event puts the engine into the map exit intermission, and a new map ends it', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish(clientEventName(clientEvent.INTERMISSION_START), null, new Vector(), new Vector());
      assert.equal(engine.Session.intermission, intermissionMode.MAP_EXIT);

      engine.eventBus.publish('server.spawning');
      assert.equal(engine.Session.intermission, intermissionMode.NONE);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('draws finale text from center-print during intermission', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish(clientEventName(clientEvent.INTERMISSION_START), null, new Vector(), new Vector());
      engine.eventBus.publish('client.center-print', 'Rune of Earth');
      engine.Time.local = 10;

      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'finale'), true);
      assert.equal(engine.drawStrings.some(({ text }) => text.includes('Rune of Earth')), true);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('draws engine finale text without the legacy Sbar overlay', () => {
    const engine = createMockClientEngine({
      View: {
        entityNum: 1,
        angles: new Vector(),
        origin: new Vector(),
      },
      Time: {
        game: 0,
        frame: 0.1,
        local: 0,
      },
      Session: {
        intermission: 2,
        levelName: 'end',
        maxClients: 1,
        GetScore() {
          return {
            isActive: false,
            frags: 0,
            name: '',
            ping: 0,
            colors: 0,
          };
        },
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish('client.center-print', 'The End');
  engine.Time.local = 10;
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'finale'), true);
      assert.equal(engine.drawStrings.some(({ text }) => text.includes('The End')), true);
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SBAR'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('draws engine cutscene text without the finale banner', () => {
    const engine = createMockClientEngine({
      View: {
        entityNum: 1,
        angles: new Vector(),
        origin: new Vector(),
      },
      Time: {
        game: 0,
        frame: 0.1,
        local: 0,
      },
      Session: {
        intermission: 3,
        levelName: 'end',
        maxClients: 1,
        GetScore() {
          return {
            isActive: false,
            frags: 0,
            name: '',
            ping: 0,
            colors: 0,
          };
        },
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish('client.center-print', 'You are in the slipgate complex.');
  engine.Time.local = 10;
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'finale'), false);
      assert.equal(engine.drawStrings.some(({ text }) => text.includes('You are in the slipgate complex.')), true);
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'SBAR'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('does not draw the wide mini multiplayer frag overlay anymore', () => {
    const engine = createMockClientEngine({
      Screen: {
        width: 512,
        height: 200,
      },
      View: {
        size: 100,
        entityNum: 2,
        angles: new Vector(),
        origin: new Vector(),
      },
      Time: {
        game: 0,
        frame: 0.1,
        local: 0,
      },
      Session: {
        levelName: 'dm3',
        maxClients: 3,
        GetScore(index: number) {
          return [
            { isActive: true, frags: 5, name: 'Ranger', ping: 45, colors: 0x4f },
            { isActive: true, frags: 8, name: 'Player', ping: 20, colors: 0xf4 },
            { isActive: true, frags: 2, name: 'Ogre', ping: 88, colors: 0x22 },
          ][index] ?? { isActive: false, frags: 0, name: '', ping: 0, colors: 0 };
        },
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      hud.draw();

      assert.equal(engine.drawRects.length, 0);
      assert.equal(engine.drawStrings.some(({ text, x }) => text === 'Player' && x === 372), false);
      assert.equal(engine.drawStrings.some(({ text, x }) => text === '[' && x === 324), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('shows chat through the message bag even when the status bar is hidden', () => {
    const engine = createMockClientEngine({
      Screen: {
        width: 768,
        height: 200,
      },
      View: {
        size: 120,
        entityNum: 1,
        angles: new Vector(),
        origin: new Vector(),
      },
      Time: {
        game: 0,
        frame: 0.1,
        local: 0,
      },
      Session: {
        levelName: 'dm2',
        maxClients: 2,
        GetScore(index: number) {
          return [
            { isActive: true, frags: 4, name: 'Player', ping: 20, colors: 0x4f },
            { isActive: true, frags: 3, name: 'Ranger', ping: 45, colors: 0xf4 },
          ][index] ?? { isActive: false, frags: 0, name: '', ping: 0, colors: 0 };
        },
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish('client.chat.message', 'Ranger', 'Ready?', false);
      hud.draw();

      assert.equal(engine.consolePrints.some(({ message }) => message.includes('Ranger: Ready?')), true);
      assert.equal(engine.drawStrings.some(({ text }) => text === 'Ranger: Ready?'), true);
      assert.equal(engine.sounds.length, 0);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('draws inventory ammo counts using the classic small glyph digits', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata({
          items: items.IT_SHOTGUN,
          ammo_shells: 25,
        }));
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      hud.draw();

      assert.equal(engine.drawStrings.some(({ text }) => (
        text.length === 3
        && text.charCodeAt(0) === 32
        && text.charCodeAt(1) === '2'.charCodeAt(0) - 30
        && text.charCodeAt(2) === '5'.charCodeAt(0) - 30
      )), true);
      assert.equal(engine.drawStrings.some(({ text }) => text === '025' || text === ' 25'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('draws the classic crosshair through the game HUD when enabled', () => {
    const engine = createMockClientEngine({
      View: {
        size: 100,
        rect: {
          x: 16,
          y: 8,
          width: 288,
          height: 160,
        },
      },
    }, {
      cvars: {
        crosshair: 1,
        cl_crossx: 3,
        cl_crossy: -2,
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      hud.draw();

      assert.deepEqual(engine.drawStrings, [{
        x: 163,
        y: 86,
        text: '+',
        scale: 1.0,
        color: new Vector(1.0, 1.0, 1.0),
      }]);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('does not draw the game-owned crosshair during intermission', () => {
    const engine = createMockClientEngine({
      View: {
        size: 100,
        rect: {
          x: 0,
          y: 0,
          width: 320,
          height: 200,
        },
      },
    }, {
      cvars: {
        crosshair: 1,
        cl_crossx: 0,
        cl_crossy: 0,
      },
    });

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata());
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish(clientEventName(clientEvent.INTERMISSION_START), null, new Vector(), new Vector());
      hud.draw();

      assert.equal(engine.drawStrings.some(({ text }) => text === '+'), false);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });

  void test('flashes newly picked weapon icons before settling back to the selected icon', () => {
    const engine = createMockClientEngine();

    Q1HUD.Init(asClientEngineAPI(engine));

    try {
      const game = createGame(engine, createClientdata({
          items: items.IT_SHOTGUN,
          weapon: items.IT_SHOTGUN,
          ammo_shells: 25,
        }));
      const hud = new Q1HUD(game, asClientEngineAPI(engine));

      hud.init();
      engine.eventBus.publish(clientEventName(clientEvent.ITEM_PICKED), {}, ['shotgun'], 'Shotgun', items.IT_SHOTGUN);
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'INVA1_SHOTGUN'), true);

      engine.Time.local = 1.1;
      engine.drawPics.length = 0;
      hud.draw();

      assert.equal(engine.drawPics.some(({ pic }) => pic.name.startsWith('INVA')), false);
      assert.equal(engine.drawPics.some(({ pic }) => pic.name === 'INV2_SHOTGUN'), true);
    } finally {
      Q1HUD.Shutdown(asClientEngineAPI(engine));
    }
  });
});

void describe('id1 client API', () => {
  void test('publishes client events and restores saved game state', () => {
    const engine = createMockClientEngine();
    const receivedEvents: Array<readonly ClientEventValue[]> = [];
    const receivedFieldChanges: Array<readonly ClientEventValue[]> = [];
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();

    engine.eventBus.subscribe(clientEventName(clientEvent.TEST_EVENT), (...args: readonly ClientEventValue[]) => {
      receivedEvents.push(args);
    });

    engine.eventBus.subscribe('client.clientdata.field-changed', (...args: readonly ClientEventValue[]) => {
      receivedFieldChanges.push(args);
    });

    clientGame.clientdata.health = 33;
    clientGame.serverInfo.hostname = 'Old Name';
    HudInspector.damageOf(clientGame.hud).time = 2;
    HudInspector.damageOf(clientGame.hud).damageReceived = 11;
    HudInspector.damageOf(clientGame.hud).attackOrigin = new Vector(4, 5, 6);

    const savedGame = clientGame.saveGame();

    clientGame.clientdata.health = 100;
    clientGame.serverInfo.hostname = 'New Name';
    clientGame.handleClientEvent(clientEvent.TEST_EVENT, 'alpha', 7);
    clientGame.loadGame(savedGame);

    assert.deepEqual(receivedEvents, [['alpha', 7]]);
    assert.equal(clientGame.clientdata.health, 33);
    assert.equal(clientGame.serverInfo.hostname, 'Old Name');
    assert.ok(HudInspector.damageOf(clientGame.hud).attackOrigin instanceof Vector);
    assert.deepEqual(Array.from(HudInspector.damageOf(clientGame.hud).attackOrigin), [4, 5, 6]);
    assert.equal(receivedFieldChanges.some(([field]) => field === 'health'), true);

    receivedFieldChanges.length = 0;
    clientGame.loadGame(savedGame);

    // loadGame force-replays field events even when values are unchanged so
    // game-side listeners can rebuild state after restore.
    assert.equal(receivedFieldChanges.some(([field]) => field === 'health'), true);
  });

  void test('updates the viewmodel and muzzleflash effects during the frame', () => {
    const dlight: Record<string, ClientEventValue> = {};
    const engine = createMockClientEngine({
      AllocateDynamicLight() {
        return dlight;
      },
      View: {
        entityNum: 3,
        angles: new Vector(),
        origin: new Vector(10, 20, 30),
      },
      Time: {
        game: 0,
        frame: 0.1,
        local: 10,
      },
      Session: {
        levelName: 'e1m1',
        maxClients: 1,
        GetScore() {
          return {
            isActive: false,
            frags: 0,
            name: '',
            ping: 0,
            colors: 0,
          };
        },
      },
    });
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();
    clientGame.clientdata = createClientdata({
      weapon: items.IT_SHOTGUN,
      weaponframe: 3,
      effects: effect.EF_MUZZLEFLASH,
    });

    clientGame.startFrame();

    assert.equal(clientGame.viewmodel.visible, true);
    assert.equal(clientGame.viewmodel.model?.name, 'progs/v_shot.mdl');
    assert.equal(clientGame.viewmodel.frame, 3);
    assert.deepEqual(Array.from(dlight.origin as Vector), [30, 20, 62]);
    assert.equal(dlight.minlight, 32);
    assert.equal(dlight.die, 10.2);
  });

  void test('puts the muzzle flash light at the barrel of a view model that has a tag_flash, and keeps the fixed place for one that has none', () => {
    const dlight: Record<string, ClientEventValue> = {};
    const weapon = { name: 'viewmodel' } as unknown as ClientEdict;
    const asked: unknown[] = [];
    const engine = createMockClientEngine({
      AllocateDynamicLight() {
        return dlight;
      },
      GetViewmodelEntity: () => weapon,
      GetMuzzleFlashOrigin(entity: ClientEdict, out: Vector): boolean {
        asked.push(entity);
        out.setTo(7, 8, 9);

        return true;
      },
    });
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();
    clientGame.clientdata = createClientdata({ weapon: items.IT_SHOTGUN, effects: effect.EF_MUZZLEFLASH });
    clientGame.startFrame();

    assert.deepEqual(Array.from(dlight.origin as Vector), [7, 8, 9]);
    assert.deepEqual(asked, [weapon]);

    // no weapon on screen (dead, invisible): there is no barrel to put it at, whatever the engine would answer
    asked.length = 0;
    clientGame.clientdata = createClientdata({ weapon: 0, effects: effect.EF_MUZZLEFLASH });
    clientGame.startFrame();

    assert.deepEqual(asked, []);
    assert.notDeepEqual(Array.from(dlight.origin as Vector), [7, 8, 9]);
  });

  void test('spawns a persistent client-only gib when EMIT_GIB arrives, and resolves its handler', () => {
    const engine = createMockClientEngine();
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_GIB), 'progs/gib2.mdl', new Vector(1, 2, 3), new Vector(4, 5, 6));

    assert.equal(engine.spawnedClientEntities.length, 1);

    const [gib] = engine.spawnedClientEntities;
    assert.equal(gib.classname, 'client_gib');
    assert.deepEqual(gib.options, {});
    assert.equal(gib.model?.name, 'progs/gib2.mdl');
    assert.deepEqual([...(gib.origin ?? [])], [1, 2, 3]);
    assert.deepEqual([...gib.velocity], [4, 5, 6]);
    // a fresh ClientEdict starts with Infinity angles, which would poison the tumble's quaternion math
    assert.deepEqual([...gib.angles], [0, 0, 0]);
    assert.equal(gib.spawned, true);

    assert.equal(ClientGameAPI.GetClientEdictHandler('client_gib'), GibClientEdictHandler);
  });

  void test('opens the help pages, Quake\'s sell screen, when SELL_SCREEN arrives', () => {
    const engine = createMockClientEngine();
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    Id1Menu.Init(asClientEngineAPI(engine));
    clientGame.init();

    engine.eventBus.publish(clientEventName(clientEvent.SELL_SCREEN));

    assert.equal(engine.Menu.IsOpen('help'), true);
  });

  void test('spawns delayed client-only bubbles when EMIT_BUBBLES arrives, and resolves their handler', () => {
    const engine = createMockClientEngine();
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_BUBBLES), new Vector(10, 20, 30), 3);

    assert.equal(engine.spawnedClientEntities.length, 3);
    assert.ok(engine.spawnedClientEntities.every((bubble) => bubble.classname === 'client_bubble'));
    assert.ok(engine.spawnedClientEntities.every((bubble) => bubble.model?.name === 'progs/s_bubble.spr'));
    assert.ok(engine.spawnedClientEntities.every((bubble) => bubble.spawned));

    assert.equal(ClientGameAPI.GetClientEdictHandler('client_bubble'), BubbleClientEdictHandler);
  });

  void test('draws the effects the server sends as client events, from init() on', () => {
    const engine = createMockClientEngine();
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    clientGame.init();

    engine.eventBus.publish(clientEventName(clientEvent.EMIT_TELEPORT_SPLASH), new Vector(1, 2, 3));

    assert.deepEqual(engine.effectCalls, [{ name: 'TeleportSplash', args: [new Vector(1, 2, 3)] }]);
  });

  void test('resolves the air_bubbles map entity to its client handler', () => {
    assert.equal(ClientGameAPI.GetClientEdictHandler('air_bubbles'), AirBubblesClientEdictHandler);
  });
});

void describe('id1 client game status bar', () => {
  void test('keeps 48 pixels for the status bar up to a view size of 110, 24 for the small one, none at 120', () => {
    const engine = createMockClientEngine();
    const clientGame = new ClientGameAPI(asClientEngineAPI(engine));

    assert.deepEqual([30, 90, 109, 110, 119, 120].map((viewsize) => clientGame.hudReservedHeight(viewsize)), [48, 48, 48, 24, 24, 0]);
  });
});

void describe('id1 HUD center print', () => {
  /**
   * Builds a HUD on a mock engine, with the HUD's static state initialized.
   * @returns Both.
   */
  function createHud() {
    const engine = createMockClientEngine();
    const game = createGame(engine, createClientdata());

    Q1HUD.Init(asClientEngineAPI(engine));

    const hud = new Q1HUD(game, asClientEngineAPI(engine));
    hud.init();

    return { engine, hud };
  }

  /**
   * Lists what the HUD drew as text.
   * @param engine The mock engine.
   * @returns The strings.
   */
  function drawnText(engine: MockClientEngine): string[] {
    return engine.drawStrings.map(({ text }) => text);
  }

  void test('shows what the server printed for the time of scr_centertime, centered, then lets it go', () => {
    const { engine, hud } = createHud();
    engine.Time.local = 10;

    engine.eventBus.publish('client.center-print', 'You need the gold key');
    hud.draw();
    assert.ok(drawnText(engine).includes('You need the gold key'));

    engine.drawStrings.length = 0;
    engine.Time.local = 11.9;
    hud.draw();
    assert.ok(drawnText(engine).includes('You need the gold key'), 'still up before 2 seconds');

    engine.drawStrings.length = 0;
    engine.Time.local = 12.1;
    hud.draw();
    assert.equal(drawnText(engine).includes('You need the gold key'), false);
  });

  void test('wraps at 40 characters and at newlines, as Quake does', () => {
    const { engine, hud } = createHud();
    engine.Time.local = 1;

    engine.eventBus.publish('client.center-print', `${'a'.repeat(45)}\nsecond`);
    hud.draw();

    const text = drawnText(engine);
    assert.ok(text.includes('a'.repeat(40)));
    assert.ok(text.includes('a'.repeat(5)));
    assert.ok(text.includes('second'));
  });

  void test('takes the time from the scr_centertime variable the game now owns', () => {
    const { engine, hud } = createHud();
    engine.cvarSets.length = 0;
    engine.SetCvar('scr_centertime', '5');
    engine.Time.local = 1;

    engine.eventBus.publish('client.center-print', 'hello');
    engine.Time.local = 5;
    hud.draw();

    assert.ok(drawnText(engine).includes('hello'));
  });

  void test('is cleared by a new level', () => {
    const { engine, hud } = createHud();
    engine.Time.local = 1;

    engine.eventBus.publish('client.center-print', 'hello');
    engine.eventBus.publish('server.spawning');
    hud.draw();

    assert.equal(drawnText(engine).includes('hello'), false);
  });

  void test('shows an empty print as nothing', () => {
    const { engine, hud } = createHud();
    engine.Time.local = 1;

    engine.eventBus.publish('client.center-print', 'hello');
    engine.eventBus.publish('client.center-print', '');
    hud.draw();

    assert.equal(drawnText(engine).includes('hello'), false);
  });
});

void describe('id1 HUD pause sign', () => {
  /**
   * Builds a HUD on a mock engine, with the HUD's static state initialized.
   * @returns Both.
   */
  function createHud() {
    const engine = createMockClientEngine();
    const game = createGame(engine, createClientdata());

    Q1HUD.Init(asClientEngineAPI(engine));

    const hud = new Q1HUD(game, asClientEngineAPI(engine));
    hud.init();

    return { engine, hud };
  }

  /**
   * Finds what the HUD drew of the pause sign.
   * @param engine The mock engine.
   * @returns The draws of the lump.
   */
  function pauseDraws(engine: MockClientEngine) {
    return engine.drawPics.filter(({ pic }) => pic.name.includes('pause'));
  }

  void test('shows the sign at twice its size, centered, while the server has the game paused', () => {
    const { engine, hud } = createHud();
    engine.Session.paused = true;

    hud.drawOverlay();

    const [sign] = pauseDraws(engine);
    assert.ok(sign !== undefined, 'the sign was drawn');
    assert.equal(sign.scale, 2);
    assert.equal(sign.x, (engine.Screen.width - sign.pic.width * 2) / 2);
    assert.equal(sign.y, (engine.Screen.height - 48 - sign.pic.height * 2) / 2);
  });

  void test('shows nothing while the game runs', () => {
    const { engine, hud } = createHud();

    hud.drawOverlay();

    assert.deepEqual(pauseDraws(engine), []);
  });

  void test('is switched off by showpause', () => {
    const { engine, hud } = createHud();
    engine.Session.paused = true;
    engine.SetCvar('showpause', '0');

    hud.drawOverlay();

    assert.deepEqual(pauseDraws(engine), []);
  });

  void test('is not drawn by draw(), which nohud skips', () => {
    const { engine, hud } = createHud();
    engine.Session.paused = true;

    hud.draw();

    assert.deepEqual(pauseDraws(engine), []);
  });

  void test('is not drawn in an intermission', () => {
    const { engine, hud } = createHud();
    engine.Session.paused = true;
    engine.Session.intermission = intermissionMode.FINALE;

    hud.drawOverlay();

    assert.deepEqual(pauseDraws(engine), []);
  });
});
