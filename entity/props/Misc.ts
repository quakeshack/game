import { serializableObject, serializable } from '../../helper/MiscHelpers.ts';
import { NullEntity } from '../Misc.ts';

/**
 * QUAKED func_fog (0.5 0.5 0.5) ?
 * Support entity for volumetric fog volumes.
 *
 * Fields:
 *  - fog_color - RGB color of the fog, as three space-separated integers (e.g. "128 128 128")
 *  - fog_density - Density of the fog, as a float (e.g. "0.01")
 *  - fog_max_opacity - Maximum opacity of the fog, as a float between 0 and 1 (e.g. "0.8")
 */
@serializableObject
export class FogEntity extends NullEntity {
  static classname = 'func_fog';

  @serializable fog_color = '128 128 128';
  @serializable fog_density = 0.01;
  @serializable fog_max_opacity = 0.8;

  // TODO: make this entity more dynamic, allowing the game to change the parameters
}

/**
 * QUAKED env_cubemap (0 0.5 1) (-8 -8 -8) (8 8 8)
 * A reflection probe: the engine bakes what is seen from here into a cube map that nearby surfaces reflect.
 * Place one in the middle of every room or area with reflective surfaces, about eye height, away from walls.
 * A map with at least one env_cubemap gets no automatically placed probes.
 *
 * Fields:
 *  - size - Ignored (FTE reads it as the cube map resolution; the engine uses r_envprobe_size).
 */
@serializableObject
export class EnvCubemapEntity extends NullEntity {
  static classname = 'env_cubemap';
}
