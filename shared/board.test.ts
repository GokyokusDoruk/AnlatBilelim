import { describe, expect, it } from 'vitest';
import { ALL_MODES, advance, bonusSecondsFor, canPass, passCost, passesLeft, passLimit, roundDurationSec, stepKind } from './board';
import type { TabuCard, TripleCard } from './types';

const tabu: TabuCard = { kind: 'tabu', word: 'x', forbidden: ['a', 'b', 'c', 'd', 'e', 'f'], hit: [false, false, false, false, false, false] };
const triple = (solved: [boolean, boolean, boolean], voided: [boolean, boolean, boolean] = [false, false, false]): TripleCard => ({ kind: 'triple', words: ['a', 'b', 'c'], solved, voided });

describe('tahta kuralları', () => {
  it('sabit modlu basamaklar ve geri kalan karışık', () => {
    const fixed: Record<string, number[]> = { cizme: [7, 10, 13, 15, 16, 21, 25, 32], anlatma: [1, 2, 4, 6, 11, 12, 17, 22, 28, 30, 34, 35, 40], onbes: [5, 9, 18, 19, 24, 36, 37], kukla: [3, 8, 14, 20, 27, 33, 38, 42] };
    const all = new Set<number>();
    for (const [mode, steps] of Object.entries(fixed)) for (const st of steps) { expect(stepKind(st)).toBe(mode); all.add(st); }
    for (let i = 1; i <= 45; i++) if (!all.has(i)) expect(stepKind(i)).toBe('karisik');
  });

  it('kukla tahtaya 8 basamak serpiştirilmiş ve çarkta', () => {
    const n = Array.from({ length: 45 }, (_, i) => stepKind(i + 1)).filter((k) => k === 'kukla').length;
    expect(n).toBe(8);
    expect(ALL_MODES).toEqual(['anlatma', 'cizme', 'kukla', 'onbes']);
  });

  it('negatif skor geri götürmez, 45 üstü 45e kırpılır', () => {
    expect(advance(10, -3)).toBe(10);
    expect(advance(40, 9)).toBe(45);
  });

  it('pass maliyeti: anlatmada 1, üçlü kartta bilinmemiş kelime sayısı', () => {
    expect(passCost(tabu)).toBe(1);
    expect(passCost(triple([false, false, false]))).toBe(3);
    expect(passCost(triple([true, false, false]))).toBe(2);
    expect(passCost(triple([true, false, false], [false, true, false]))).toBe(1); // iptal edilen sayılmaz
  });

  it('tur başına pass hakkı: Normal 3, Harry Potter 10', () => {
    for (const mode of ALL_MODES) {
      expect(passLimit(mode, 'normal')).toBe(3);
      expect(passLimit(mode, 'hp')).toBe(10);
    }
  });

  it('kalan hak maliyetten azsa pass kapalı', () => {
    expect(passesLeft(3, 1)).toBe(2);
    expect(canPass(3, 1, triple([false, false, false]))).toBe(false);
    expect(canPass(3, 1, triple([true, false, false]))).toBe(true);
    expect(canPass(3, 2, tabu)).toBe(true);
    expect(canPass(3, 3, tabu)).toBe(false);
    expect(canPass(3, 0, null)).toBe(false);
  });
});

describe('Yujin ek süresi', () => {
  it('büyük/küçük harf ve Türkçe i fark etmez', () => {
    for (const n of ['Yujin', 'yujin', 'YUJIN', 'YUJİN', ' yujın ']) expect(bonusSecondsFor(n)).toBe(15);
    for (const n of ['Yujin2', 'Yu jin', 'Ali', '']) expect(bonusSecondsFor(n)).toBe(0);
  });
  it('tüm modların süresine +15 sn eklenir', () => {
    for (const m of ALL_MODES) expect(roundDurationSec(m, 'YUJIN')).toBe(roundDurationSec(m, 'Ali') + 15);
  });
});
