import { BOARD_SIZE } from './constants';
import type { Card, GameMode, GameType, StepKind } from './types';

export interface ModeConfig {
  readonly mode: GameMode;
  readonly label: string;
  readonly durationSec: number;
  /** Normal modda tur boyunca toplam pass hakkı (kelime bazlı); Harry Potter için `passLimit()`. */
  readonly passLimit: number;
  /** Bir kartta kaç hedef kelime var. */
  readonly wordsPerCard: number;
  /** Sadece 15 Kelime modunda: ipucu kelime limiti. */
  readonly clueLimit?: number;
}

export const MODE_CONFIG: Readonly<Record<GameMode, ModeConfig>> = {
  anlatma: { mode: 'anlatma', label: 'Anlatma', durationSec: 60, passLimit: 3, wordsPerCard: 1 },
  cizme: { mode: 'cizme', label: 'Çizme', durationSec: 90, passLimit: 3, wordsPerCard: 3 },
  kukla: { mode: 'kukla', label: 'Kukla', durationSec: 120, passLimit: 3, wordsPerCard: 3 },
  onbes: { mode: 'onbes', label: '15 Kelime', durationSec: 120, passLimit: 3, wordsPerCard: 3, clueLimit: 15 },
};

/** Oyunda (tahta + karışık basamak çarkı) kullanılan modlar. */
export const ALL_MODES: readonly GameMode[] = ['anlatma', 'cizme', 'kukla', 'onbes'];

/**
 * Sabit modlu basamaklar. Listede olmayan her basamak "Karışık"tır (mod senkron çarkla seçilir).
 *  Kukla (8): 3, 8, 14, 20, 27, 33, 38, 42
 *  Çizme (8): 7, 10, 13, 15, 16, 21, 25, 32
 *  15 Kelime (7): 5, 9, 18, 19, 24, 36, 37
 *  Anlatma (13): 1, 2, 4, 6, 11, 12, 17, 22, 28, 30, 34, 35, 40.
 */
const FIXED_STEPS: Readonly<Record<number, GameMode>> = {
  ...Object.fromEntries([1, 2, 4, 6, 11, 12, 17, 22, 28, 30, 34, 35, 40].map((n) => [n, 'anlatma' as const])),
  ...Object.fromEntries([7, 10, 13, 15, 16, 21, 25, 32].map((n) => [n, 'cizme' as const])),
  ...Object.fromEntries([5, 9, 18, 19, 24, 36, 37].map((n) => [n, 'onbes' as const])),
  ...Object.fromEntries([3, 8, 14, 20, 27, 33, 38, 42].map((n) => [n, 'kukla' as const])),
};

export function stepKind(step: number): StepKind {
  return FIXED_STEPS[step] ?? 'karisik';
}

/** Tahta önceden hesaplanır; render sırasında yeniden üretilmez. Index 0 = basamak 1. */
export const BOARD_STEPS: readonly StepKind[] = Object.freeze(
  Array.from({ length: BOARD_SIZE }, (_, i) => stepKind(i + 1)),
);

/**
 * Takımın oynayacağı basamak: piyonun üstünde durduğu basamak (ör. 3 kelime bilince 3. basamakta
 * durur, sonraki tur o basamağın modunda başlar). Konum 0 = başlangıç → 1. basamak.
 */
export function nextStepFor(position: number): number {
  return Math.min(Math.max(position, 1), BOARD_SIZE);
}

/** Tur net skoru adım olarak uygulanır; negatif skor geri götürmez. */
export function advance(position: number, netScore: number): number {
  return Math.min(BOARD_SIZE, position + Math.max(0, netScore));
}

export function hasWon(position: number): boolean {
  return position >= BOARD_SIZE;
}

/** Harry Potter modunda Anlatıcı'nın her turdaki pass hakkı (bütün oyun modlarında aynı). */
export const HP_PASS_LIMIT = 10;

export function passLimit(mode: GameMode, gameType: GameType): number {
  return gameType === 'hp' ? HP_PASS_LIMIT : MODE_CONFIG[mode].passLimit;
}

/** Kalan pass hakkı (kelime bazlı, tur genelinde toplam). */
export function passesLeft(limit: number, passesUsed: number): number {
  return Math.max(0, limit - passesUsed);
}

/**
 * Pass'in maliyeti: Anlatma'da 1; üçlü kartlarda tik atılmamış ve iptal edilmemiş kelime sayısı.
 * Sunucu (motor) ve istemci (buton disabled kuralı) aynı fonksiyonu kullanır.
 */
export function passCost(card: Card): number {
  return card.kind !== 'triple' ? 1 : card.solved.filter((v, i) => !v && !card.voided[i]).length;
}

export function canPass(limit: number, passesUsed: number, card: Card | null): boolean {
  return card !== null && passesLeft(limit, passesUsed) >= passCost(card);
}

/** Bu isimle (büyük/küçük harf, Türkçe i/ı fark etmez) oynayan Anlatıcı'nın turlarına ek süre verilir. */
export const BONUS_NAME = 'yujin';
export const BONUS_SECONDS = 15;

const foldName = (s: string): string => s.trim().replace(/[İIı]/g, 'i').toLowerCase();

export function bonusSecondsFor(name: string): number {
  return foldName(name) === BONUS_NAME ? BONUS_SECONDS : 0;
}

/** Turun toplam süresi (sn): mod süresi + Anlatıcı'ya özel ek süre. */
export function roundDurationSec(mode: GameMode, narratorName: string): number {
  return MODE_CONFIG[mode].durationSec + bonusSecondsFor(narratorName);
}
