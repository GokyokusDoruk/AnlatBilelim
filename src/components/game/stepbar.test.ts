import { describe, expect, it } from 'vitest';
import { barSteps, liveStep } from './StepBar';

describe('dinleyici alt çubuğu', () => {
  it('tur başında oynanan basamak piyonun bulunduğu basamak; bir önceki ve sonraki iki basamak gösterilir', () => {
    expect(liveStep(14, 0)).toBe(14);
    expect(barSteps(14)).toEqual([13, 14, 15, 16]);
  });

  it('kelime bilindikçe ileri, yasaklı kelimede geri kayar', () => {
    expect(liveStep(14, 1)).toBe(15);
    expect(liveStep(14, 3)).toBe(17);
    expect(liveStep(14, -1)).toBe(13);
    expect(liveStep(14, -2)).toBe(12);
  });

  it('başlangıç ve bitiş sınırlarında taşmaz', () => {
    expect(liveStep(0, -3)).toBe(1);
    expect(barSteps(1)).toEqual([1, 2, 3]);
    expect(liveStep(44, 5)).toBe(45);
    expect(barSteps(45)).toEqual([44, 45]);
  });
});
