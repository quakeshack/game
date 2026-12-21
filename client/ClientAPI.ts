import type { BaseClientEdictHandler } from '../../../shared/ClientEdict.ts';
import type { ClientdataMap, ClientEngineAPI, ClientEventValue, ClientGameInterface, GLTexture, RefDef, StartGameInterface } from '../../../shared/GameInterfaces.ts';

import Vector from '../../../shared/Vector.ts';

import { clientEvent, clientEventName, decals, effect, items } from '../Defs.ts';
import { weaponConfig, type WeaponConfigKey } from '../entity/Weapons.ts';
import { featureFlags } from '../featureFlags.ts';
import { BubbleClientEdictHandler } from './entity/Bubbles.ts';
import { EffectEvents } from './EffectEvents.ts';
import { GibClientEdictHandler } from './entity/Gibs.ts';
import { Q1HUD, type HUDSaveState } from './HUD.ts';
import { ServerInfo, type ServerInfoSnapshot } from './Sync.ts';
import { ServerGameAPI } from '../GameAPI.ts';
import type ClientEdictHandlerRegistry from '../helper/ClientEdictHandlerRegistry.ts';
import Id1Menu, { type Id1MenuOptions } from './Menu.ts';
import { clientEvents } from '../Events.ts';

interface DecalSet {
  readonly axehit: GLTexture[];
  readonly bhole: GLTexture[];
}

interface ClientViewmodelConfig {
  visible: boolean;
  model: ReturnType<ClientEngineAPI['GetModel']> | null;
  frame: number;
}

interface ClientGameSaveData {
  clientdata: Id1Clientdata;
  serverInfo: ServerInfoSnapshot;
  hud: HUDSaveState;
}

export interface Id1Clientdata extends ClientdataMap {
  health: number;
  armorvalue: number;
  armortype: number;
  items: number;
  ammo_shells: number;
  ammo_nails: number;
  ammo_rockets: number;
  ammo_cells: number;
  weapon: WeaponConfigKey | 0;
  weaponframe: number;
  effects: number;
}

/**
 * Client-side game interface for id1.
 */
export class ClientGameAPI implements ClientGameInterface {
  /**
   * Handlers of the client entities by classname, shared with the server, which lets them
   * precache their resources. A mod that builds its own registry points this at it as well.
   */
  static _clientEdictHandlerRegistry: ClientEdictHandlerRegistry = ServerGameAPI._clientEdictHandlerRegistry;

  /** current player’s data */
  clientdata: Id1Clientdata = {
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
  };

  serverInfo: ServerInfo;

  viewmodel: ClientViewmodelConfig = {
    visible: false,
    model: null,
    frame: 0,
  };

  decals: DecalSet = {
    axehit: [],
    bhole: [],
  };

  decalEventHandler: (() => void) | null = null;

  readonly engine: ClientEngineAPI;
  readonly hud: Q1HUD;
  /** Draws the explosions, impacts, splashes and beams the server sends as client events. */
  readonly effectEvents: EffectEvents;

  protected _newHUD(): Q1HUD {
    return new Q1HUD(this, this.engine);
  }

  protected _newServerInfo(): ServerInfo {
    return new ServerInfo(this.engine);
  }

  constructor(engineAPI: ClientEngineAPI) {
    this.engine = engineAPI;

    this.hud = this._newHUD();
    this.serverInfo = this._newServerInfo();
    this.effectEvents = new EffectEvents(engineAPI);
  }

  init(): void {
    this.hud.init();
    this.effectEvents.init();

    // listeners are per-connection (`engine.eventBus` is wiped on disconnect), so they are
    // subscribed again from every init()
    clientEvents(this.engine).subscribe(clientEventName(clientEvent.EMIT_BUBBLES), (origin: Vector, count: number): void => {
      BubbleClientEdictHandler.spawnBurst(this.engine, origin, count);
    });

    clientEvents(this.engine).subscribe(clientEventName(clientEvent.EMIT_GIB), (modelName: string, origin: Vector, velocity: Vector): void => {
      GibClientEdictHandler.spawnGib(this.engine, modelName, origin, velocity);
    });

    clientEvents(this.engine).subscribe(clientEventName(clientEvent.SELL_SCREEN), (): void => {
      Id1Menu.ShowSellScreen(this.engine);
    });

    if (featureFlags.includes('draw-bullet-hole-decals')) {
      this._initDecalEvents();
    }
  }

  shutdown(): void {
    this.hud.shutdown();

    if (featureFlags.includes('draw-bullet-hole-decals')) {
      this._shutdownDecalEvents();
    }
  }

  protected _initDecalEvents(): void {
    Promise.all([
      this.engine.LoadPicFromFile('gfx/bhole1.png'),
      this.engine.LoadPicFromFile('gfx/bhole2.png'),
      this.engine.LoadPicFromFile('gfx/bhole3.png'),
      this.engine.LoadPicFromFile('gfx/bhole4.png'),
    ]).then((textures): void => {
      for (const texture of textures) {
        texture.wrapClamped();
        this.decals.bhole.push(texture);
      }
    }).catch((error: Error): void => {
      this.engine.ConsoleError(`failed to load bullet holes decal textures: ${error.message}\n`);
    });

    Promise.all([
      this.engine.LoadPicFromFile('gfx/axehit1.png'),
      this.engine.LoadPicFromFile('gfx/axehit2.png'),
      this.engine.LoadPicFromFile('gfx/axehit3.png'),
      this.engine.LoadPicFromFile('gfx/axehit4.png'),
    ]).then((textures): void => {
      for (const texture of textures) {
        texture.wrapClamped();
        this.decals.axehit.push(texture);
      }
    }).catch((error: Error): void => {
      this.engine.ConsoleError(`failed to load axehit decal textures: ${error.message}\n`);
    });

    this.decalEventHandler = clientEvents(this.engine).subscribe(clientEventName(clientEvent.EMIT_DECAL), (origin: Vector, normal: Vector, texture: decals): void => {
      switch (texture) {
        case decals.DECAL_BULLETHOLE:
          if (this.decals.bhole.length > 0) {
            this.engine.PlaceDecal(origin, normal, this.decals.bhole[Math.floor(Math.random() * this.decals.bhole.length)]);
          }
          break;

        case decals.DECAL_AXEHIT:
          if (this.decals.axehit.length > 0) {
            this.engine.PlaceDecal(origin, normal, this.decals.axehit[Math.floor(Math.random() * this.decals.axehit.length)]);
          }
          break;

        default:
          this.engine.ConsoleDebug(`EMIT_DECAL handler: unknown decal texture id: ${texture}\n`);
      }
    });
  }

  protected _shutdownDecalEvents(): void {
    if (this.decalEventHandler !== null) {
      this.decalEventHandler();
      this.decalEventHandler = null;
    }

    for (const texture of this.decals.bhole) {
      texture.free();
    }

    this.decals.bhole.length = 0;

    for (const texture of this.decals.axehit) {
      texture.free();
    }

    this.decals.axehit.length = 0;
  }

  protected _updateViewModel(): void { // CR: PlayerClientEdictHandler has a similar logic regarding muzzleflash!
    if (this.clientdata.health <= 0 || this.clientdata.weapon === 0 || (this.clientdata.items & items.IT_INVISIBILITY) !== 0) {
      this.viewmodel.visible = false;
      this.viewmodel.model = null;
      return;
    }

    const weapon = weaponConfig.get(this.clientdata.weapon);
    console.assert(weapon !== undefined, `Missing client weapon config for ${this.clientdata.weapon}`);
    if (weapon === undefined) {
      this.viewmodel.visible = false;
      this.viewmodel.model = null;
      return;
    }

    this.viewmodel.visible = true;
    this.viewmodel.model = this.engine.GetModel(weapon.viewModel);
    this.viewmodel.frame = this.clientdata.weaponframe;
  }

  protected _updateEffects(): void {
    if ((this.clientdata.effects & effect.EF_MUZZLEFLASH) !== 0) {
      const dynamicLight = this.engine.AllocateDynamicLight(this.engine.View.entityNum);
      const origin = this.engine.View.origin;
      const flashOrigin = new Vector();
      const viewmodelEntity = this.viewmodel.visible ? this.engine.GetViewmodelEntity() : null;

      if (viewmodelEntity !== null && this.engine.GetMuzzleFlashOrigin(viewmodelEntity, flashOrigin)) {
        // a view model with a tag at the muzzle: the light is where the barrel is
        dynamicLight.origin = flashOrigin;
      } else {
        const forwardVectors = this.engine.View.angles.angleVectors().forward;
        dynamicLight.origin = new Vector(
          origin[0] + 20.0 * forwardVectors[0],
          origin[1] + 20.0 * forwardVectors[1],
          origin[2] + 32.0 + 20.0 * forwardVectors[2],
        );
      }
      dynamicLight.radius = 200.0 + Math.random() * 32.0;
      dynamicLight.minlight = 32.0;
      dynamicLight.die = this.engine.Time.local + 0.2;
      dynamicLight.color = new Vector(1.0, 0.95, 0.85);
    }
  }

  startFrame(): void {
    this._updateViewModel();
    this._updateEffects();

    this.hud.startFrame();
  }

  draw(): void {
    this.hud.draw();
  }

  drawOverlay(): void {
    this.hud.drawOverlay();
  }

  drawLoading(): void {
    // allows drawing stuff on the loading screen like tips or objectives
  }

  /**
   * Update the client refdef before rendering.
   */
  updateRefDef(refdef: RefDef): void {
    if (this.clientdata.health <= 0) {
      refdef.viewangles[2] = Math.max(80, refdef.viewangles[2] + 80); // make the player roll around
    }
  }

  /**
   * The status bar of Quake: 48 pixels up to a view size of 110, the smaller bar of 110 to 120 is 24, and none
   * when the view is the whole screen.
   * @returns Pixels at the bottom of the screen that are the HUD's.
   */
  hudReservedHeight(viewsize: number): number {
    if (viewsize >= 120) {
      return 0;
    }

    return viewsize >= 110 ? 24 : 48;
  }

  handleClientEvent(eventId: number, ...args: ClientEventValue[]): void {
    // the opcode comes off the wire, so this is the one place that cannot name its event: the topic is the game's own
    // and the arguments are whatever the server sent (typed per opcode for the listeners, see `Id1ClientEventArguments`)
    this.engine.eventBus.publish(clientEventName(eventId), ...args);
  }

  saveGame(): string {
    const serverInfoSnapshot = this.serverInfo as unknown as ServerInfoSnapshot;

    const data: ClientGameSaveData = {
      clientdata: { ...this.clientdata },
      serverInfo: { ...serverInfoSnapshot },
      hud: this.hud.saveState(),
    };

    return JSON.stringify(data);
  }

  loadGame(data: string): void {
    const parsedData = JSON.parse(data) as ClientGameSaveData;
    const serverInfoSnapshot = this.serverInfo as unknown as ServerInfoSnapshot;
    const savedClientdata = { ...this.clientdata };

    Object.assign(this.clientdata, parsedData.clientdata);
    Object.assign(serverInfoSnapshot, parsedData.serverInfo);

    this._emitClientdataFieldChanges(savedClientdata, true);

    this.hud.loadState(parsedData.hud);
  }

  /**
   * Publish clientdata field events so game-side listeners can react to restored values.
   * @param savedClientdata stored client data
   * @param force will publish field changed event no matter if changed or not
   */
  protected _emitClientdataFieldChanges(savedClientdata: Partial<Id1Clientdata>, force = false): void {
    const fields = Object.keys(this.clientdata) as Array<keyof Id1Clientdata>;

    for (const field of fields) {
      const value = this.clientdata[field];
      const previousValue = savedClientdata[field] ?? null;

      if (!force && Object.is(value, previousValue)) {
        continue;
      }

      clientEvents(this.engine).publish('client.clientdata.field-changed', field as string, value, previousValue);
    }
  }

  static GetStartGameInterface(_engineAPI: ClientEngineAPI): StartGameInterface | null {
    return null;
  }

  static GetClientEdictHandler(this: typeof ClientGameAPI, classname: string): typeof BaseClientEdictHandler | null {
    return this._clientEdictHandlerRegistry.get(classname);
  }

  /**
   * The HUD class whose static `Init`/`Shutdown` should run as part of this game module's
   * lifecycle. Mods that subclass `Q1HUD` with a HUD of their own override this so their
   * own static setup (asset loads, command registration) actually runs -- `Init`/`Shutdown`
   * dispatch through it rather than referencing `Q1HUD` directly.
   * @returns The HUD class to initialize/shut down.
   */
  protected static _getHUDClass(): typeof Q1HUD {
    return Q1HUD;
  }

  /**
   * Options passed to `Id1Menu.Init`. Mods that replace id1's classic single-player front end
   * (with a menu of their own) override this to skip building the pages/assets they never
   * navigate to.
   * @returns The menu init options for this mod.
   */
  protected static _getMenuInitOptions(): Id1MenuOptions {
    return {};
  }

  static Init(this: typeof ClientGameAPI, engineAPI: ClientEngineAPI): void {
    this._getHUDClass().Init(engineAPI);
    Id1Menu.Init(engineAPI, this._getMenuInitOptions());
  }

  static Shutdown(this: typeof ClientGameAPI, engineAPI: ClientEngineAPI): void {
    this._getHUDClass().Shutdown(engineAPI);
  }

  static IsServerCompatible(version: number[]): boolean {
    return version[0] === 1 && version[1] === 0 && version[2] === 0;
  }
}
