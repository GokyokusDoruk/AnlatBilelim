import { describe, expect, it } from 'vitest';
import { barSteps, liveStep } from './StepBar';

describe('dinleyici alt çubuğu', () => {
  it('tur başında oynanan basamak konum+1, sonraki iki basamak gösterilir', () => {
    expect(liveStep(14, 0)).toBe(15);
    expect(barSteps(15)).toEqual([15, 16, 17]);
  });

  it('kelime bilindikçe bir adım kayar; yasaklı geri çeker ama konumun altına inmez', () => {
    expect(liveStep(14, 1)).toBe(16);
    expect(liveStep(14, 3)).toBe(18);
    expect(liveStep(14, -2)).toBe(15);
  });

  it('bitiş basamağında taşmaz', () => {
    expect(liveStep(44, 5)).toBe(45);
    expect(barSteps(44)).toEqual([44, 45]);
    expect(barSteps(45)).toEqual([45]);
  });
});
