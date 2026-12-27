// Drawing for the village street. Pure canvas, no state.
//
// The street is cut into tiles, one for each house, so a long street is many small
// canvases and buying a house draws one. Hills and clouds are worked out from the
// place on the whole street, so they run on from one tile to the next.
import { blit, getSprite } from '../../js/assets.ts';
import { BOARD, BOARD_HALF, type Folk, type StreetSize } from '../../js/village.ts';
import type { Look, Outside, StreetLook } from '../../types/craftrush.js';

export interface Tile {
  wide: number;
  /** how far along the street this one starts */
  from: number;
  outside: Outside;
  street: StreetLook;
  size: StreetSize;
  /** a tree stands on the line between two tiles of one town, half on each */
  treeLeft: boolean; treeRight: boolean;
  house?: { town: Look; look: Look; index: number; number: string };
  plot?: boolean;
}

type G = CanvasRenderingContext2D;
const box = (g: G, colour: string, x: number, y: number, w: number, h: number) => { g.fillStyle = colour; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
/** The same number for the same place, so nothing jumps about when it is drawn again. */
const chance = (n: number) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };

/** 3 by 5 digits, a row of bits each. */
const FONT = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71122', '75757', '75717'];

function digits(g: G, text: string, x: number, y: number, colour: string) {
  [...text].forEach((ch, i) => [...FONT[+ch]].forEach((row, r) => {
    for (let b = 0; b < 3; b++) if (+row & (4 >> b)) box(g, colour, x + i * 4 + b, y + r, 1, 1);
  }));
}

function wall(g: G, look: Look, x: number, y: number, w: number, h: number) {
  const line = (dx: number, dy: number, lw: number, lh: number) => box(g, look.wallAlt, x + dx, y + dy, lw, Math.min(lh, h - dy));
  box(g, look.wall, x, y, w, h);
  if (look.pattern === 'bricks') {
    for (let r = 0, row = 0; r < h; r += 4, row++) {
      if (r + 3 < h) line(0, r + 3, w, 1);
      for (let c = row % 2 ? 4 : 8; c < w; c += 8) line(c, r, 1, 3);
    }
  } else if (look.pattern === 'tiles') {
    for (let r = 6; r < h; r += 7) line(0, r, w, 1);
    for (let c = 7; c < w; c += 8) line(c, 0, 1, h);
  } else for (let r = 4; r < h; r += 5) line(0, r, w, 1);
}

function pane(g: G, s: StreetLook, trim: string, flowers: string, x: number, y: number, w: number) {
  box(g, trim, x - 1, y - 1, w + 2, 11);
  box(g, s.glass, x, y, w, 9);
  box(g, s.glow, x, y, 2, 9);
  for (let c = 4; c < w; c += 5) box(g, trim, x + c, y, 1, 9);
  box(g, trim, x, y + 4, w, 1);
  box(g, trim, x - 2, y + 10, w + 4, 2);
  for (let c = -1; c < w + 1; c += 3) box(g, flowers, x + c, y + 9, 2, 1);
}

/** The roofs are what tells one town from another at a glance. */
function roof(g: G, o: Outside, town: Look, cx: number, y: number) {
  const { shape, colour, alt } = o.roof;
  if (shape === 'flat') {
    box(g, town.trim, cx - 26, y - 6, 52, 7);
    wall(g, town, cx - 25, y - 5, 50, 5);
    for (let c = 0; c < 5; c++) box(g, town.trim, cx - 26 + c * 12, y - 9, 4, 4);
    for (let c = 0; c < 9; c++) box(g, c % 2 ? alt : colour, cx - 27 + c * 6, y + 2, 6, c % 2 ? 5 : 6);
    return;
  }
  const high = { gable: 18, steep: 25, round: 21 }[shape];
  for (let r = 0; r < high; r++) {
    const half = Math.round(shape === 'gable' ? 29 - r * 0.62 : shape === 'steep' ? 29 - r * 1.12 : 29 * Math.sqrt(1 - (r / high) ** 2));
    if (half < 1) break;
    box(g, r === 0 ? town.trim : colour, cx - half, y - r, half * 2, 1);
    if (shape === 'round') continue;
    if (r % 5 === 4) box(g, alt, cx - half + 1, y - r, half * 2 - 2, 1);
    else if (r) for (let c = r % 10 < 5 ? 5 : 1; c < half * 2 - 1; c += 8) box(g, alt, cx - half + c, y - r, 1, 1);
    if (shape === 'steep') { box(g, o.grass, cx - half, y - r, 3, 1); box(g, o.grass, cx + half - 3, y - r, 3, 1); }
  }
  if (shape === 'round') for (const [dx, dy, d] of [[-19, 6, 5], [-7, 13, 6], [8, 6, 5], [15, 12, 4], [-9, 3, 3], [20, 4, 3]]) {
    box(g, alt, cx + dx, y - dy - d + 2, d, d - 2); box(g, alt, cx + dx + 1, y - dy - d + 1, d - 2, d);
  }
  if (shape === 'gable') box(g, town.trim, cx - 19, y - high, 38, 2);
}

function house(g: G, t: Tile, cx: number) {
  const { town, look, index, number } = t.house!, s = t.street, base = t.size.ground;
  const kind = index % 4, w = 46, h = kind === 1 ? 37 : 29, x = cx - w / 2, y = base - h;
  if (t.outside.roof.shape !== 'flat' && t.outside.roof.shape !== 'round') {
    const at = kind % 2 ? cx - 17 : cx + 10;
    box(g, s.stoneAlt, at - 1, y - 22, 9, 3); box(g, s.stone, at, y - 19, 7, 19);
    box(g, s.stoneAlt, at, y - 14, 4, 1); box(g, s.stoneAlt, at + 3, y - 9, 4, 1);
  }
  wall(g, town, x, y, w, h);
  box(g, town.trim, x, y, 2, h); box(g, town.trim, x + w - 2, y, 2, h);
  box(g, s.stone, x - 1, base - 4, w + 2, 4);
  for (let c = 0; c < w; c += 7) box(g, s.stoneAlt, x + c, base - 4 + (c % 2) * 2, 5, 1);
  roof(g, t.outside, town, cx, y);

  // the door wears the paint they chose inside, so painted houses can be told apart from the street
  const door = cx + [0, -11, 11, 0][kind], paint = look.id === town.id ? t.outside.roof.colour : look.wall;
  box(g, town.trim, door - 7, base - 21, 14, 21);
  box(g, paint, door - 5, base - 19, 10, 19);
  box(g, town.trim, door - 1, base - 19, 1, 19);
  box(g, s.glow, door + 2, base - 11, 2, 2);
  box(g, s.stone, door - 8, base - 1, 16, 3);
  if (number) {
    const wide = number.length * 4 + 3;
    box(g, town.trim, door - wide / 2 - 1, base - 30, wide + 2, 9);
    box(g, s.kerb, door - wide / 2, base - 29, wide, 7);
    digits(g, number, Math.round(door - wide / 2) + 2, base - 28, s.ink);
  }
  const blooms = t.outside.tree.palette?.f ?? t.outside.roof.colour, sill = base - 18;
  if (kind === 1) { pane(g, s, town.trim, blooms, cx + 3, sill, 14); pane(g, s, town.trim, blooms, cx + 5, sill - 15, 9); }
  else if (kind === 2) pane(g, s, town.trim, blooms, cx - 17, sill, 14);
  else { pane(g, s, town.trim, blooms, cx - 19, sill, 9); pane(g, s, town.trim, blooms, cx + 10, sill, 9); }

  // the garden
  const fence = t.outside.fence ?? s.fence;
  box(g, s.road, door - 5, base + 2, 10, 8);
  box(g, s.roadAlt, door - 4, base + 4, 4, 1); box(g, s.roadAlt, door, base + 7, 4, 1);
  for (let c = 3; c < t.wide - 2; c += 4) if (Math.abs(c + 1 - door) > 7) {
    box(g, fence, c, base + 3, 2, 7);
  }
  for (const [from, to] of [[2, door - 7], [door + 8, t.wide - 2]]) if (to > from) box(g, fence, from, base + 5, to - from, 1);
}

/** Where the plus on a plot's board starts. The price starts there too: it is the side of the board that a phone shows. */
export const PLUS = BOARD - 16;

function plot(g: G, t: Tile, cx: number) {
  const s = t.street, base = t.size.ground;
  box(g, s.road, cx - 25, base - 3, 50, 9);
  for (let c = 0; c < 50; c += 6) { box(g, s.kerb, cx - 25 + c, base - 4, 3, 1); box(g, s.kerb, cx - 25 + c, base + 6, 3, 1); }
  for (const c of [-13, 10]) box(g, s.post, BOARD + c, base - 14, 3, 15);
  box(g, s.post, BOARD - BOARD_HALF, base - 45, BOARD_HALF * 2, 33);
  box(g, s.kerb, BOARD - BOARD_HALF + 2, base - 43, BOARD_HALF * 2 - 4, 29);
  const spr = getSprite('ui_house');
  // the plus first: it is what a phone still shows beside the house next door
  const plus = t.outside.tree.palette?.G ?? s.post;
  box(g, plus, PLUS, base - 35, 9, 3); box(g, plus, PLUS + 3, base - 38, 3, 9);
  blit(g, spr, 0, BOARD + 6, base - 34, 13);
}

export function drawTile(cv: HTMLCanvasElement, t: Tile) {
  const { street: s, outside: o, size: { high, ground, road }, wide } = t;
  cv.width = wide; cv.height = high;
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, wide, high);   // the sky is behind the canvas, the same all along

  // small clouds far off, bigger ones nearer the top
  for (const [every, low, tall, big, seed] of [[70, 0.42, 0.2, 0.7, 7], [110, 0.12, 0.26, 1.5, 50]]) {
    for (let cell = Math.floor((t.from - 60) / every); cell * every < t.from + wide; cell++) {
      const x = cell * every + chance(cell + seed) * every * 0.4 - t.from, y = ground * (low + chance(cell + seed * 2) * tall), w = (16 + chance(cell + seed * 3) * 12) * big;
      box(g, s.cloud, x, y, w, 4 * big); box(g, s.cloud, x + w * 0.15, y - 3 * big, w * 0.5, 3 * big); box(g, s.cloud, x + w * 0.4, y - 5 * big, w * 0.3, 5 * big);
    }
  }
  const lift = ground / 74, leaf = Math.min(1.35, Math.max(1, ground / 88));
  for (let x = 0; x < wide; x++) {
    const at = t.from + x;
    const far = ground - lift * (25 + 9 * Math.sin(at / 47) + 4 * Math.sin(at / 19)), near = ground - lift * (11 + 5 * Math.sin(at / 31 + 2) + 2 * Math.sin(at / 11));
    box(g, s.hillFar, x, far, 1, ground - far); box(g, s.hill, x, near, 1, ground - near);
  }

  box(g, o.grass, 0, ground - 2, wide, high - ground + 2);
  for (let i = 0; i < wide / 5; i++) box(g, o.grassAlt, chance(t.from + i) * wide, ground - 1 + chance(t.from + i + 0.5) * 10, 3, 1);
  const tree = (x: number, h: number) => blit(g, getSprite(o.tree.sprite, o.tree.palette, 'street'), 0, x, ground + 1, h * leaf);
  if (t.treeLeft) tree(0, 40);
  if (t.treeRight) tree(wide, 40);
  if (!t.house && !t.plot) for (let x = 14; x < wide - 8; x += 27) tree(x, 34 + chance(t.from + x) * 14);

  if (t.house) house(g, t, wide / 2);
  if (t.plot) plot(g, t, wide / 2);
  const flowers = getSprite('flowers');
  if (!t.house && !t.plot) blit(g, flowers, 0, wide * (0.2 + chance(t.from) * 0.1), ground + 9, 7);

  box(g, s.kerb, 0, road - 4, wide, 4); box(g, s.kerbAlt, 0, road - 1, wide, 1);
  for (let x = 12 - (t.from % 13); x < wide; x += 13) if (x >= 0) box(g, s.kerbAlt, x, road - 4, 1, 3);
  box(g, s.road, 0, road, wide, high - road);
  for (let i = 0; i < wide * (high - road) / 160; i++) {
    box(g, s.roadAlt, chance(t.from + i * 3.1) * wide, road + 2 + chance(t.from + i * 5.3) * (high - road - 6), 3 + chance(i) * 4, 1);
  }
  box(g, o.grass, 0, high - 4, wide, 4);
  for (let x = 0; x < wide; x += 3) box(g, o.grass, x, high - 4 - chance(t.from + x) * 3, 2, 3);

  if (t.house) {   // a lamp by the gate
    box(g, s.post, 4, road - 27, 2, 26); box(g, s.post, 2, road - 29, 6, 2); box(g, s.post, 3, road - 37, 4, 1);
    box(g, s.glow, 2, road - 36, 6, 7); box(g, s.post, 3, road - 2, 4, 1);
  }
}

/** Standing, stepping and waving, side by side. The street slides the strip along. */
export function drawFolk(cv: HTMLCanvasElement, folk: Folk) {
  const spr = getSprite(folk.def.sprite, folk.def.looks[folk.look], folk.def.id);
  const cell = spr.w + 2;   // a gap all round, or a sliver of the next drawing shows at some sizes
  cv.width = cell * spr.frames.length; cv.height = spr.h;
  const g = cv.getContext('2d')!;
  spr.frames.forEach((frame, i) => g.drawImage(frame, i * cell + 1, 0));
}
