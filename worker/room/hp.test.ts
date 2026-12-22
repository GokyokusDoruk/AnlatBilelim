import { describe, expect, it } from 'vitest';
import { CardDeck, WORDS, wordKey } from '../../shared/words';
import type { TeamId } from '../../shared/types';
import * as e from './engine';
import * as hp from './hp';
import { createRoomData, findPlayer, joinPlayer, markDisconnected, removePlayer, toSnapshot, type RoomData } from './RoomData';

const ctxAt = (now = 1000): e.EngineCtx => ({ now, deck: new CardDeck(() => 0.42), rand: () => 0.42 });
const ALL: TeamId[] = ['A', 'B', 'C', 'D'];

/** sizes: bina başına oyuncu; kimlikler "A0", "A1"... İlk oyuncu kurucudur. */
function lobby(sizes: number[]): RoomData {
  const room = createRoomData('ABCDE', 0, 'hp');
  let t = 1;
  sizes.forEach((n, i) => {
    for (let k = 0; k < n; k++) {
      const id = `${ALL[i]}${k}`;
      joinPlayer(room, id, id, t++);
      expect(e.setTeam(room, id, ALL[i]!).ok).toBe(true);
    }
  });
  return room;
}
function started(sizes: number[], ctx = ctxAt()): RoomData {
  const room = lobby(sizes);
  for (const p of room.players) e.setReady(room, p.id, true, ctx);
  expect(room.phase).toBe('pre_round');
  return room;
}
const drop = (room: RoomData, id: string, ctx = ctxAt()) => {
  markDisconnected(room, id);
  e.onRosterChanged(room, ctx);
};
const back = (room: RoomData, id: string, ctx = ctxAt()) => {
  joinPlayer(room, id, id, 99);
  hp.restoreSeat(room, id);
  e.onRosterChanged(room, ctx);
};
const start = (room: RoomData, ctx = ctxAt()) => expect(e.startRound(room, room.round!.observerId, ctx)).toEqual({ ok: true });
function finish(room: RoomData, score = 0) {
  e.endRound(room, ctxAt(), false);
  const obs = room.round!.observerId;
  room.hp!.report = { ...room.hp!.report!, score }; // sınır denetimi ayrı testte
  expect(hp.confirmScore(room, obs).ok).toBe(true);
  for (const p of [...room.players]) if (room.phase === 'round_summary') e.ackSummary(room, p.id, ctxAt());
}
const play = (room: RoomData, score = 0) => {
  start(room);
  finish(room, score);
};

describe('lobi', () => {
  it('takımsız, kopuk veya tek kişilik bina varken başlamaz', () => {
    const ctx = ctxAt();
    const room = lobby([2, 2]);
    joinPlayer(room, 'X', 'X', 50);
    for (const p of room.players) e.setReady(room, p.id, true, ctx);
    expect(room.phase).toBe('lobby');
    e.setTeam(room, 'X', 'C');
    e.setReady(room, 'X', true, ctx);
    expect(room.phase).toBe('lobby'); // C'de tek kişi
    drop(room, 'X');
    expect(room.phase).toBe('lobby');
    expect(hp.kick(room, 'B0', 'X').ok).toBe(false); // kurucu değil
    expect(hp.kick(room, 'A0', 'B0').ok).toBe(false); // bağlı oyuncu çıkarılamaz
    expect(hp.kick(room, 'A0', 'X').ok).toBe(true);
    expect(room.phase).toBe('pre_round'); // son engel kalktı
  });

  it('seviye ve bina adı değişmez; Normal modda C binası yoktur', () => {
    const room = lobby([2, 2]);
    expect(e.setLevel(room, 'A0', 2).ok).toBe(false);
    expect(e.renameTeam(room, 'A0', 'A', 'Yeni').ok).toBe(false);
    const normal = createRoomData('ABCDE', 0);
    joinPlayer(normal, 'p', 'p', 1);
    expect(e.setTeam(normal, 'p', 'C').ok).toBe(false);
  });
});

describe('oyun akışı', () => {
  it('4-4: 16 tur; takımlar sırayla aynı türü oynar; puanlar toplanır', () => {
    const room = started([4, 4]);
    const turns: string[] = [];
    while (room.phase !== 'game_over') {
      turns.push(`${room.round!.team}:${room.round!.mode}`);
      play(room, room.round!.team === 'A' ? 2 : 1);
    }
    expect(turns).toHaveLength(16);
    expect(turns.slice(0, 4)).toEqual(['A:anlatma', 'B:anlatma', 'A:onbes', 'B:onbes']);
    expect(room.hp!.scores).toMatchObject({ A: 16, B: 8 });
    expect(room.winner).toBe('A');
    e.continueFromSummary(room, 'A0');
    expect(room.phase).toBe('lobby');
    expect(room.hp).toBeNull();
  });

  it('dört bina ve eşit olmayan takımlar: her bina aynı sayıda oynar', () => {
    const room = started([4, 2, 3, 2]);
    const count: Record<string, number> = {};
    while (room.phase !== 'game_over') {
      const r = room.round!;
      expect(findPlayer(room, r.observerId)!.team).not.toBe(r.team);
      count[r.team] = (count[r.team] ?? 0) + 1;
      play(room, r.team === 'C' ? 1 : 0);
    }
    expect(count).toEqual({ A: 8, B: 8, C: 8, D: 8 });
    expect(room.winner).toBe('C');
  });

  it('beraberlikte yalnızca eşit takımlar Anlatma ile uzatır, bozulana kadar', () => {
    const room = started([2, 2, 2]);
    while (room.hp!.turnIndex < room.hp!.totalTurns) play(room, room.round!.team === 'C' ? 0 : 1);
    const extra: string[] = [];
    for (const score of [2, 2, 1, 3]) {
      expect(toSnapshot(room).hp!.tieBreak).toBe(true);
      extra.push(`${room.round!.team}:${room.round!.mode}`);
      play(room, score);
    }
    expect(extra).toEqual(['A:anlatma', 'B:anlatma', 'A:anlatma', 'B:anlatma']);
    expect(room.phase).toBe('game_over');
    expect(room.winner).toBe('B');
  });

  it('çıkan kelime aynı oyunda hiçbir türde tekrar gelmez', () => {
    const deck = new CardDeck(() => 0.7);
    const used: string[] = [];
    const seen: string[] = [];
    for (let i = 0; i < 160; i++) {
      const card = deck.hpCard((['anlatma', 'onbes', 'cizme', 'kukla'] as const)[i % 4]!, used);
      seen.push(...(card.kind === 'tabu' ? [card.word] : card.words).map(wordKey));
    }
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('her yeni oda kelimeleri yeniden karıştırır', () => {
    for (const mode of ['anlatma', 'onbes', 'cizme', 'kukla'] as const) {
      const deal = () => {
        const deck = new CardDeck();
        const used: string[] = [];
        for (let i = 0; i < 20; i++) deck.hpCard(mode, used);
        return used.join('|');
      };
      expect(new Set([deal(), deal(), deal()]).size).toBe(3);
    }
  });

  it('havuz tükenince kilitlenmez ve üçlü kartta aynı kelime iki kez olmaz', () => {
    const deck = new CardDeck(() => 0.3);
    const used = WORDS.hp.kukla.map(wordKey);
    const card = deck.hpCard('kukla', used);
    if (card.kind !== 'triple') throw new Error('üçlü kart bekleniyordu');
    expect(new Set(card.words).size).toBe(3);
  });
});

describe('tur raporu', () => {
  it('her kelimenin sonunu yazar ve tur sürerken istemciye sızdırmaz', () => {
    const ctx = ctxAt();
    const room = started([2, 2]);
    start(room, ctx);
    const { observerId: obs, narratorId: nar } = room.round!;
    e.markCorrect(room, obs, undefined, ctx);
    e.markCorrect(room, obs, undefined, ctx);
    e.markForbidden(room, obs, undefined, ctx);
    e.pass(room, nar, ctx);
    e.cancelWord(room, obs, undefined, ctx);
    expect(toSnapshot(room).hp!.report).toBeNull();
    e.endRound(room, ctx, false);
    const report = toSnapshot(room).hp!.report!;
    expect(report.entries.map((x) => x.fate)).toEqual(['correct', 'correct', 'forbidden', 'pass', 'cancel', 'left']);
    expect(report).toMatchObject({ computed: 1, score: 1, confirmed: false });
  });

  it('Anlatıcı her turda 10 pas hakkıyla başlar', () => {
    const ctx = ctxAt();
    const room = started([2, 2]);
    for (let turn = 0; turn < 2; turn++) {
      start(room, ctx);
      const nar = room.round!.narratorId;
      expect(room.round!).toMatchObject({ mode: 'anlatma', passesUsed: 0 });
      for (let i = 0; i < 10; i++) expect(e.pass(room, nar, ctx).ok).toBe(true);
      expect(e.pass(room, nar, ctx).ok).toBe(false);
      finish(room);
    }
  });

  it('üçlü kartta bilinen, iptal ve pas ayrı yazılır', () => {
    const ctx = ctxAt();
    const room = started([2, 2]);
    play(room, 1);
    play(room);
    expect(room.round!.mode).toBe('onbes');
    start(room, ctx);
    const { observerId: obs, narratorId: nar } = room.round!;
    e.markCorrect(room, obs, 0, ctx);
    e.cancelWord(room, obs, 1, ctx);
    e.pass(room, nar, ctx);
    for (const i of [0, 1, 2]) e.markCorrect(room, obs, i, ctx);
    e.endRound(room, ctx, false);
    expect(room.hp!.report!.entries.map((x) => x.fate)).toEqual(['correct', 'cancel', 'pass', 'correct', 'correct', 'correct', 'left', 'left', 'left']);
    expect(room.hp!.report!.computed).toBe(4);
  });

  it('puan eksiye düşmez; denetleyicinin puanı geçerlidir ve değişince Tamamlar sıfırlanır', () => {
    const ctx = ctxAt();
    const room = started([2, 2]);
    start(room, ctx);
    const { observerId: obs, narratorId: nar } = room.round!;
    e.markForbidden(room, obs, undefined, ctx);
    e.markForbidden(room, obs, undefined, ctx);
    e.endRound(room, ctx, false);
    expect(room.hp!.report!.computed).toBe(0);
    expect(e.ackSummary(room, nar, ctx).ok).toBe(false); // önce onay
    expect(hp.setScore(room, nar, 2).ok).toBe(false);
    for (const bad of [-1, 4, 1.5, '2', NaN]) expect(hp.setScore(room, obs, bad).ok).toBe(false);
    expect(hp.setScore(room, obs, 2).ok).toBe(true);
    hp.confirmScore(room, obs);
    e.ackSummary(room, nar, ctx);
    expect(room.summaryAcks).toHaveLength(2);
    hp.setScore(room, obs, 3);
    expect(room.summaryAcks).toHaveLength(0);
    expect(room.hp!.report!.confirmed).toBe(false);
    hp.confirmScore(room, obs);
    for (const p of [...room.players]) if (room.phase === 'round_summary') e.ackSummary(room, p.id, ctx);
    expect(room.hp!.scores.A).toBe(3);
    expect(room.phase).toBe('pre_round');
  });
});

describe('bağlantı kopması', () => {
  it('denetleyici koparsa süre durur, kendiliğinden başlamaz, dönünce denetleyici sürdürür', () => {
    const room = started([2, 2]);
    start(room, ctxAt(1000));
    const obs = room.round!.observerId;
    drop(room, obs, ctxAt(11_000));
    expect(room.round!.pausedLeftMs).toBe(50_000);
    expect(room.phaseDeadline).toBeNull();
    expect(toSnapshot(room).hp!.missing).toEqual([obs]);
    expect(e.togglePause(room, obs, ctxAt(12_000)).ok).toBe(false);
    back(room, obs, ctxAt(500_000));
    expect(room.round!.pausedLeftMs).toBe(50_000);
    expect(e.togglePause(room, obs, ctxAt(500_000)).ok).toBe(true);
    expect(room.round!.endsAt).toBe(550_000);
  });

  it('elle duraklatılmışken kopma olursa otomatik devam iptal olur', () => {
    const room = started([2, 2]);
    start(room, ctxAt(1000));
    e.togglePause(room, room.round!.observerId, ctxAt(2000));
    expect(room.phaseDeadline).not.toBeNull();
    drop(room, room.round!.narratorId, ctxAt(3000));
    expect(room.phaseDeadline).toBeNull();
  });

  it('izleyici kopması turu durdurmaz ama sonraki turu bekletir', () => {
    const room = started([2, 2, 2]);
    start(room);
    const { team, observerId } = room.round!;
    const spectator = room.players.find((p) => p.team !== team && p.id !== observerId)!.id;
    drop(room, spectator);
    expect(room.round!.pausedLeftMs).toBeNull();
    e.endRound(room, ctxAt(), false);
    hp.confirmScore(room, observerId);
    for (const p of room.players) if (p.connected) e.ackSummary(room, p.id, ctxAt());
    expect(room.phase).toBe('round_summary');
    back(room, spectator);
    e.ackSummary(room, spectator, ctxAt());
    expect(room.phase).toBe('pre_round');
  });

  it('tur öncesi kopmada görev el değiştirmez, tur başlatılamaz', () => {
    const room = started([3, 3]);
    const before = { ...room.round! };
    drop(room, before.narratorId);
    expect(room.round).toEqual(before);
    expect(e.startRound(room, before.observerId, ctxAt()).ok).toBe(false);
    back(room, before.narratorId);
    start(room);
  });

  it('kurucu "onsuz devam" derse görev takımdaki sıradakine geçer; dönünce geri alır', () => {
    const room = started([3, 3]);
    start(room);
    expect(room.round!.narratorId).toBe('A0');
    drop(room, 'A0');
    expect(findPlayer(room, 'A1')!.isHost).toBe(true); // kurucu da koptu
    expect(hp.excuse(room, 'B0', 'A0', ctxAt()).ok).toBe(false);
    expect(hp.excuse(room, 'A1', 'B0', ctxAt()).ok).toBe(false); // bağlı oyuncu
    expect(hp.excuse(room, 'A1', 'A0', ctxAt()).ok).toBe(true);
    expect(room.round!.narratorId).toBe('A1');
    expect(room.roundCard).not.toBeNull();
    expect(hp.missingIds(room)).toEqual([]);
    back(room, 'A0');
    expect(room.hp!.excused).toEqual([]);
  });

  it('takımda tek kişi kalırsa o takımın turları atlanır; tek takım kalırsa oyun biter', () => {
    const room = started([2, 2, 2]);
    removePlayer(room, 'A1');
    e.onRosterChanged(room, ctxAt());
    expect(room.round!.team).toBe('B');
    for (let i = 0; i < 4; i++) {
      expect(room.round!.team).not.toBe('A');
      play(room, room.round!.team === 'B' ? 2 : 1);
    }
    for (const id of ['B0', 'B1', 'C0', 'A0']) removePlayer(room, id);
    e.onRosterChanged(room, ctxAt());
    expect(room.phase).toBe('game_over');
    expect(room.winner).toBe('B');
  });

  it('anlatan takım ve denetleyici aynı anda giderse rapor kilitlenmez', () => {
    const room = started([2, 3]);
    start(room);
    const { observerId } = room.round!;
    removePlayer(room, observerId);
    removePlayer(room, 'A1');
    e.onRosterChanged(room, ctxAt());
    expect(room.phase).toBe('round_summary');
    expect(room.round!.observerId).not.toBe(observerId);
    expect(hp.confirmScore(room, room.round!.observerId).ok).toBe(true);
  });

  it('rapor açıkken denetleyici giderse onay takım arkadaşına geçer', () => {
    const room = started([2, 2]);
    start(room);
    e.endRound(room, ctxAt(), false);
    const obs = room.round!.observerId;
    drop(room, obs);
    hp.excuse(room, 'A0', obs, ctxAt());
    expect(room.round!.observerId).not.toBe(obs);
    expect(findPlayer(room, room.round!.observerId)!.team).toBe('B');
  });

  it('sonradan gelen görev almaz, takımsızken beklenmez; çıkıp dönen yerini alır', () => {
    const room = started([2, 2]);
    joinPlayer(room, 'L', 'L', 60);
    play(room, 1); // takımsız L Tamam demeden de geçer
    expect(e.setTeam(room, 'L', 'D').ok).toBe(false); // oynamayan bina
    expect(e.setTeam(room, 'L', 'A').ok).toBe(true);
    while (room.phase !== 'game_over') {
      expect([room.round!.narratorId, room.round!.observerId]).not.toContain('L');
      if (room.hp!.turnIndex === 3) {
        removePlayer(room, 'B1');
        joinPlayer(room, 'B1', 'B1', 70);
        expect(hp.restoreSeat(room, 'B1')).toBe(true);
        expect(findPlayer(room, 'B1')!.team).toBe('B');
      }
      play(room);
    }
  });
});

describe('kelimeler', () => {
  it('aynı Harry Potter kelimesi en fazla 2 oyun modunda bulunur', () => {
    const count = new Map<string, number>();
    for (const pool of Object.values(WORDS.hp) as (readonly (string | { word: string })[])[]) {
      for (const x of pool) {
        const key = wordKey(typeof x === 'string' ? x : x.word);
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
    expect([...count].filter(([, n]) => n > 2)).toEqual([]);
    expect(count.size).toBeGreaterThanOrEqual(1290);
  });

  it('Normal moda yalnızca az sayıda seçme Harry Potter kelimesi karışır', () => {
    for (const mode of ['anlatma', 'cizme', 'kukla', 'onbes'] as const) {
      const of = (x: string | { word: string }) => wordKey(typeof x === 'string' ? x : x.word);
      const pool = new Set((WORDS.hp[mode] as readonly (string | { word: string })[]).map(of));
      for (const list of WORDS[mode] as readonly (readonly (string | { word: string })[])[]) {
        const n = list.filter((x) => pool.has(of(x))).length;
        expect(n).toBeGreaterThanOrEqual(3);
        expect(n).toBeLessThanOrEqual(20); // Normal'de önceden de bulunan ortak kelimeler (Kazan, Vampir...) dahil
      }
    }
  });
});
