/**
 * Harry Potter modu: binalar ve tur çizelgesi (saf fonksiyonlar).
 *
 * "Sütun" (lap): bütün takımların sırayla aynı türü oynadığı grup. Her sütunda her takım
 * tam bir anlatıcı ve tam bir denetleyici çıkarır.
 */
import type { GameMode, TeamId } from './types';

export const HOUSE_NAMES: Readonly<Record<TeamId, string>> = {
  A: 'Gryffindor',
  B: 'Hufflepuff',
  C: 'Ravenclaw',
  D: 'Slytherin',
};

export const HP_SEQUENCE: readonly GameMode[] = ['anlatma', 'onbes', 'cizme', 'kukla'];

/** Takım başına tur sayısı: en kalabalık takım × 2. */
export function lapsFor(teamSizes: readonly number[]): number {
  return Math.max(0, ...teamSizes) * 2;
}

/**
 * Sütunun türü. 4'ün katı büyüklükte takım varsa sıra her 4 sütunda bir kayar; yoksa kaymaz
 * (ör. 3 kişilik takımda kaydırma, önleyeceği tekrarı kendisi yaratırdı).
 */
export function modeForLap(lap: number, teamSizes: readonly number[]): GameMode {
  const n = HP_SEQUENCE.length;
  const shift = teamSizes.some((s) => s % n === 0) ? Math.floor(lap / n) : 0;
  return HP_SEQUENCE[(lap + shift) % n]!;
}

export function narratorSlot(lap: number, teamSize: number): number {
  return lap % teamSize;
}

/** Yarım takım ileriden seçilir; aynı kişi aynı sütunda iki görev almaz. */
export function observerSlot(lap: number, teamSize: number): number {
  return (lap + Math.floor(teamSize / 2)) % teamSize;
}

/** Anlatan takımın sırası → denetleyicinin takımının sırası. Sonuç hiçbir zaman kendi takımı olmaz. */
export function observerTeamIndex(teamIndex: number, lap: number, teamCount: number): number {
  return (teamIndex + 1 + (lap % (teamCount - 1))) % teamCount;
}
