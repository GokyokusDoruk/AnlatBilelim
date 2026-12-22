/**
 * Türkçe kelime havuzu (shared/data/words_tr.json). Kaynak dosyalar `scripts/words_src_*.txt`;
 * JSON `npm run words:build` ile üretilir. Sadece Worker bu dosyayı içe aktarır, istemci
 * paketine girmez (kartlar sunucudan gelir), böylece istemci bundle'ı küçük kalır.
 */
import data from './data/words_tr.json';
import type { Card, GameMode, TabuCard, TripleCard, WordLevel } from './types';

export interface WordPool {
  /** Her mod için 4 seviye (index 0 = Seviye 1). */
  readonly anlatma: readonly (readonly { word: string; forbidden: readonly string[] }[])[];
  readonly cizme: readonly (readonly string[])[];
  /** Kukla: Anlatıcı kuklayı kendisi oynar; kartta yalnızca kelimeler vardır. */
  readonly kukla: readonly (readonly string[])[];
  readonly onbes: readonly (readonly string[])[];
  /** Harry Potter modu: seviyesiz havuzlar. */
  readonly hp: {
    readonly anlatma: readonly { word: string; forbidden: readonly string[] }[];
    readonly cizme: readonly string[];
    readonly kukla: readonly string[];
    readonly onbes: readonly string[];
  };
}

/** Kelimenin türler arası tekrar kontrolünde kullanılan anahtarı. */
export const wordKey = (word: string): string => word.toLocaleLowerCase('tr-TR');

export const WORDS: WordPool = data;

export function poolSize(mode: GameMode, level: WordLevel): number {
  return WORDS[mode][level - 1]!.length;
}

/** Saklanabilir deste durumu: sıra `seed`'den yeniden üretilir, `cursor` kaç kartın çekildiğini söyler. */
export interface BagState {
  readonly size: number;
  readonly seed: number;
  readonly cursor: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tekrarsız çekiliş: havuz tükenene kadar aynı öğe gelmez, tükenince yeniden karılır.
 * Sıra tek bir `seed`'den üretilir; durum ({seed, cursor}) saklanıp geri yüklenebilir, böylece
 * Durable Object uyuyup uyansa bile çıkan kelimeler tekrar gelmez.
 * `rand` enjekte edilebilir (test için): yalnızca ilk `seed`'i üretir.
 */
export class ShuffleBag {
  private order: Uint16Array;
  private cursor = 0;
  private seed: number;

  constructor(
    private readonly size: number,
    rand: () => number = secureRandom,
    restore?: BagState,
  ) {
    this.order = new Uint16Array(size);
    if (restore && restore.size === size && restore.cursor <= size) {
      this.seed = restore.seed;
      this.shuffle();
      this.cursor = restore.cursor;
    } else {
      this.seed = Math.floor(rand() * 0x1_0000_0000) >>> 0;
      this.shuffle();
    }
  }

  next(): number {
    if (this.cursor >= this.size) {
      this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
      this.shuffle();
    }
    return this.order[this.cursor++]!;
  }

  state(): BagState {
    return { size: this.size, seed: this.seed, cursor: this.cursor };
  }

  private shuffle(): void {
    const rand = mulberry32(this.seed);
    for (let i = 0; i < this.size; i++) this.order[i] = i;
    for (let i = this.size - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = this.order[i]!;
      this.order[i] = this.order[j]!;
      this.order[j] = tmp;
    }
    this.cursor = 0;
  }
}

function secureRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! / 0x1_0000_0000;
}

/** Bir oda için mod ve seviye bazlı deste: kart üretir, tekrarlamaz. */
export class CardDeck {
  private readonly bags = new Map<string, ShuffleBag>();

  constructor(
    private readonly rand?: () => number,
    private restored: Record<string, BagState> = {},
  ) {}

  private bag(mode: GameMode, level: WordLevel): ShuffleBag {
    return this.bagFor(`${mode}:${level}`, poolSize(mode, level));
  }

  private bagFor(key: string, size: number): ShuffleBag {
    let b = this.bags.get(key);
    if (!b) this.bags.set(key, (b = new ShuffleBag(size, this.rand, this.restored[key])));
    return b;
  }

  /** Çekilen kartların durumu; odayla birlikte saklanır, uyanınca `new CardDeck(rand, state)` ile döner. */
  snapshot(): Record<string, BagState> {
    const out: Record<string, BagState> = { ...this.restored };
    for (const [k, b] of this.bags) out[k] = b.state();
    return out;
  }

  tabuCard(level: WordLevel = 1): TabuCard {
    const entry = WORDS.anlatma[level - 1]![this.bag('anlatma', level).next()]!;
    return { kind: 'tabu', word: entry.word, forbidden: entry.forbidden as TabuCard['forbidden'], hit: [false, false, false, false, false, false] };
  }

  /** 3 farklı kelimelik kart (Çizme / Kukla / 15 Kelime). */
  tripleCard(mode: Exclude<GameMode, 'anlatma'>, level: WordLevel = 1): TripleCard {
    const bag = this.bag(mode, level);
    const list = WORDS[mode][level - 1]!;
    return {
      kind: 'triple',
      words: [list[bag.next()]!, list[bag.next()]!, list[bag.next()]!],
      solved: [false, false, false],
      voided: [false, false, false],
    };
  }

  /**
   * Harry Potter kartı. `used` o oyunda çıkmış kelimelerdir (bütün türler): kart bunlardan seçilmez,
   * yeni kelimeler listeye eklenir. Havuz tamamen tükenirse tekrar kaçınılmazdır.
   */
  hpCard(mode: GameMode, used: string[]): Card {
    const pool = WORDS.hp[mode];
    const bag = this.bagFor(`hp:${mode}`, pool.length);
    const seen = new Set(used);
    const wordAt = (i: number): string => {
      const item = pool[i]!;
      return typeof item === 'string' ? item : item.word;
    };
    const draw = (onCard: readonly string[]): number => {
      let fallback = -1;
      for (let tries = 0; tries < pool.length * 2; tries++) {
        const i = bag.next();
        if (!seen.has(wordKey(wordAt(i)))) return i;
        if (fallback < 0 && !onCard.includes(wordAt(i))) fallback = i;
      }
      return Math.max(0, fallback);
    };
    const take = (onCard: readonly string[]): number => {
      const i = draw(onCard);
      const key = wordKey(wordAt(i));
      if (!seen.has(key)) {
        seen.add(key);
        used.push(key);
      }
      return i;
    };

    if (mode === 'anlatma') {
      const entry = WORDS.hp.anlatma[take([])]!;
      return { kind: 'tabu', word: entry.word, forbidden: entry.forbidden as TabuCard['forbidden'], hit: [false, false, false, false, false, false] };
    }
    const words: string[] = [];
    while (words.length < 3) words.push(wordAt(take(words)));
    return {
      kind: 'triple',
      words: words as unknown as TripleCard['words'],
      solved: [false, false, false],
      voided: [false, false, false],
    };
  }
}
