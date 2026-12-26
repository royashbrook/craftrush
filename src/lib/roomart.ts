// Drawing for the house: friends built from separate limbs so they can swing,
// and the wide room behind them. Pure canvas, no state.
import { blit, getSprite, hasSprite } from '../../js/assets.ts';
import { COSMETICS, SKINS } from '../../js/config.ts';
import type { Friend } from '../../js/house.ts';
import type { Look, Palette } from '../../types/craftrush.js';

/** Arm and leg angles in radians. */
export interface Pose { aL: number; aR: number; lL: number; lR: number }
const REST: Pose = { aL: 0, aR: 0, lL: 0, lR: 0 };

/** A friend stands 80 units tall, with room above for a tall hat. */
export const FRIEND_W = 56, FRIEND_H = 96;

function limb(g: CanvasRenderingContext2D, name: string, palette: Palette | null, x: number, y: number, h: number, angle: number) {
  const spr = getSprite(name, palette, name);
  const w = spr.w * (h / spr.h);
  g.save(); g.translate(x, y); g.rotate(angle);
  g.drawImage(spr.frames[0], -w / 2, 0, w, h); // top edge at the joint, hangs down
  g.restore();
}

/** Draw a friend facing us. A skin this version does not have gets a plain stand-in. */
export function drawFriend(cv: HTMLCanvasElement, friend: Friend, pose: Pose | null = null) {
  const g = cv.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cv.width, cv.height);
  g.imageSmoothingEnabled = false;
  const S = cv.height / FRIEND_H;
  g.setTransform(S, 0, 0, S, cv.width / 2, 16 * S);
  const P = pose ?? REST;
  const skin = SKINS.find((s) => s.id === friend.skin);
  const palette = skin?.palette ?? null;
  const shoulder = 30, hip = 50;

  const cape = COSMETICS.cape.find((c) => c.id === friend.cape);
  if (cape?.colors) {
    const spr = getSprite('cape', cape.colors, cape.id);
    g.save(); g.translate(0, shoulder - 4); g.rotate((P.lL + P.lR) * 0.15);
    g.drawImage(spr.frames[0], -15, 0, 30, 34);
    g.restore();
  }
  limb(g, 'pm_leg', palette, -4.5, hip, 26, P.lL);
  limb(g, 'pm_leg', palette, 4.5, hip, 26, P.lR);
  const torso = getSprite('pm_torso', palette, friend.skin);
  const tw = torso.w * (24 / torso.h);
  g.drawImage(torso.frames[0], -tw / 2, hip - 24, tw, 24);
  limb(g, 'pm_arm', palette, -9, shoulder, 22, P.aL);
  limb(g, 'pm_arm', palette, 9, shoulder, 22, P.aR);
  const head = getSprite(skin?.head ?? 'head_fallback');
  const hw = head.w * (24 / head.h);
  g.drawImage(head.frames[0], -hw / 2, 4, hw, 24);
  const hat = COSMETICS.hat.find((h) => h.id === friend.hat);
  if (hat?.sprite && hasSprite(hat.sprite)) {
    const spr = getSprite(hat.sprite);
    const w = hw * 1.05, h = spr.h * (w / spr.w);
    g.drawImage(spr.frames[0], -w / 2, 7 - h, w, h);
  }
}

/**
 * The whole wide room: a patterned wall, a floor with some depth, windows and a
 * door. Drawn small and scaled up, so the wall has the same chunky pixels as
 * everything standing in front of it. Returns nothing; it sizes the canvas.
 */
export function drawRoom(cv: HTMLCanvasElement, look: Look, roomW: number, roomH: number, unit: number) {
  const px = Math.max(1, unit * 2.4); // screen pixels per drawn pixel, near what the furniture uses
  const W = Math.max(40, Math.round(roomW / px)), H = Math.max(40, Math.round(roomH / px));
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  const floorY = Math.round(H * 0.56);
  const box = (colour: string, x: number, y: number, w: number, h: number) => { g.fillStyle = colour; g.fillRect(x, y, w, h); };

  box(look.wall, 0, 0, W, floorY);
  if (look.pattern === 'bricks') {
    for (let y = 0, row = 0; y < floorY; y += 6, row++) {
      box(look.wallAlt, 0, y + 5, W, 1);
      for (let x = row % 2 ? 0 : 6; x < W; x += 12) box(look.wallAlt, x, y, 1, 5);
    }
  } else if (look.pattern === 'tiles') {
    for (let y = 0; y < floorY; y += 10) box(look.wallAlt, 0, y, W, 1);
    for (let x = 0; x < W; x += 10) box(look.wallAlt, x, 0, 1, floorY);
  } else {
    for (let y = 0, row = 0; y < floorY; y += 8, row++) {
      box(look.wallAlt, 0, y, W, 1);
      for (let x = row % 2 ? 42 : 0; x < W; x += 84) box(look.wallAlt, x, y, 1, 8);
    }
  }
  box(look.floor, 0, floorY, W, H - floorY);
  for (let y = floorY + 3, step = 3; y < H; step *= 1.34, y += step) box(look.floorAlt, 0, Math.round(y), W, 1);
  box(look.trim, 0, floorY - 3, W, 4);

  const windowH = Math.min(26, Math.round(floorY * 0.34)), doorH = Math.min(46, Math.round(floorY * 0.62));
  for (const at of [0.2, 0.52]) blit(g, getSprite('room_window'), 0, Math.round(W * at), Math.round(floorY * 0.45), windowH);
  blit(g, getSprite('room_door'), 0, Math.round(W * 0.8), floorY + 1, doorH);
}
