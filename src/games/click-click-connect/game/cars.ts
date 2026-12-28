import {
  BUTTER,
  type Card,
  CREAM,
  LILAC,
  MINT,
  PEACH,
  PINK,
  SKY,
  STONE,
} from './card';

/** A Gravel Rally car in one of its liveries, or in the colours of a service park team. */
export interface CarCard extends Card {
  /** Its id in Gravel Rally. */
  car: string;
  /** Its livery number there, or the number of the team whose colours it wears. */
  livery?: number;
  team?: number;
}

/** `side`: where its nose points in the picture (read by scripts/click-click-connect/bake-cars.mjs, one card per line). */
const car = (
  id: string,
  livery: number,
  _side: 'left' | 'right',
  name: string,
  bg: string,
): CarCard => ({ id: `${id}-${livery}`, car: id, livery, name, bg });

/** The same for a car as team number `n` runs it (the cars of a Gravel Rally service park). */
const team = (
  id: string,
  n: number,
  _side: 'left' | 'right',
  name: string,
  bg: string,
): CarCard => ({ id: `${id}-team-${n}`, car: id, team: n, name, bg });

/**
 * The cars on the cards: Gravel Rally's released cars, liveries first. No two share a look: no two plain
 * cars in nearly the same shade, a livery only on one of the cars that have it. DOM-free.
 */
// prettier-ignore
export const CARS: readonly CarCard[] = [
  car('citroen_c4', 0, 'left', 'Citroen C4 WRC, red, blue and white', BUTTER),
  car('citroen_c4', 7, 'right', 'Citroen C4 WRC, white, grey and red', MINT),
  team('citroen_c4', 6, 'left', 'Citroen C4 WRC, pink and white', SKY),
  car('fiesta', 0, 'left', 'Fiesta WRC, blue mountains', PEACH),
  team('fiesta', 5, 'right', 'Fiesta WRC, white with lime mountains', LILAC),
  car('lancer_evo_6', 0, 'right', 'Lancer EVO VI, red and white', SKY),
  car('lancer_evo_6', 7, 'left', 'Lancer EVO VI, yellow and black', LILAC),
  team('lancer_evo_6', 7, 'right', 'Lancer EVO VI, turquoise and white', PEACH),
  car('audi_rs6', 7, 'right', 'Audi RS6, white with a red stripe', PINK),
  car('audi_rs6', 8, 'left', 'Audi RS6, white and yellow', SKY),
  car('audi_rs6', 1, 'left', 'Audi RS6, grey', PEACH),
  car('skoda_rally', 0, 'left', 'Skoda Rally, white and green', PINK),
  team('skoda_rally', 6, 'right', 'Skoda Rally, purple and white', BUTTER),
  team('skoda_rally', 8, 'left', 'Skoda Rally, black and red', CREAM),
  car('subie_22b', 0, 'right', 'Subaru WRX STI 22B, blue with a yellow crescent', PINK),
  car('subie_wrx_sti', 8, 'left', 'Subaru WRX STI, blue to purple', MINT),
  car('peugeot_206', 2, 'left', 'Peugeot 206, white', BUTTER),
  car('peugeot_206', 4, 'right', 'Peugeot 206, blue', BUTTER),
  car('zastava_101', 0, 'right', 'Zastava 101, dark green', PEACH),
  car('zastava_101', 3, 'right', 'Zastava 101, light blue', CREAM),
  car('zastava_101', 5, 'left', 'Zastava 101, brown', PINK),
  car('bimmer_gt2', 0, 'left', 'Bimmer GT2, white, blue and red blocks', CREAM),
  team('bimmer_gt2', 2, 'right', 'Bimmer GT2, white, green and black', PEACH),
  car('bimmer_m3', 0, 'right', 'Bimmer M3, white and blue flag', PINK),
  team('bimmer_m3', 3, 'left', 'Bimmer M3, orange and black', SKY),
  team('bimmer_m3', 10, 'right', 'Bimmer M3, green and yellow', LILAC),
  car('ford_gt3', 0, 'right', 'Ford Mustang GT3, dark blue, white and red', STONE),
  car('ford_gt3', 1, 'left', 'Ford Mustang GT3, white with two stripes', LILAC),
  car('merc_190', 0, 'right', 'Mercedes 190E, black', PINK),
  car('merc_190', 3, 'right', 'Mercedes 190E, dark red', SKY),
  car('pezetka', 3, 'right', 'Fiat 126p, red', CREAM),
  car('pezetka', 4, 'left', 'Fiat 126p, light green', BUTTER),
  car('pezetka', 6, 'left', 'Fiat 126p, beige', MINT),
  car('porsche_911_930', 7, 'right', 'Porsche 911 (930), olive green', STONE),
  car('porsche_911_930', 8, 'right', 'Porsche 911 (930), silver with three stripes', MINT),
  car('porsche_911_930', 9, 'left', 'Porsche 911 (930), light blue and orange', CREAM),
];

/** The models in the pictures: all CC BY 4.0, repainted for Gravel Rally (THIRD-PARTY.md has every change and address). */
export const CAR_CREDITS: readonly string[] = [
  '"Citroen C4 WRC Red Bull 2007" by Max',
  '"Ford Fiesta WRC" by kevin',
  '"Mitsubishi Lancer Evolution 6" by vecarz',
  '"Audi RS 6 Avant (C8)" by Mona x Supercars',
  '"Skoda Fabia R5 Rally Car" by SenturyUK',
  '"1998 Subaru Impreza 22B STi" by 007',
  '"2019 Rowen Subaru WRX STI" by Car design',
  '"Peugeot 206" by Alvier',
  '"Zastava 101 (Stojadin)" by Tomislav Tomljenović',
  '"E92 Barnfind" by Tushar Singh',
  '"BMW E46 Coupe - Tuning - Model" by Doomas3D',
  '"2024 Ford Mustang GT3" by kevin',
  '"Mercedes 190E EVO 1982 3D Model Free" by Betier Models',
  '"Polski Fiat (Fiat 126p)" by Martin Trafas (account TinoD2)',
  '"fiat 126p" by subishi',
  '"Porsche 911 (930) Turbo 1975" by Lexyc16',
];
