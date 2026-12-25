import type { BaseClientEdictHandler } from '../../../../shared/ClientEdict.ts';

import Vector from '../../../../shared/Vector.ts';

import { effect } from '../../Defs.ts';

/** How long after the frame that read it a shot is still worth a flash, in seconds: a flash lasts a fifth of a second. */
const SHOT_FRESH_TIME = 0.2;

/**
 * Watches the shots of one entity for its client handler, and lights its muzzle.
 */
export class MuzzleFlashes {
  readonly #handler: BaseClientEdictHandler;

  /** The shots (`ClientEdict.muzzleFlashCount`) that the last call knew of, `null` before the first. */
  #shotsSeen: number | null = null;

  /**
   * @param handler The handler of the entity that shoots.
   */
  constructor(handler: BaseClientEdictHandler) {
    this.#handler = handler;
  }

  /**
   * Counts the shots since the last call. To be called once in every `emit()`. The bit of `EF_MUZZLEFLASH` can be set and
   * cleared again between two frames (two datagrams read in one frame), so the count the engine keeps is what to ask.
   * @returns How many were fired and are still fresh. A shot that the entity was out of view for is left out, and the first call reports none.
   */
  takeNewShots(): number {
    const { clientEdict, engine } = this.#handler;
    const shots = clientEdict.muzzleFlashCount;
    const fresh = this.#shotsSeen === null ? 0 : shots - this.#shotsSeen;
    // the shot was stamped with the clock as it stood when the frame began to read messages, so by now it is one frame old whatever happened
    const recent = engine.Time.local - clientEdict.muzzleFlashTime < SHOT_FRESH_TIME + engine.Time.frame;

    this.#shotsSeen = shots;

    return fresh > 0 && recent ? fresh : 0;
  }

  /**
   * Lights the surroundings of the muzzle when the entity fires.
   * @param newShots What `takeNewShots()` said in this frame.
   */
  light(newShots: number): void {
    const { clientEdict, engine } = this.#handler;

    if ((clientEdict.effects & effect.EF_MUZZLEFLASH) === 0 && newShots === 0) {
      return;
    }

    const dynamicLight = engine.AllocateDynamicLight(clientEdict.num);
    const flashOrigin = new Vector();

    if (engine.GetMuzzleFlashOrigin(clientEdict, flashOrigin)) {
      // a model with a tag at the muzzle, or a weapon in the hand that has one
      dynamicLight.origin = flashOrigin;
    } else {
      const forwardVector = clientEdict.angles.angleVectors().forward;
      dynamicLight.origin = new Vector(
        clientEdict.origin[0] + 20.0 * forwardVector[0],
        clientEdict.origin[1] + 20.0 * forwardVector[1],
        clientEdict.origin[2] + 16.0 + 20.0 * forwardVector[2],
      );
    }

    dynamicLight.radius = 200.0 + Math.random() * 32.0;
    dynamicLight.minlight = 32.0;
    dynamicLight.die = engine.Time.local + 0.2;
    dynamicLight.color = new Vector(1.0, 0.95, 0.85);
  }
}
