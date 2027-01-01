/**
 * The baked vehicles only some maps have, each a file of its own (0.3 to 0.8 MB) fetched with the map that places it:
 * `loadMap` loads the groups of its entry (maps/index.ts), the asset debugger all of them. The street cars and the
 * service vans stand on every map and come with the game script.
 */
const FILES = {
  /** The European ambulance. */
  ambulance: () => import('./eu-ambulance.data'),
  /** The fire engines, the US and the Macedonian one. */
  fire: () => import('./fire-trucks.data'),
  /** The US patrol car and ambulance. */
  us: () => import('./us-emergency.data'),
  tractor: () => import('./old-tractor.data'),
  /** The lorries: the start row of Ajvatovci, the service parks' tractor-trailer, the recovery truck. */
  lorries: () =>
    import('../../maps/ajvatovci/start-row/build/truck-models.data'),
};
type Files = typeof FILES;
export type VehicleGroup = keyof Files;
export const VEHICLE_GROUPS = Object.keys(FILES) as VehicleGroup[];

const loading = new Map<VehicleGroup, Promise<void>>();
const loaded: { [G in VehicleGroup]?: Awaited<ReturnType<Files[G]>> } = {};

/** Fetches the models of these groups, before anything builds their vehicles. */
export async function loadVehicles(...groups: VehicleGroup[]): Promise<void> {
  await Promise.all(
    groups.map((g) => {
      let p = loading.get(g);
      if (!p) {
        p = FILES[g]().then((file) => {
          Object.assign(loaded, { [g]: file });
        });
        loading.set(g, p);
      }
      return p;
    }),
  );
}

/** What group `g`'s file holds. */
export function vehicleData<G extends VehicleGroup>(
  g: G,
): Awaited<ReturnType<Files[G]>> {
  const file = loaded[g];
  if (!file)
    throw new Error(`Vehicles "${g}": not loaded (maps/index.ts \`vehicles\`)`);
  return file;
}

/** The catalog assets built from each group. */
export const VEHICLE_ASSETS: Record<string, VehicleGroup> = {
  ambulance: 'ambulance',
  fire_truck: 'fire',
  fire_truck_mk: 'fire',
  police_car: 'us',
  ambulance_us: 'us',
  old_tractor: 'tractor',
  service_semi: 'lorries',
  service_tow: 'lorries',
};
