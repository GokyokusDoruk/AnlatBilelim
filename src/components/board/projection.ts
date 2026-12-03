/**
 * Tahtayı "yüksekten, eğik bakış" göstermek için düzlem -> ekran izdüşümü (saf fonksiyonlar).
 * Düzlem X ekseni etrafında eğilir, uzak taraf (üst) perspektifle küçülür. Canvas / WebGL yok:
 * her şey SVG olarak çizilir, bu yüzden sızıntı ve performans riski taşımaz.
 */
import { VIEW } from './spiral';

export const SCREEN_W = VIEW;
export const SCREEN_H = 300;

const TILT = (52 * Math.PI) / 180;
const COS = Math.cos(TILT);
const SIN = Math.sin(TILT);
const DIST = 800;
const FIT = 0.88;
const CY = 150;

export interface Proj {
  readonly x: number;
  readonly y: number;
  /** Perspektif ölçeği: yakın > 1, uzak < 1 (nesne boyutları buna göre çarpılır). */
  readonly s: number;
}

export function project(px: number, py: number): Proj {
  const u = px - VIEW / 2;
  const v = py - VIEW / 2;
  const z = -v * SIN; // üst taraf kameradan uzak
  const s = (DIST / (DIST + z)) * FIT;
  return { x: VIEW / 2 + u * s, y: CY + v * COS * s, s };
}

/** Dikey izdüşüm oranı (daire -> elips yüksekliği). */
export const SQUASH = COS;
