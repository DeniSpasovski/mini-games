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

/** A Gravel Rally car in one of its liveries. */
export interface CarCard extends Card {
  /** Its id and livery number in Gravel Rally. */
  car: string;
  livery: number;
}

/** `side`: where its nose points in the picture (read by scripts/click-click-connect/bake-cars.mjs, one card per line). */
const car = (
  id: string,
  livery: number,
  _side: 'left' | 'right',
  name: string,
  bg: string,
): CarCard => ({ id: `${id}-${livery}`, car: id, livery, name, bg });

/**
 * The cars on the cards: Gravel Rally's released cars, most in two or three liveries that differ at a glance, on
 * different card colours and two of them facing opposite ways. DOM-free.
 */
// prettier-ignore
export const CARS: readonly CarCard[] = [
  car('citroen_c4', 0, 'left', 'Citroen C4 WRC, red, blue and white', BUTTER),
  car('citroen_c4', 7, 'right', 'Citroen C4 WRC, white, grey and red', MINT),
  car('fiesta', 0, 'left', 'Fiesta WRC, blue mountains', PEACH),
  car('fiesta', 6, 'right', 'Fiesta WRC, yellow', SKY),
  car('fiesta', 7, 'left', 'Fiesta WRC, green', PINK),
  car('lancer_evo_6', 0, 'right', 'Lancer EVO VI, red and white', SKY),
  car('lancer_evo_6', 7, 'left', 'Lancer EVO VI, yellow and black', LILAC),
  car('audi_rs6', 8, 'left', 'Audi RS6, white and yellow', SKY),
  car('audi_rs6', 4, 'right', 'Audi RS6, red', CREAM),
  car('audi_rs6', 1, 'left', 'Audi RS6, grey', BUTTER),
  car('skoda_rally', 0, 'left', 'Skoda Rally, white and green', PINK),
  car('skoda_rally', 3, 'right', 'Skoda Rally, blue', CREAM),
  car('subie_22b', 0, 'right', 'Subaru WRX STI 22B, blue with a yellow crescent', PINK),
  car('subie_22b', 2, 'left', 'Subaru WRX STI 22B, white', PEACH),
  car('subie_wrx_sti', 8, 'left', 'Subaru WRX STI, blue to purple', MINT),
  car('peugeot_206', 0, 'left', 'Peugeot 206, red', MINT),
  car('peugeot_206', 4, 'right', 'Peugeot 206, blue', BUTTER),
  car('zastava_101', 2, 'left', 'Zastava 101, red', BUTTER),
  car('zastava_101', 3, 'right', 'Zastava 101, light blue', CREAM),
  car('zastava_101', 5, 'left', 'Zastava 101, brown', PINK),
  car('bimmer_gt2', 0, 'left', 'Bimmer GT2, white, blue and red blocks', CREAM),
  car('bimmer_gt2', 6, 'right', 'Bimmer GT2, orange', SKY),
  car('bimmer_gt2', 8, 'left', 'Bimmer GT2, green', LILAC),
  car('bimmer_m3', 0, 'right', 'Bimmer M3, white and blue flag', PINK),
  car('bimmer_m3', 6, 'left', 'Bimmer M3, yellow', MINT),
  car('ford_gt3', 1, 'left', 'Ford Mustang GT3, white with two stripes', LILAC),
  car('ford_gt3', 6, 'right', 'Ford Mustang GT3, orange', MINT),
  car('ford_gt3', 3, 'left', 'Ford Mustang GT3, light blue', STONE),
  car('merc_190', 0, 'left', 'Mercedes 190E, black', CREAM),
  car('merc_190', 3, 'right', 'Mercedes 190E, dark red', SKY),
  car('pezetka', 2, 'left', 'Fiat 126p, sand yellow', LILAC),
  car('pezetka', 3, 'right', 'Fiat 126p, red', PEACH),
  car('pezetka', 4, 'left', 'Fiat 126p, light green', BUTTER),
  car('porsche_911_930', 0, 'right', 'Porsche 911 (930), yellow', PINK),
  car('porsche_911_930', 9, 'left', 'Porsche 911 (930), light blue and orange', CREAM),
  car('porsche_911_930', 7, 'right', 'Porsche 911 (930), olive green', STONE),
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
