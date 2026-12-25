# id1 Game Module

In general the game code is completely object-oriented and it has *no global state*, therefore we need to carry around both engine interface as well as game interface. This allows the dedicated server to handle multiple servers at the same time enabling dynamic game lobbies etc. The most global state must be the variables on the `ServerGameAPI` object or on the `WorldspawnEntity`.

This repository provides a clean, modern framework to build Quake mods in TypeScript (ES modules).

## Quick Start for Modders

**Want to create a mod?** Here's what you need to know:

1. **Everything is an Entity** - Players, monsters, items, doors, triggers - all extend `BaseEntity`
2. **No Global State** - All game state lives in `ServerGameAPI` or individual entities
3. **Object-Oriented** - Use classes, inheritance, and composition (helper classes)
4. **Type-Safe** - TypeScript with TC39 decorators for serialization
5. **Modern TypeScript** - ES modules, classes, decorators, compiled through esbuild

**Common modding tasks:**

- **Create a new monster** → Extend `BaseMonster` (see `entity/monster/` for examples)
- **Create a new weapon** → Add to `entity/Weapons.ts` and `weaponConfig`
- **Create a new item** → Extend `BaseItemEntity` (see `entity/Items.ts`)
- **Create a new trigger** → Extend `BaseTriggerEntity` (see `entity/Triggers.ts`)
- **Create a custom entity** → Just pick one of the misc entities, they are an easy start.

### Vendored Mod Test Config

If a mod repository is vendored into the engine under `source/game/<mod>`, it should ship a module-root `tsconfig.json` when it wants typed linting for its own tests. The engine lint config intentionally does not try to predict arbitrary mod test folder layouts.

Use `source/game/tsconfig.vendored.json` as the base config and keep the module's `include` list local to that repo. A minimal setup looks like this:

```json
{
  "extends": "../tsconfig.vendored.json",
  "include": [
    "./**/*.mjs",
    "./**/*.cjs",
    "./**/*.ts",
    "./**/*.mts",
    "./**/*.cts",
    "./**/*.d.ts"
  ]
}
```

If the mod depends on another vendored game repo, add that sibling repo to `include` as well. For example, a mod built on top of id1 includes `../id1/**`, because its tests and game code use the id1 implementation.

**File structure:**
```
source/game/id1/
├── entity/           # All entity classes
│   ├── monster/      # Monster AI and behaviors
│   ├── props/        # Doors, platforms, buttons
│   ├── BaseEntity.ts # Root entity class (decorators)
│   ├── Items.ts
│   ├── Weapons.ts
│   ├── Triggers.ts
│   └── ...
├── helper/           # Helper classes (AI, utilities)
│   ├── AI.ts         # EntityAI base and NoopMonsterAI
│   ├── ChaseNavigator.ts # Where a chasing monster heads: straight at its enemy, or along a navigation path
│   ├── GameStats.ts  # Frag/score tracking
│   ├── MiscHelpers.ts # Serializer, decorators, EntityWrapper, plain-object save/load helpers
│   ├── ClientEdictHandlerRegistry.ts # Client counterpart of EntityRegistry
│   └── Registry.ts   # EntityRegistry
├── client/           # Client-side code (HUD, effects)
│   └── entity/       # Client edict handlers, mirroring entity/ (Gibs.ts, Bubbles.ts, Player.ts, ...)
├── test/             # Unit tests
├── featureFlags.ts   # FeatureFlag type and active flag array
├── GameAPI.ts        # Server game state and entity registry
├── main.ts           # Module entry point (exports identification and both API classes, asserts the engine contract)
└── Defs.ts           # Constants and enums
```

## Game

Right now the id1 GameModule is a clean reimplementation of the Quake game logic.
It might not be perfect though, some idiosyncrasis will be sorted out as part of the code restructuring. Some idiosyncrasis will remain due to compatibility.

During the reimplementation I noticed some bugs/issues within the original Quake game logic that I sorted out. Always trying to keep the actual game play unaffected.

### New Features & Extensions (vs Original QuakeC)

Beyond bugfixes and modernizing the architecture, this port introduces several new gameplay capabilities and modding enhancements out of the box, pushing beyond the limits of vanilla QuakeC:

* **Player Interaction (`+use`)**: Built-in support for a dedicated `+use` (interact) button. Entities can be flagged with `FL_USEABLE`, enabling a Half-Life-style direct player interaction mechanism instead of just relying on proximity triggers (`touch`) or shooting.
* **Monsters that find their way**: Monsters notice players and get angry like in QuakeC, but a walking monster that chases an enemy it can't reach directly follows a navigation path (the engine's `NavigateAsync`) instead of bumping into walls. `ChaseNavigator` (`helper/ChaseNavigator.ts`) decides each run frame: an enemy the monster sees close by on its own level is charged straight on; otherwise it heads along a path to where it last saw the enemy. It asks for a path a monster of its size walks: no ledges to step off, no gaps it can't cross, nothing too narrow for an Ogre or a Shambler, no door it can't open (the engine's `docs/navigation.md`); when such a door starts closing, it asks again. A monster woken by another one, without seeing the player itself, heads to where any monster last saw a player. A monster that makes no headway for a second asks for a new path. Without a navigation mesh it is QuakeC's chase. Flying and swimming monsters chase as in QuakeC.
* **Voice Chat**: The HUD lists who is talking (`Q1HUD._drawSpeakers`), "Customize controls" has a row for the key (`+voip`, bound to nothing by default), and the options have a "Voice chat" page (`client/VoiceMenu.ts`), which a mod gets with `classicFrontend: false` as well. id1 has no `getVoiceReach`, so the host decides between global and by proximity (`sv_voip_proximity`). See the engine's `docs/voice-chat.md`.
* **Custom Blood Colors**: Entities that take damage (`takedamage`) can define custom color indices for their "blood" particles or spray via the `bloodcolor` field (e.g., buttons and doors use `colors.DUST` instead of red blood).
* **Client-Side Game Code Capabilities**: Unlike QuakeC, this port has an entire client-side framework (`ClientGameAPI`) that handles logic like drawing dynamic HUD elements, managing intermission screens, and rendering effects (e.g., screen flashes, decals, or gibbing models) independently of the server.
* **Complex Serialization (`Serializer` + Decorators)**: The game state management supports detailed object serialization via `@serializableObject`/`@serializable` TC39 decorators. The serializer is not tied to `ServerEngineAPI`; it can be attached to entities, helper objects, or plain state bags, and only needs an engine reference when it has to resolve edict-backed entity references during load. This goes far beyond QuakeC's simple `parm0...15` spawn parameters.
* **Feature Flags**: Built-in toggles (`featureFlags` array in `featureFlags.ts`) to enable modernized physics and gameplay behaviors that alter standard Quake conventions. The `FeatureFlag` type is defined in `featureFlags.ts` and includes:
  * `improved-gib-physics`: Instead of a simple upward throw, gibs and player heads properly calculate momentum from the incoming impact, resulting in realistic physical forces applied correctly during explosions or deaths. Additionally applies blast momentum realistically to all entities (not just those walking).
  * `correct-ballistic-grenades`: Replaces hard-coded trajectories for Ogre grenades and Zombie gibs. It uses actual physics equations, gravity settings, and travel-time formulas to calculate perfect parabolic arcs towards the target limits.
  * `draw-bullet-hole-decals`: Enables a robust client-side event listener that automatically maps decal sprites (like `gfx/bhole1.png`) to surfaces hit by player bullet/hitscan attacks.
  * `monsters-dangerous-liquids`: Enables monsters to take damage from environmental hazards like lava and slime, similar to how players are affected by them.
  * `unpadded-link-boxes`: Links entities into the world with their bare boxes. Without it, every entity asks the engine for Quake's padding (`linkPadding`, see `ServerEntity`): 1 unit on every side, and 15 units horizontally for items, which makes them easier to pick up. Must be set before the first entity is created, as it is read when one is constructed.

### Feature Gates

The `FeatureFlag` type in `featureFlags.ts` defines optional non-vanilla gameplay features that can be toggled on or off:

```typescript
type FeatureFlag =
  'monsters-dangerous-liquids' |
  'correct-ballistic-grenades' |
  'correct-touch-grenades' |
  'draw-bullet-hole-decals' |
  'improved-gib-physics' |
  'unpadded-link-boxes';
```

The `featureFlags.ts` module exports the live array. Only `'improved-gib-physics'` is on by default:

```typescript
// featureFlags.ts (id1 defaults)
export const featureFlags: FeatureFlag[] = [
  // 'correct-ballistic-grenades', // parabolic ogre/zombie gib arcs
  // 'correct-touch-grenades',     // grenades disappear on SKY contact
  'improved-gib-physics',
  // 'draw-bullet-hole-decals',    // decal events on bullet impacts
  // 'unpadded-link-boxes',        // no link padding, no wider item boxes
];
```

**Checking a flag in entity code:**

```typescript
import { featureFlags } from '../../featureFlags.ts';

if (featureFlags.includes('improved-gib-physics')) {
  // Apply realistic gib physics
}

// Or via the game API helper
if (this.game.hasFeature('monsters-dangerous-liquids')) {
  // Monster takes damage from lava
}
```

**Enabling extra flags in a mod** — push into the live array early in your mod's entry point, before any entity is created:

```typescript
import { featureFlags } from '../id1/featureFlags.ts';

featureFlags.push(
  'draw-bullet-hole-decals',
  'monsters-dangerous-liquids',
);
```

This allows mods to layer on top of id1 defaults without forking `featureFlags.ts`.

### Serializable Field Decorators

TypeScript classes use TC39 decorators to declare which fields are part of the serialized game state (save/load, spawn parameters). Two decorators from `helper/MiscHelpers.ts` work together:

| Decorator | Target | Purpose |
|-|-|-|
| `@serializable` | Field | Marks a class field for serialization |
| `@serializableObject` | Class | Finalizes all `@serializable` fields into a frozen `static serializableFields` array |

**Usage:**

```typescript
import { serializableObject, serializable, Serializer } from '../helper/MiscHelpers.ts';

@serializableObject
class MyMonster extends BaseEntity {
  @serializable health = 100;
  @serializable enemy: BaseEntity | null = null;
  @serializable pausetime = 0;

  // Not decorated → not serialized
  protected readonly _damageHandler = new DamageHandler(this);
}
```

**How it works:**
1. `@serializable` field decorators accumulate field names during class definition.
2. `@serializableObject` class decorator freezes them into `static serializableFields` on the class.
3. At runtime, `collectSerializableFields()` walks the prototype chain and merges fields from every class in the hierarchy — parent fields are included automatically.

**Plain classes:** A class without the decorators can still list its fields in a `static serializableFields` array; a decorated parent and such a child work together.

The same serializer can also be attached to plain objects with `Serializer.makeSerializable()` or `Serializer.makeSerializableObject()`. Use a server engine only when the object needs to resolve entity references during deserialization.

## Client-side Game

Originally, Quake did not support client-side game code. In this project we also move game related logic from the engine to the game code. However, this APIs are not fully specified yet and change as the client-side game code is being ported over from the engine.

## Todos

### General

A couple of things I spotted or I’m unhappy with

* [X] applyBackpack: currentammo not updated --> fixed by the new client code
* [X] cvars: move game related cvars fully into the GameModule, less game duties on the engine --> `teamplay` was the last one the engine registered
* [X] BaseEntity: make state definitions static, right now it’s bloating up the memory footprint

### Entities

#### Bugs

* [ ] fix bobbing and moving around when boss monster is killed

### Client-side

* [X] implement a more lean Sbar/HUD
  * [X] implement intermission, finale etc. screens
* [X] move more of the effect handling from the engine to the game code
  * [X] explosions, impacts, splashes and lightning are client events (`clientEvent.EMIT_EXPLOSION` and the rest), drawn by `client/EffectEvents.ts` from the engine's `Effects` primitives; nail impacts tink and ricochet again
* [X] implement damage effects (red flash)
* [X] implement powerup effects (quad, invis etc.)
* [ ] handle things like gibbing, bubbles etc. on the client-side only
  * [X] air_bubbles (implemented as `StaticBubbleSpawnerEntity`)
  * [X] gibs (the server only broadcasts `clientEvent.EMIT_GIB` from `entity/Gibs.ts`; `client/entity/Gibs.ts` simulates them, persistent across save/load)
  * [X] MeatSprayEntity (implemented in `monster/BaseMonster.ts`)
* [X] handle screen flashes like bonus flash (`bf`) through events

**Note:** Most client-side entities are implemented. Consider moving more visual-only effects to client-side code.

## Core concepts

### Conventions

RFC 2119 applies.

* Every entity must have a unique classname.
* Every entity class should end with “Entity” in their name.
* Every entity class must not change their `classname` during their lifetime.
* Every entity class a mapper can place must have a `QUAKED` jsdoc. The `entities.def` for map editors is made from them by `scripts/sync-entities-def.mts` of the engine.
* The game code must not spawn “naked” entities using `spawn()` and simply setting fields during runtime.
* The game code must not assume internal structures of the engine.
* The game code must not use global variables.
* The game code should not hardcode `classname` when used for spawning entities, the game code should use `ExampleEntity.classname` instead of `'misc_example'`.
* Entity properties starting with `_` are considered protected and must and will not be set by the map loading code. If you intend to modify these properties outside of the class defining it, you must mark with with jsdoc’s `@public` annotation.
* Entity properties intended to be read-only must be annotated with jsdoc’s `@readonly` annotation and should be declared throw a getter without a setter.
* TypeScript entities must declare serializable properties with the `@serializable` field decorator and `@serializableObject` class decorator.
* Entities must declare assets to be precached in the `_precache()` method only.
* Entities must declare states in the `_initStates()` method only.
* Assets required during run-time must be precached by the `WorldspawnEntity`.
* Numbers related to map units should be formated like this: `1234.5`.
* Do not use private methods. Allow mods to extend and reuse entities by extending the classes.

#### Related Quake Game Porting

* When porting over QuakeC almost verbatim, comments must be copied over as well in order to give context.
* Settings and/or properties that are considered extensions to the original should be prefixed with `qs_`.

### Server Edict

The server keeps a list of things in the world in a structure called an Edict.

Edicts will hold information only relevant to the engine such as position in the world data tree.

Furthermore, an Edict provides many methods to interact with the world and the game engine related to that Edict. See ServerEdict in the engine code.

### Server Entities

An Entity is sitting on top of an Edict. The Entity class will provide logic and keeps track of states. There are also client entities which are not related to these Entity structures.

Entities have a `classname` apart from the JavaScript class name. This classname will be used by the editor to place entities into the world.

The engine reads and calls a set of members declared by its `ServerEntity` interface (`source/shared/ServerEntity.ts`, re-exported by `GameInterfaces.ts`); `BaseEntity` declares `implements ServerEntity`, so `npm run typecheck` reports drift. `ServerGameAPI.prepareEntity` returns the entity it created and the engine attaches it to the edict. What the engine hands back (`edict.entity`, `trace.entity`, the lookups) is typed as `ServerEntity`: `BaseEntity.fromEngine(...)` narrows it to id1's class.

### Core Classes

| Class | Purpose |
|-|-|
| `ServerGameAPI` | Holds the whole server game state. It will be instantiated by the engine’s spawn server code and only lasts exactly one level. The class holds information such as the skill level and exposes methods for engine game updates. Also the engine asks the `ServerGameAPI` to spawn map objects. |
| `ClientGameAPI` | _Not completely designed yet._ It is supposed to handle anything supposed to run on the client side such as HUD, temporary entities, etc. |
| `BaseEntity` |  Every entity derives from this class. It provides all necessary information for the engine to place objects in the world. Also the engine will write back certain information directly into an entity. This class provides _lots_ of helpers such as the state machine, thinking scheduler and also provides core concepts of for instance damage handling. Uses `@serializableObject`/`@serializable` decorators for field serialization. |
| `PlayerEntity` | The player entity not just represents a player in the world, but it also handles impulse commands, weapon interaction, jumping, partially swimming, effects of having certain items. Some logic is outsourced to helper classes such as the `PlayerWeapons` class. |
| `WorldspawnEntity` | Defines the world, but is mainly used to precache resources that can be used from anywhere. |

### Helper Classes

Helper classes extend `EntityWrapper` and are found in `entity/Weapons.ts`, `entity/Subs.ts` and `helper/`.

| Class | Purpose | Location |
|-|-|-|
| `EntityWrapper` | Base wrapper for a `BaseEntity`. Adds shortcuts for engine API and game API instances. All helpers below extend this. | `helper/MiscHelpers.ts` |
| `Sub` | Brings all the `target`/`killtarget`/`targetname` handling to an entity. Also provides movement related helpers. The name is based on the `SUB_CalcMove`, `SUB_UseTargets` etc. prefix from QuakeC. | `entity/Subs.ts` |
| `DamageHandler` | Brings all logic related to receiving and handling damage to an entity. Used by monsters, players, and breakable objects. | `entity/Weapons.ts` |
| `DamageInflictor` | Brings more complex logic related to giving out damage. This is optional - every entity will expose `damage()` to inflict basic damage to another entity. | `entity/Weapons.ts` |
| `Explosions` | A streamlined way to turn any entity into an explosion with proper effects and damage radius. | `entity/Weapons.ts` |
| `QuakeEntityAI` | A monster's QuakeC AI: noticing players, getting angry when hurt, running, attacking. | `helper/AI.ts` |
| `ChaseNavigator` | Where a chasing monster heads each run frame: straight at an enemy it sees, or along a navigation path to where it last saw it. Owned by `QuakeEntityAI`. | `helper/ChaseNavigator.ts` |

### Base Classes

These base classes make it easy to create new entities with common behaviors:

| Class | Purpose | Location |
|-|-|-|
| `BaseItemEntity` | Allows easily creating entities containing an item or ammo. This base class provides all logic connected to target handling, respawning (multiplayer games), sound effects etc. | `entity/Items.ts` |
| `BaseKeyEntity` | Base for keys. Main differences from items are sounds, regeneration behavior, and keys not being removed after pickup. | `entity/Items.ts` |
| `BaseWeaponEntity` | Weapons are based on items, only the sound is different. | `entity/Items.ts` |
| `BaseAmmoEntity` | Base class for ammunition pickups (shells, nails, rockets, cells). | `entity/Items.ts` |
| `BaseProjectile` | A moving object that will cause something upon impact. Used for spikes, rockets, grenades. | `entity/Weapons.ts` |
| `BaseTriggerEntity` | Convenient base class to make any kind of triggers. | `entity/Triggers.ts` |
| `BaseLightEntity` | Handles anything related to light entities (torches, globes, fluorescent lights, etc.). | `entity/Misc.ts` |
| `BasePropEntity` | Base class to support platforms, doors, trains etc. Provides movement state machine. | `entity/props/BasePropEntity.ts` |
| `BaseDoorEntity` | Base class to handle doors and secret doors with key support and linking. Tells navigation whom a door blocks (`SetNavigationBlocked`): monsters open plain doors through their trigger field, not doors that need a key, a button or a shot. | `entity/props/Doors.ts` |
| `BaseMonster` | Base class for all monsters. Provides AI, damage handling, gibbing, and common monster behaviors. | `entity/monster/BaseMonster.ts` |

### Engine <-> Game

* Access through properties
  * Engine may write to things like `groundentity`, `effects` etc.
  * Engine will read from things like `origin`, `angles` etc.
* Access through methods
  * Engine will communicate with the game through `ServerGameAPI` calling methods like `ClientConnect` and `ClientDisconnect`, but also with entities directly through methods such as `touch` and `think`.
  * Game will communicate mainly through the `ServerEngineAPI` object which is augmented by lots of methods declared on `BaseEntity`.
* The contract
  * The methods and fields the engine relies on are `ServerGameInterface` (server), `ClientGameInterface` (client) and `ServerEntity` (each server entity) in the engine's `source/shared/GameInterfaces.ts`. `ServerGameAPI`, `ClientGameAPI` and `BaseEntity` declare `implements` on them and `main.ts` asserts `satisfies GameModuleInterface`, so `npm run typecheck` reports any drift. The engine's `docs/game-module-contract.md` has the call order and says who writes which field.
  * Anything not listed there is internal to the game. Map lists and "start a server" entries are not part of the contract: a game's client menus own that data and build their pages from it.

### Loading the GameModule

**Server-side initialization:**
1. `GameModule.Init` (called from `Host.Init`) imports the active game module and checks its shape
2. `ServerGameAPI.Init()` is called (static) - register console variables here
3. Every time a map is loaded (`map`, `changelevel`, `restart`, loading a savegame), `new ServerGameAPI(engineAPI)` creates a fresh instance
4. The engine prepares the player entities and calls `init(mapname, serverflags)`, then the map's entities spawn via `entityRegistry`

**Client-side initialization:**
1. `ClientGameAPI.Init()` is called (static) - client-side setup, e.g. registering menu pages
2. `ClientGameAPI.GetStartGameInterface()` is called (static) - optionally overrides how a game is started
3. Every time the server announces a map (on connect and on every changelevel), `IsServerCompatible()` is asked and `new ClientGameAPI(engineAPI)` creates a fresh instance
4. `init()` runs once the map's models and sounds have loaded - HUD and effects are initialized


### Porting QuakeC Monsters

When porting monsters from QuakeC to TypeScript, follow these patterns:

#### Standard Monsters (using AI)

Most monsters extend `WalkMonster`, `FlyMonster`, or `SwimMonster` (which all extend `BaseMonster`):

```typescript
import { WalkMonster } from './BaseMonster.ts';
import { serializableObject, serializable } from '../../helper/MiscHelpers.ts';
import Vector from '../../../../shared/Vector.ts';

@serializableObject
export class MyMonster extends WalkMonster {
  static classname = 'monster_mymonster';
  static _health = 100;
  static _size: [Vector, Vector] = [new Vector(-16, -16, -24), new Vector(16, 16, 40)];
  static _modelDefault = 'progs/mymonster.mdl';

  @serializable customField = 0;
}
```

Key requirements:
- Use `@serializableObject` on the class and `@serializable` on fields that need to survive save/load
- Use `_defineState()` in `static _initStates()` to define animation states
- Use `_runState('statename')` to transition between states

#### Boss Monsters (no AI, state machine only)

Bosses like Chthon and Shub-Niggurath don't use the standard AI system. They are purely state-machine driven:

```typescript
import BaseEntity from '../BaseEntity.ts';
import BaseMonster from './BaseMonster.ts';
import { EntityAI, NoopMonsterAI } from '../../helper/AI.ts';
import { serializableObject, serializable } from '../../helper/MiscHelpers.ts';

@serializableObject
export class MyBoss extends BaseMonster {
  static classname = 'monster_myboss';

  @serializable bossPhase = 0;

  // Return a no-op AI so the base class wiring stays intact but nothing runs
  protected override _newEntityAI(): EntityAI<MyBoss> {
    return new NoopMonsterAI(this);
  }

  // Skip BaseMonster.think() (which would call _ai.think()) but still run scheduled thinks
  override think(): void {
    BaseEntity.prototype.think.call(this);
  }

  override spawn(): void {
    if (this.game.deathmatch) {
      this.remove();
      return;
    }
    this.engine.eventBus.publish('game.monster.spawned', this);
    // Boss starts inactive until triggered via use()
  }
}
```

**Important**: The `think()` override must call `BaseEntity.prototype.think.call(this)` directly (not `super.think()`) to:
- Skip `BaseMonster.think()` which calls `this._ai.think()`
- Still process `_scheduledThinks` which the state machine relies on

#### State Machine Pattern

Define states using `_defineState(stateName, frameId, nextState, callback)`:

```typescript
static override _initStates(): void {
  this._resetStates();

  // Simple state
  this._defineState('boss_idle1', 'walk1', 'boss_idle2', function () {});

  // State with callback ('this' inside the callback is the entity instance)
  this._defineState('boss_attack1', 'attack1', 'boss_attack2', function (this: MyBoss) {
    this._bossFace();
  });

  // Looping state (nextState points back to itself)
  this._defineState('boss_wait', 'idle1', 'boss_wait', function () {});
}
```

#### Registering New Entities

For a mod, extend `ServerGameAPI` and supply a new `_entityRegistry` that spreads the id1 classes and adds your own:

```typescript
import { entityClasses as id1EntityClasses, ServerGameAPI as id1ServerGameAPI } from '../id1/GameAPI.ts';
import type { EntityClass } from '../id1/entity/BaseEntity.ts';
import EntityRegistry from '../id1/helper/Registry.ts';
import { MyBoss } from './entity/monster/MyBoss.ts';

const entityClasses = [
  ...id1EntityClasses,
  MyBoss,
] satisfies readonly EntityClass[];

class MyModGameAPI extends id1ServerGameAPI {
  static _entityRegistry = new EntityRegistry(entityClasses);
}
```

The client side works the same way for client-only entities (gibs, bubbles), for the static entities a map entity turns itself into, and for the handlers of server-mirrored entities (the player, the fireballs). A `BaseClientEdictHandler` subclass lives in `client/entity/`, mirroring the server's `entity/` folder, declares a static `classname`, and can declare in `static _precache()` what the server has to precache for it, just like a server entity class does. `ClientEdictHandlerRegistry` is the client counterpart of `EntityRegistry`: the server's `_precacheResources()` calls its `precacheAll()` next to the entity registry's, and `ClientGameAPI.GetClientEdictHandler()` looks handlers up in it.

The registry lives on `ServerGameAPI._clientEdictHandlerRegistry`, which `ClientGameAPI._clientEdictHandlerRegistry` points at. A mod defines it once with the id1 handler classes plus its own and points both APIs at it:

```typescript
import { ServerGameAPI as id1ServerGameAPI } from '../id1/GameAPI.ts';
import { ClientGameAPI as Id1ClientGameAPI } from '../id1/client/ClientAPI.ts';
import { clientEdictHandlerClasses as id1ClientEdictHandlerClasses } from '../id1/client/entity/ClientEdictHandlers.ts';
import ClientEdictHandlerRegistry, { type ClientEdictHandlerClass } from '../id1/helper/ClientEdictHandlerRegistry.ts';
import { ShellCasingClientEdictHandler } from './client/entity/ShellCasing.ts';

const clientEdictHandlerClasses = [
  ...id1ClientEdictHandlerClasses,
  ShellCasingClientEdictHandler,
] satisfies readonly ClientEdictHandlerClass[];

const clientEdictHandlerRegistry = new ClientEdictHandlerRegistry(clientEdictHandlerClasses);

class MyModServerGameAPI extends id1ServerGameAPI {
  static _clientEdictHandlerRegistry = clientEdictHandlerRegistry;
}

class MyModClientGameAPI extends Id1ClientGameAPI {
  static _clientEdictHandlerRegistry = clientEdictHandlerRegistry;
}
```

### Spawn Parameters

There’s a way to store information across maps. This is done by Spawn Parameters. Classic Quake used `SetSpawnParms`, `SetNewParms`, `SetChangeParms` and the `parm1`..`parm16` globals. Those hooks no longer exist in the engine contract.

QuakeShack uses a modern spawn-parameter API instead of the classic flow. The engine calls these on the **player entity** (`PlayerEntitySpawnParamsDynamic` in the engine's `source/shared/GameInterfaces.ts`):

* `saveSpawnParameters(): string` when a level change is about to happen
* `restoreSpawnParameters(data)` when the player spawns into a map (`data` is `null` for a player without saved parameters)

That API will allow for more complex serialization/deserialization of spawn parameters.

The `parm1`..`parm16` fields on `ServerGameAPI` are leftovers of the classic flow. Nothing reads them, but they are still `@serializable`, so removing them changes the savegame format.

### Game Lifecycle

A game is limited by a map. Every map starts a new game: each map load creates a fresh `ServerGameAPI`, and `shutdown()` is not called on the old one when a `changelevel` replaces it (it is called when the server shuts down). The engine may restore saved spawn parameters for the connecting player before the normal client lifecycle continues.

### Frame Lifecyle

The server has to run every edict and it will run every edict, when certain conditions are met (e.g. `nextthink` is due).

#### Server Think

* `ServerGameAPI.startFrame`
* Server goes over all active entities, for each of them:
  * if it’s a player, it will go the Player Think route instead
  * it will execute physics engine code
  * invoke `entity.think()` afterwards.

##### Player Think

* `ServerGameAPI.PlayerPreThink`
* Server executes the physics engine code.
* `ServerGameAPI.PlayerPostThink`

#### Client Think

* `ClientEntities.think` execute client-side thinking
* `ClientEntities.emit` entity is staged for rendering in this frame

### Client Connect/Disconnect

* Whenever a client connects, the server is calling:
  * Set a new `player` entity, setting `netname` (player name), `colormap`, `team`. (Subject to change)
  * ~~Spawn parameters (`parm0..15`) are copied from client to the game object. (Subject to change)~~
  * Spawn parameters are restored by invoking `restoreSpawnParameters`.
  * `ServerGameAPI.ClientConnect`
  * `ServerGameAPI.PutClientInServer`
  * (`ClientConnect` and `PutClientInServer` are skipped while a savegame is being restored.)

* When the client reports that it finished loading (`begin`), the server calls the optional `ServerGameAPI.ClientBegin`. id1 does not need it, so it does not implement it.

* When a spawned client disconnects, is kicked, or the server shuts down, the server is calling:
  * `ServerGameAPI.ClientDisconnect`
  * It is not called for a client that never finished spawning, nor for a client the engine drops because its connection failed.

* When a player uses the `give` cheat, the server asks `ServerGameAPI.canGive(classname)`: id1 hands out items and weapons (`item_*`, `weapon_*`), nothing else.

* When a player uses the `ent_create` cheat, the server asks `ServerGameAPI.canSpawn(classname)`: id1 lets it place monsters (`monster_*`), nothing else.
