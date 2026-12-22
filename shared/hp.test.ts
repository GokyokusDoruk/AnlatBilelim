import { describe, expect, it } from 'vitest';
import { lapsFor, modeForLap, narratorSlot, observerSlot, observerTeamIndex } from './hp';

describe('Harry Potter tur çizelgesi', () => {
  it('4 kişilik takımlarda tür sırası ikinci yarıda bir kayar', () => {
    const modes = Array.from({ length: lapsFor([4, 4]) }, (_, lap) => modeForLap(lap, [4, 4]));
    expect(modes).toEqual(['anlatma', 'onbes', 'cizme', 'kukla', 'onbes', 'cizme', 'kukla', 'anlatma']);
  });

  it('3 kişilik takımlarda sıra kaymaz', () => {
    const modes = Array.from({ length: 6 }, (_, lap) => modeForLap(lap, [3, 3]));
    expect(modes).toEqual(['anlatma', 'onbes', 'cizme', 'kukla', 'anlatma', 'onbes']);
  });

  it('tur sayısını kalabalık takım belirler', () => {
    expect(lapsFor([4, 3])).toBe(8);
  });

  for (const teams of [2, 3, 4])
    for (const size of [2, 3, 4, 5])
      it(`${teams} takım × ${size} kişi: herkes 2 kez anlatır, 2 kez denetler; türleri farklıdır`, () => {
        const sizes = Array<number>(teams).fill(size);
        const narrated = new Map<string, string[]>();
        const observed = new Map<string, number>();
        for (let lap = 0; lap < lapsFor(sizes); lap++) {
          const busy = new Set<string>();
          for (let t = 0; t < teams; t++) {
            const ot = observerTeamIndex(t, lap, teams);
            expect(ot).not.toBe(t);
            const n = `${t}:${narratorSlot(lap, size)}`;
            const o = `${ot}:${observerSlot(lap, size)}`;
            expect(busy.has(n) || busy.has(o) || n === o).toBe(false); // sütunda kimse iki görev almaz
            busy.add(n).add(o);
            narrated.set(n, [...(narrated.get(n) ?? []), modeForLap(lap, sizes)]);
            observed.set(o, (observed.get(o) ?? 0) + 1);
          }
        }
        expect(narrated.size).toBe(teams * size);
        expect(observed.size).toBe(teams * size);
        for (const modes of narrated.values()) expect(new Set(modes).size).toBe(2);
        for (const n of observed.values()) expect(n).toBe(2);
      });
});
