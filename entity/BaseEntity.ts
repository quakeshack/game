/* eslint-disable jsdoc/require-returns */

import type { ClientEdict, ParsedQC, SerializedData, ServerEdict, ServerEngineAPI, ServerEntity } from '../../../shared/GameInterfaces.ts';
import type { ServerGameAPI } from '../GameAPI.ts';
import type BaseMonster from './monster/BaseMonster.ts';
import type { Sub } from './Subs.ts';
import type { DamageHandler } from './Weapons.ts';

import Q from '../../../shared/Q.ts';
import Vector from '../../../shared/Vector.ts';
import { attn, channel, content, damage, dead, effect, flags, moveType, solid, waterlevel } from '../Defs.ts';
import { serializableObject, serializable, Serializer, type SerializableRecord } from '../helper/MiscHelpers.ts';
import { featureFlags } from '../featureFlags.ts';

type ScheduledThinkCallback<T extends BaseEntity = BaseEntity> = (this: T, entity: T) => void;
type TraceResult = ReturnType<ServerEngineAPI['Traceline']>;

export type { ScheduledThinkCallback, TraceResult };

export interface EntityClass<T extends BaseEntity = BaseEntity> {
  readonly classname: string;
  readonly clientEntityFields: string[];

  new (edict: ServerEdict | null, gameAPI: ServerGameAPI): T;

  _precache(engineAPI: ServerEngineAPI): void;
  _parseModelData(engineAPI: ServerEngineAPI): void;
  _initStates(): void;
}

export interface EntityStateDefinition<T extends BaseEntity = BaseEntity> {
  readonly keyframe: string | number | null;
  readonly nextState: string | null;
  readonly handler: ScheduledThinkCallback<T> | null;
}

/**
 * Serializable scheduled think entry used by the BaseEntity think queue.
 */
@serializableObject
class ScheduledThink {
  @serializable nextThink: number;
  @serializable callback: ScheduledThinkCallback;
  @serializable identifier: string | null;
  @serializable isRequired: boolean;

  _serializer: Serializer<ScheduledThink>;

  constructor(nextThink: number, callback: ScheduledThinkCallback, identifier: string | null, isRequired: boolean) {
    this.nextThink = nextThink;
    this.callback = callback;
    this.identifier = identifier;
    this.isRequired = isRequired;
    this._serializer = new Serializer(this, null);
  }
}

/**
 * Base class for all id1 gameplay entities.
 * The class now declares its core runtime shape directly in TypeScript so modders
 * can see what exists without reverse-engineering serializer side effects.
 * Legacy JS subclasses can still add fields in _declareFields() while the port is in flight.
 */
@serializableObject
export default abstract class BaseEntity implements ServerEntity {
  /** The classname of the entity referenced by maps. Must be set. */
  public static classname: string;

  /** Optional client-side handler of this entity. */

  /**
   * Fields that are exposed to the client.
   * Do not mutate the array contents during runtime.
   */
  public static clientEntityFields: string[] = [];

  // state machine and model meta data
  private static _modelData: Readonly<ParsedQC> | null = null;
  private static _states: Record<string, EntityStateDefinition<BaseEntity>> = {};
  protected static _modelQC: string | null = null;

  // infrastructure
  #isInitialized = false;
  public engine: ServerEngineAPI;
  public game: ServerGameAPI;
  protected _edictRef: WeakRef<ServerEdict> | null;
  protected _serializer: Serializer<BaseEntity>;

  // helper objects
  protected _damageHandler: DamageHandler | null = null;
  protected _sub: Sub | null = null;

  /** Local entity time used by pushers and related movement code. */
  @serializable ltime = 0.0;
  @serializable origin = new Vector();
  @serializable oldorigin = new Vector();
  @serializable angles = new Vector();
  @serializable mins = new Vector();
  @serializable maxs = new Vector();
  @serializable absmin = new Vector();
  @serializable absmax = new Vector();
  @serializable size = new Vector();

  /**
   * How much wider the engine makes the absolute box when it links this entity (`ServerEntity.linkPadding`). Quake's
   * 1 unit on every side: movement stops an epsilon short of a box, so a touch has to reach that far. Derived from the
   * class, not saved; `null` with the feature flag `unpadded-link-boxes`.
   */
  linkPadding: Vector | null = BaseEntity._linkPadding(new Vector(1.0, 1.0, 1.0));
  @serializable velocity = new Vector();
  @serializable avelocity = new Vector();
  @serializable movetype = moveType.MOVETYPE_NONE;
  @serializable solid = solid.SOLID_NOT;
  @serializable flags = flags.FL_NONE;
  @serializable spawnflags = 0;
  @serializable watertype = content.CONTENT_NONE;
  @serializable waterlevel = waterlevel.WATERLEVEL_NONE;
  @serializable teleport_time = 0;

  @serializable view_ofs = new Vector();
  @serializable v_angle = new Vector();
  @serializable punchangle = new Vector();
  @serializable idealpitch = 0;
  @serializable fixangle = false;
  @serializable health = 0;
  @serializable team = 0;
  @serializable colormap = 0;
  @serializable delay = 0;
  @serializable noise: string | null = null;

  @serializable gravity: number | null = null;
  @serializable groundentity: BaseEntity | null = null;

  @serializable model: string | null = null;
  @serializable modelindex = 0;
  @serializable frame = 0;
  @serializable sequence = -1;
  @serializable animtime: number | null = null;
  @serializable framerate = 1;
  @serializable skin = 0;
  @serializable effects = effect.EF_NONE;
  @serializable alpha = 1.0;
  @serializable keyframe: number | null = null;
  @serializable nextthink = 0.0;

  @serializable owner: BaseEntity | null = null;
  @serializable enemy: BaseEntity | null = null;
  @serializable goalentity: BaseEntity | null = null;
  @serializable killtarget: string | null = null;
  /** Sender. The target entity this entity will interact with. */
  @serializable target: string | null = null;
  /** Recipient. The name of this entity for other entities to target. */
  @serializable targetname: string | null = null;
  @serializable movedir = new Vector();

  @serializable deadflag = dead.DEAD_NO;
  @serializable takedamage = damage.DAMAGE_NO;
  @serializable dmg = 0;
  @serializable dmg_take = 0;
  @serializable dmg_save = 0;
  @serializable dmg_inflictor: BaseEntity | null = null;
  @serializable dmg_attacker: BaseEntity | null = null;
  @serializable show_hostile = 0;
  @serializable attack_finished = 0;
  @serializable pain_finished = 0;
  @serializable message: string | null = null;

  // state machine, needs to be serialized as well, but remains private
  @serializable private _stateNext: string | null = null;
  @serializable private _stateCurrent: string | null = null;
  @serializable private _scheduledThinks: ScheduledThink[] = [];

  /**
   * Return the entity classname.
   */
  get classname(): string {
    const constructorValue = this.constructor as typeof BaseEntity;
    console.assert(typeof constructorValue.classname === 'string', 'Entity classname must be defined on the constructor');
    return constructorValue.classname ?? 'unknown_entity';
  }

  get edict(): ServerEdict | null {
    return this._edictRef?.deref() ?? null;
  }

  /**
   * Return the entity volume.
   */
  get volume(): number {
    return this.size[0] * this.size[1] * this.size[2];
  }

  /**
   * Determine the logical center point of the entity.
   */
  get centerPoint(): Vector {
    return this.origin.isOrigin() ? this.absmin.copy().add(this.absmax).multiply(0.5) : this.origin.copy();
  }

  /**
   * Return the allocated edict id, if available.
   */
  get edictId(): number | undefined {
    const edict = this.edict;
    return edict !== null ? edict.num : undefined;
  }

  /**
   * Construct a new entity instance and wires up APIs.
   *
   * It does NOT spawn them! It’s called by the GameAPI.
   *
   * Also, use _initComponents() to initialize components and set default values for fields,
   * when they cannot be set at compile time.
   * @param edict underlying edict
   * @param gameAPI server game API
   */
  constructor(edict: ServerEdict | null, gameAPI: ServerGameAPI) {
    this._edictRef = edict ? new WeakRef(edict) : null;
    this.engine = gameAPI.engine;
    this.game = gameAPI;
    this._serializer = new Serializer(this, this.engine);
  }

  /**
   * Complete entity setup after construction.
   * This is separate from the constructor so subclass field initialization and
   * constructor bodies have finished before virtual hooks run.
   */
  initializeEntity(): this {
    if (this.#isInitialized) {
      return this;
    }

    this._initComponents();
    this.#isInitialized = true;

    return this;
  }

  /**
   * Precache instance resources after declaration-time defaults and assigned spawn data exist.
   */
  precacheEntity(): this {
    this.initializeEntity();
    this._precache();
    return this;
  }

  /**
   * Used to initialize components of that entity and sometimes set a default value for a field.
   * You can wire up things like DamageHandler, Sub, and other components here.
   */
  protected _initComponents(): void {
  }

  /**
   * Precache instance resources needed for this entity.
   * This will only be called if the entity is placed in the map!
   */
  protected _precache(): void {
  }

  /**
   * @param padding The padding Quake gives the entity when it links it.
   * @returns The padding, or `null` when the game links entities with their bare boxes (`unpadded-link-boxes`).
   */
  protected static _linkPadding(padding: Vector): Vector | null {
    return featureFlags.includes('unpadded-link-boxes') ? null : padding;
  }

  /**
   * Precache class-level resources needed for dynamic spawns.
   * This will called no matter if the entity is spawned from the map or dynamically!
   */
  static _precache(_engineAPI: ServerEngineAPI): void {
  }

  /**
   * Parse model QC data into runtime model metadata.
   */
  static _parseModelData(engineAPI: ServerEngineAPI): void {
    if (this._modelQC !== null) {
      this._modelData = Object.freeze(engineAPI.ParseQC(this._modelQC));
    }
  }

  /**
   * Configure the state machine.
   * Accessed by the entity Registry during initialization.
   */
  static _initStates(): void {
  }

  /**
   * Build an ordered list of numbered frame names.
   */
  protected static _createFrameNames(prefix: string, count: number): string[] {
    return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
  }

  /**
   * Reset static state-machine storage before registering a new state graph.
   */
  protected static _resetStates(): void {
    this._states = {};
  }

  /**
   * Define a state machine entry.
   */
  protected static _defineState<T extends BaseEntity>(
    state: string,
    keyframe: string | number | null,
    nextState: string | null = null,
    handler: ScheduledThinkCallback<T> | null = null,
  ): void {
    console.assert(this._states !== null, 'state storage must be initialized in _initStates()');
    this._states[state] = { keyframe, nextState, handler: handler as ScheduledThinkCallback };
  }

  /**
   * Define a looping sequence of animation frames in one call.
   * Generates numbered states `${prefix}1`, `${prefix}2`, etc.
   * The last state loops back to `${prefix}1` unless `loop` is false.
   * @param prefix - State name prefix (e.g. `'army_stand'`).
   * @param frames - Ordered frame names or indices from the model QC.
   * @param handler - Callback invoked on each frame, receives the 0-based frame index.
   * @param loop - Whether the last frame loops back to the first (default: true).
   */
  protected static _defineSequence<T extends BaseEntity>(
    prefix: string,
    frames: readonly (string | number)[],
    handler: ((this: T, frameIndex: number) => void) | null = null,
    loop = true,
  ): void {
    for (let i = 0; i < frames.length; i++) {
      const state = `${prefix}${i + 1}`;
      const nextState = i < frames.length - 1
        ? `${prefix}${i + 2}`
        : (loop ? `${prefix}1` : null);
      const frameIndex = i;
      this._defineState(state, frames[i], nextState, handler !== null
        ? function (this: T): void { handler.call(this, frameIndex); }
        : null);
    }
  }

  /**
   * Start or continue the animation state machine.
   * @returns True when the requested state existed.
   */
  protected _runState(state: string | null = null): boolean {
    let nextState = state;
    if (nextState === null) {
      nextState = this._stateNext;
    }

    if (nextState === null) {
      return false;
    }

    const states = (this.constructor as typeof BaseEntity)._states;
    if (states === null || states[nextState] === undefined) {
      return false;
    }

    const data = states[nextState];
    this._stateCurrent = nextState;
    this._stateNext = data.nextState || null;

    const animation = (this.constructor as typeof BaseEntity)._modelData;
    if (typeof data.keyframe === 'number') {
      this.frame = data.keyframe;
      this.keyframe = data.keyframe;
    } else if (animation !== null && data.keyframe !== null) {
      const frameIndex = animation.frames.indexOf(data.keyframe);
      if (frameIndex !== -1) {
        this.frame = frameIndex;
        this.keyframe = frameIndex;
      }
    }

    this._scheduleThink(this.game.time + 0.1, function (this: BaseEntity): void {
      this._runState();
    }, 'animation-state-machine');

    if (data.handler !== null) {
      data.handler.call(this, this);
    }

    return true;
  }

  /**
   * Schedule a think callback.
   * Accessed by Subs.
   */
  _scheduleThink(
    nextThink: number,
    callback: ScheduledThinkCallback<this>,
    identifier: string | null = null,
    isRequired = false,
  ): void {
    const think = identifier !== null
      ? this._scheduledThinks.find((scheduledThink) => scheduledThink.identifier === identifier) ?? null
      : null;

    if (think !== null) {
      think.nextThink = nextThink;
      think.callback = callback as ScheduledThinkCallback;
      think.isRequired = isRequired;
    } else {
      this._scheduledThinks.push(new ScheduledThink(nextThink, callback as ScheduledThinkCallback, identifier, isRequired));
    }

    this._scheduledThinks.sort((left, right) => left.nextThink - right.nextThink);
    this.nextthink = this._scheduledThinks[0].nextThink;
  }

  /**
   * Run the next scheduled think.
   * @returns True when something executed.
   */
  protected _runScheduledThinks(): boolean {
    if (this._scheduledThinks === null || this._scheduledThinks.length === 0) {
      return false;
    }

    const nextThink = this._scheduledThinks.shift()!;
    nextThink.callback.call(this, this);

    // The callback may have freed this entity, nulling _scheduledThinks.
    if (this._scheduledThinks === null || this._scheduledThinks.length === 0) {
      return true;
    }

    if (this.movetype !== moveType.MOVETYPE_PUSH) {
      while (this._scheduledThinks.length > 0 && this.game.time > this._scheduledThinks[0].nextThink) {
        const scheduledThink = this._scheduledThinks.shift()!;

        if (scheduledThink.isRequired) {
          scheduledThink.callback.call(this, this);
        }

        // Guard against free() called inside a required callback.
        if (this._scheduledThinks === null) {
          return true;
        }
      }
    }

    if (this._scheduledThinks !== null && this._scheduledThinks.length > 0) {
      this.nextthink = this._scheduledThinks[0].nextThink;
    }

    return true;
  }

  /**
   * Try to inflict damage on another entity.
   * @returns True when damage handling was available.
   */
  damage(victimEntity: BaseEntity | null, points: number, attackerEntity: BaseEntity | null = null, hitPoint: Vector | null = null): boolean {
    if (victimEntity === null || victimEntity._damageHandler === null) {
      return false;
    }

    victimEntity._damageHandler.damage(this, attackerEntity || this, points, hitPoint || victimEntity.origin);
    return true;
  }

  /**
   * Check whether this entity can currently receive damage.
   */
  canReceiveDamage(attackerEntity: BaseEntity): boolean {
    if (this._damageHandler === null) {
      return false;
    }

    return this._damageHandler.canReceiveDamage(attackerEntity);
  }

  /**
   * Clear all scheduled thinking.
   */
  resetThinking(): void {
    this._scheduledThinks = [];
    this.nextthink = -1.0;
  }

  /**
   * Assign initial entity data from map parsing or dynamic spawn calls.
   */
  assignInitialData(initialData: Record<string, unknown>): void {
    this.initializeEntity();

    const entityRecord = this as Record<string, unknown>;

    for (const [key, value] of Object.entries(initialData)) {
      if (key === 'classname') {
        if (this.classname !== value) {
          throw new RangeError('classname from initial data does not match entity classname');
        }

        continue;
      }

      if (key.startsWith('_') || key.startsWith('#')) {
        continue;
      }

      if (!(key in this)) {
        console.warn(`BaseEntity.assignInitialData: invalid key on entity (${this})`, key, value);
        continue;
      }

      const currentValue = entityRecord[key];
      if (typeof currentValue === 'function') {
        console.warn(`BaseEntity.assignInitialData: trying to write into member function (${this})`, key, value);
        continue;
      }

      switch (true) {
        case currentValue instanceof Vector:
          entityRecord[key] = value instanceof Vector
            ? value.copy()
            : new Vector(...String(value).split(' ').map((component: string) => Q.atof(component)));
          break;

        case typeof currentValue === 'number':
          entityRecord[key] = typeof value === 'number' ? value : Q.atof(String(value));
          break;

        default:
          entityRecord[key] = value;
          break;
      }
    }

  }

  /**
   * Set the world origin and relink through the engine.
   */
  setOrigin(origin: Vector): void {
    this.edict!.setOrigin(origin);
  }

  /**
   * Set the entity model and relink through the engine. While the map loads this also precaches the model,
   * with the geometry mesh collision needs when the entity is already `SOLID_MESH`, so set `solid` first.
   */
  setModel(modelname: string | null, touchTriggers = true): void {
    if (modelname === null || modelname.length === 0) {
      this.modelindex = 0;
      this.model = null;
      return;
    }

    if (this.engine.IsLoading()) {
      this.engine.PrecacheModel(modelname, { meshCollision: this.solid === solid.SOLID_MESH });
    }

    this.edict!.setModel(modelname, touchTriggers);
  }

  /**
   * Clear the current model.
   */
  unsetModel(resetSize = false, touchTriggers = true): void {
    this.modelindex = 0;
    this.model = null;

    if (resetSize) {
      this.setSize(Vector.origin, Vector.origin, touchTriggers);
    }
  }

  /**
   * Set the bounding box size.
   */
  setSize(mins: Vector, maxs: Vector, touchTriggers = true): void {
    this.edict!.setMinMaxSize(mins, maxs, touchTriggers);
  }

  /**
   * This game's class of an entity the engine hands back as `ServerEntity` (`edict.entity`, `trace.entity`, the edict
   * lookups). Every server entity of this game is a `BaseEntity`, so this narrows the type and nothing else; it is the
   * one place in id1 that does.
   * @returns The entity, or `null` when there is none.
   */
  static fromEngine(entity: ServerEntity | ClientEdict | null): BaseEntity | null {
    if (entity instanceof BaseEntity) {
      return entity;
    }

    console.assert(entity === null, 'the engine hands the server game only its own entities');
    return null;
  }

  /**
   * Compare this entity against another entity or edict.
   */
  equals(otherEntity: BaseEntity | ServerEdict | null): boolean {
    const candidate = otherEntity instanceof BaseEntity ? otherEntity : BaseEntity.fromEngine(otherEntity?.entity ?? null);
    const edict = this.edict;

    if (edict === null || candidate === null || candidate.edict === null) {
      return false;
    }

    return edict.equals(candidate.edict);
  }

  /**
   * Return whether this is the worldspawn entity.
   */
  isWorld(): boolean {
    return this.edictId === 0;
  }

  /**
   * Return whether this entity counts as an actor.
   */
  isActor(): boolean {
    return false;
  }

  /**
   * Whether monsters fight this entity: one they are hurt by, or sent after, becomes their enemy, and they stay on it
   * until its `health` is 0. Players and monsters are; a game can add its own, a turret for example.
   * Such an entity needs `health`, a `DamageHandler`, and a size and `view_ofs` that monsters can aim at. It has to
   * stay for a few seconds after its death: a monster goes back to the player it was after before when it sees that
   * its enemy is dead, and may stand still for good when the enemy is just gone.
   */
  isCombatTarget(): boolean {
    return false;
  }

  /**
   * Whether a monster that is hurt by this entity turns on it now. Any combat target does that. A game can hold one back
   * that hits often: every new enemy starts a monster's run animation over, so two attackers that take turns keep it from
   * ever attacking.
   */
  provokes(_monster: BaseMonster): boolean {
    return this.isCombatTarget();
  }

  /**
   * Return a readable debug label for the entity.
   */
  toString(): string {
    return `${this.classname} (num: ${this.edictId}, origin: ${this.origin}, state: ${this._stateCurrent})`;
  }

  /**
   * Return an aim direction using the engine helper.
   */
  aim(direction: Vector): Vector {
    return this.edict!.aim(direction);
  }

  /**
   * Try to walk-move this entity.
   */
  walkMove(yaw: number, dist: number): boolean {
    return this.edict!.walkMove(yaw, dist);
  }

  /**
   * Change the current yaw toward ideal_yaw.
   */
  changeYaw(): number {
    return this.edict!.changeYaw();
  }

  /**
   * Drop the entity toward the floor.
   */
  dropToFloor(z = -2048.0): boolean {
    return this.edict!.dropToFloor(z);
  }

  /**
   * Return whether the entity is on the floor.
   */
  isOnTheFloor(): boolean {
    return this.edict!.isOnTheFloor();
  }

  /**
   * Turn this entity into a static world object.
   */
  makeStatic(): void {
    this.edict!.makeStatic();
  }

  /**
   * Spawn an ambient looping sound at the entity center.
   */
  spawnAmbientSound(sfxName: string, volume: number, attenuation: number): void {
    this.engine.PrecacheSound(sfxName);
    this.engine.SpawnAmbientSound(this.centerPoint, sfxName, volume, attenuation);
  }

  /**
   * Start a sound bound to this entity.
   */
  startSound(soundChannel: number, sfxName: string, volume = 1.0, attenuation = attn.ATTN_NORM): void {
    this.engine.PrecacheSound(sfxName);
    this.engine.StartSound(this.edict!, soundChannel, sfxName, volume, attenuation);
  }

  /**
   * Remove this entity immediately.
   */
  remove(): void {
    this.edict!.freeEdict();
  }

  /**
   * Remove this entity after the current callback stack finishes.
   */
  lazyRemove(): void {
    this.unsetModel(true);
    this.solid = solid.SOLID_NOT;
    this.movetype = moveType.MOVETYPE_NONE;
    this.resetThinking();
    this._scheduleThink(this.game.time + 0.1, function (this: BaseEntity): void {
      this.remove();
    }, 'remove', true);
  }

  /**
   * Reset transient combat and movement relationships.
   */
  clear(): void {
    this.resetThinking();
    this.dmg_attacker = null;
    this.dmg_inflictor = null;
    this.owner = null;
    this.groundentity = null;
  }

  /**
   * Free this entity for garbage collection.
   * All own properties are set to null so that external references to this
   * entity see a clearly dead object. This intentionally violates TS field
   * types — the entity must not be used after free().
   */
  free(): void {
    const entityRecord = this as Record<string, unknown>;

    for (const property of Object.keys(entityRecord)) {
      entityRecord[property] = null;
    }
  }

  /**
   * Spawn the entity into the world.
   */
  spawn(): void {
    // no default spawn logic
  }

  /**
   * Run scheduled thinks and clear references to freed entities.
   */
  think(): void {
    const entityRecord = this as Record<string, unknown>;

    // remove all references to freed entities before running thinks
    for (const key of Object.keys(entityRecord)) {
      const value = entityRecord[key];
      if (value instanceof BaseEntity && (value.edict === null || value.edict.free)) {
        entityRecord[key] = null;
      }
    }

    this._runScheduledThinks();
  }

  /**
   * Called when another entity uses this entity.
   */
  use(_usedByEntity: BaseEntity): void {
  }

  /**
   * Called when another entity blocks this entity.
   */
  blocked(_blockedByEntity: BaseEntity): void {
  }

  /**
   * Called when another entity touches this entity.
   */
  touch(_touchedByEntity: BaseEntity, _pushVector: Vector): void {
  }

  /**
   * Called by the engine's toss and step physics when this entity falls or moves into a liquid: Quake's splash.
   */
  enteringWater(_contents: content): void {
    this.startSound(channel.CHAN_AUTO, 'misc/h2ohit1.wav');
  }

  /**
   * Called by the engine's toss and step physics when this entity comes out of a liquid: the same splash.
   */
  leavingWater(_contents: content): void {
    this.startSound(channel.CHAN_AUTO, 'misc/h2ohit1.wav');
  }

  /**
   * Called when a player or actor interacts with this entity via +use.
   */
  interact(_interactingEntity: BaseEntity): void {
  }

  /**
   * Return whether two entity bounds intersect.
   */
  isTouching(otherEntity: BaseEntity): boolean {
    for (let i = 0; i < 3; i++) {
      if (this.mins[i] > otherEntity.maxs[i]) {
        return false;
      }

      if (this.maxs[i] < otherEntity.mins[i]) {
        return false;
      }
    }

    return true;
  }

  /**
   * Find the next entity matching a field/value pair.
   */
  findNextEntityByFieldAndValue(field: string, value: string, lastEntity: BaseEntity | null = this, loopSearch = false): BaseEntity | null {
    const edict = this.engine.FindByFieldAndValue(field, value, lastEntity?.edict ?? null);
    const entity = BaseEntity.fromEngine(edict?.entity ?? null);

    if (entity === null) {
      return loopSearch ? this.findFirstEntityByFieldAndValue(field, value) : null;
    }

    return entity;
  }

  /**
   * Find the first entity matching a field/value pair.
   */
  findFirstEntityByFieldAndValue(field: string, value: string): BaseEntity | null {
    const edict = this.engine.FindByFieldAndValue(field, value);
    return BaseEntity.fromEngine(edict?.entity ?? null);
  }

  /**
   * Walks the entities whose field holds the value. The walk is lazy and sees entities spawned or removed while it
   * runs: collect it with `Array.from` to act on a fixed list.
   * @yields Each matching entity.
   */
  *iterateAllEntitiesByFieldAndValue(field: string, value: string): IterableIterator<BaseEntity> {
    for (const edict of this.engine.IterateByFieldAndValue(field, value)) {
      const entity = BaseEntity.fromEngine(edict.entity);

      if (entity !== null) {
        yield entity;
      }
    }
  }

  /**
   * Return the next best client target from the engine helper.
   */
  getNextBestClient(): BaseEntity | null {
    return BaseEntity.fromEngine(this.edict!.getNextBestClient()?.entity ?? null);
  }

  /**
   * Trace from this entity to another entity.
   */
  tracelineToEntity(target: BaseEntity, ignoreMonsters: boolean): TraceResult {
    const start = this.origin.copy().add(this.view_ofs);
    const end = target.origin.copy().add(target.view_ofs);
    return this.engine.Traceline(start, end, ignoreMonsters, this.edict!);
  }

  /**
   * Trace from this entity to a world-space point.
   */
  tracelineToVector(target: Vector, ignoreMonsters: boolean): TraceResult {
    const start = this.origin.copy().add(this.view_ofs);
    return this.engine.Traceline(start, target, ignoreMonsters, this.edict!);
  }

  /**
   * Trace between two world-space points.
   */
  traceline(origin: Vector, target: Vector, ignoreMonsters: boolean): TraceResult {
    return this.engine.Traceline(origin, target, ignoreMonsters, this.edict!);
  }

  /**
   * Move this entity toward its goal.
   */
  moveToGoal(distance: number, target: Vector | null = null): boolean {
    return this.edict!.moveToGoal(distance, target);
  }

  serialize(): SerializedData {
    return this._serializer.serialize() as SerializedData;
  }

  deserialize(data: SerializedData): void {
    this._serializer.deserialize(data as SerializableRecord);
  }
}

/**
 * Checks if an entity is valid and its edict is still alive.
 * Use this to avoid accessing properties of entities that have been removed from the game.
 * @param entity to be tested entity
 * @returns true, if entity and connected edict are still valid
 */
export function isValid(entity: BaseEntity | null | undefined): entity is BaseEntity {
  if (!(entity instanceof BaseEntity) || !entity.edict || entity.edict.isFree()) {
    return false;
  }

  return true;
}
