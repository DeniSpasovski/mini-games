/**
 * The team's spare wheels on the setup screen: the shown car's own rims in the game's own tyres, by compound. Built like
 * the wheels on the car (`buildWheelSet`), so size, tread and sidewall print are the same.
 */
import type { BufferGeometry, Material } from 'three';
import { buildWheelSet, createRimMaterial } from '../cars/shared/car-model';
import { liveryInfo } from '../cars/shared/livery';
import { loadRimUnits, rimColorFor } from '../cars/shared/stl-wheel';
import { tyreMaterial } from '../cars/shared/tyre-tread';
import type { CarDef } from '../cars/shared/types';
import { axleRadius, tyreSizeFor } from '../physics/car-tyres';
import type { TyreId } from '../physics/tyres';

/** A wheel to put down (wheel space: axle X, outer face +X, origin in its middle). */
export interface SpareWheel {
  /** The tyre and the rim. */
  parts: { geometry: BufferGeometry; material: Material | Material[] }[];
  /** The same tyre with its tread in the normal map alone, for a stack behind the car. */
  low: BufferGeometry;
  /** Overall width and radius (m). */
  width: number;
  radius: number;
}

export class SpareWheels {
  /** Resolves once the car's rims are here (`get` needs them). */
  readonly ready: Promise<void>;
  private rims: ReadonlyMap<string, BufferGeometry> = new Map();
  private made = new Map<TyreId, SpareWheel>();
  private owned: { dispose(): void }[] = [];
  private disposed = false;

  constructor(
    private def: CarDef,
    private livery: number,
  ) {
    this.ready = loadRimUnits(def.model).then((rims) => {
      if (this.disposed) for (const r of rims.values()) r.dispose();
      else this.rims = rims;
    });
  }

  /** The front wheel on `tyre` (built once per compound). */
  get(tyre: TyreId): SpareWheel {
    let wheel = this.made.get(tyre);
    if (!wheel) {
      const { model, physics } = this.def;
      const set = buildWheelSet(this.def, tyre, this.rims, 'front', true);
      // (a spare has no brakes)
      set.caliper.dispose();
      set.disc?.dispose();
      const paint = createRimMaterial(
        liveryInfo(this.def, this.livery).rim ?? rimColorFor(model, tyre),
        set.rim.hasAttribute('color'),
        model.rim.finish === 'satin',
        model.rim.finish === 'painted',
      );
      this.owned.push(set.tire, set.tireLow!, set.rim, paint);
      wheel = {
        parts: [
          // (the compound's shared materials: no dust on a fresh tyre)
          { geometry: set.tire, material: tyreMaterial(tyre) },
          { geometry: set.rim, material: paint },
        ],
        low: set.tireLow!,
        width: tyreSizeFor(physics, tyre).width,
        radius: axleRadius(physics, tyre, 'front'),
      };
      this.made.set(tyre, wheel);
    }
    return wheel;
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.rims.values()) r.dispose();
    for (const o of this.owned) o.dispose();
  }
}
