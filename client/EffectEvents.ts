import type { ClientEngineAPI } from '../../../shared/GameInterfaces.ts';
import type Vector from '../../../shared/Vector.ts';

import { clientEvent, clientEventName } from '../Defs.ts';
import { clientEvents } from '../Events.ts';

type Sound = ReturnType<ClientEngineAPI['LoadSound']>;

interface EffectSounds {
  readonly tink: Sound;
  readonly ricochets: readonly [Sound, Sound, Sound];
  readonly explosion: Sound;
  readonly wizardHit: Sound;
}

/** The palette row of the grey impact particles. */
const IMPACT_COLOR = 0;

/** The palette row of a scrag's spit. */
const WIZARD_SPIT_COLOR = 20;

/**
 * Draws the effects the server sends as client events: explosions, impacts, splashes and beams, from the engine's
 * `Effects` primitives, with their lights and sounds. The server only says where; what it looks and sounds like is
 * decided here, as Quake's client did for its temporary entities.
 */
export class EffectEvents {
  readonly #engine: ClientEngineAPI;
  readonly #random: () => number;
  #sounds: EffectSounds | null = null;

  /**
   * @param random Where the impact sounds take their chance from, a number in [0, 1).
   */
  constructor(engine: ClientEngineAPI, random: () => number = Math.random) {
    this.#engine = engine;
    this.#random = random;
  }

  /**
   * Loads the sounds and subscribes to the events. Called from every `ClientGameAPI.init()`: the per-connection bus
   * drops the listeners on every disconnect and map load.
   */
  init(): void {
    this.#sounds = {
      tink: this.#engine.LoadSound('weapons/tink1.wav'),
      ricochets: [
        this.#engine.LoadSound('weapons/ric1.wav'),
        this.#engine.LoadSound('weapons/ric2.wav'),
        this.#engine.LoadSound('weapons/ric3.wav'),
      ],
      explosion: this.#engine.LoadSound('weapons/r_exp3.wav'),
      wizardHit: this.#engine.LoadSound('wizard/hit.wav'),
    };

    const events = clientEvents(this.#engine);

    events.subscribe(clientEventName(clientEvent.EMIT_EXPLOSION), (origin: Vector): void => {
      this.#explosion(origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_TAR_EXPLOSION), (origin: Vector): void => {
      this.#engine.Effects.BlobExplosion(origin);
      this.#engine.PlaySoundAt(this.#sounds!.explosion, origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_SPIKE_IMPACT), (origin: Vector): void => {
      this.#engine.Effects.ParticleBurst(origin, IMPACT_COLOR, 10);
      this.#playImpactSound(origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_SUPERSPIKE_IMPACT), (origin: Vector): void => {
      this.#engine.Effects.ParticleBurst(origin, IMPACT_COLOR, 20);
      this.#playImpactSound(origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_GUNSHOT), (origin: Vector): void => {
      this.#engine.Effects.ParticleBurst(origin, IMPACT_COLOR, 20);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_WIZARD_SPIKE_IMPACT), (origin: Vector): void => {
      this.#engine.Effects.ParticleBurst(origin, WIZARD_SPIT_COLOR, 20);
      this.#engine.PlaySoundAt(this.#sounds!.wizardHit, origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_LAVA_SPLASH), (origin: Vector): void => {
      this.#engine.Effects.LavaSplash(origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_TELEPORT_SPLASH), (origin: Vector): void => {
      this.#engine.Effects.TeleportSplash(origin);
    });
    events.subscribe(clientEventName(clientEvent.EMIT_BEAM), (shooterEdictId: number, model: string, start: Vector, end: Vector): void => {
      this.#engine.Effects.Beam(shooterEdictId, this.#engine.GetModel(model), start, end);
    });
  }

  /**
   * A rocket's or a grenade's explosion: the particles, a bright light that shrinks for half a second, the sound.
   */
  #explosion(origin: Vector): void {
    this.#engine.Effects.Explosion(origin);

    const light = this.#engine.AllocateDynamicLight(0);
    light.origin = origin.copy();
    light.radius = 350.0;
    light.die = this.#engine.Time.local + 0.5;
    light.decay = 300.0;

    this.#engine.PlaySoundAt(this.#sounds!.explosion, origin);
  }

  /**
   * A nail's impact sound, as Quake's client picked it (`rand() % 5`, then `rand() & 3`): a tink four times in five,
   * otherwise a ricochet, the third of them twice as often as each of the others.
   */
  #playImpactSound(origin: Vector): void {
    const sounds = this.#sounds!;

    if (Math.floor(this.#random() * 5) !== 0) {
      this.#engine.PlaySoundAt(sounds.tink, origin);
      return;
    }

    switch (Math.floor(this.#random() * 4)) {
      case 1:
        this.#engine.PlaySoundAt(sounds.ricochets[0], origin);
        break;
      case 2:
        this.#engine.PlaySoundAt(sounds.ricochets[1], origin);
        break;
      default:
        this.#engine.PlaySoundAt(sounds.ricochets[2], origin);
        break;
    }
  }
}
