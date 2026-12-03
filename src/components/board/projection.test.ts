import { describe, expect, it } from 'vitest';
import { buildSpiral } from './spiral';
import { project, SCREEN_H, SCREEN_W } from './projection';

describe('eğik bakış izdüşümü', () => {
  it('yakın nokta (alt) uzak noktadan (üst) büyük ölçeklenir ve ekranda altta kalır', () => {
    const far = project(200, 30);
    const near = project(200, 370);
    expect(near.s).toBeGreaterThan(far.s);
    expect(near.y).toBeGreaterThan(far.y);
  });

  it('tahtanın tüm basamakları ekran içinde kalır (piyon payıyla)', () => {
    for (const p of buildSpiral().points) {
      const q = project(p.x, p.y);
      expect(q.x).toBeGreaterThan(10);
      expect(q.x).toBeLessThan(SCREEN_W - 10);
      expect(q.y).toBeGreaterThan(40);
      expect(q.y).toBeLessThan(SCREEN_H - 10);
    }
  });
});
