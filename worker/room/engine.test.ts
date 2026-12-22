import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, SUMMARY_MIN_MS, ROULETTE_MS } from '../../shared/constants';
import { CardDeck, WORDS } from '../../shared/words';
import { perTeam, type TabuCard, type TripleCard } from '../../shared/types';
import * as e from './engine';
import { captainOf, createRoomData, joinPlayer, removePlayer, type RoomData } from './RoomData';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Deterministik rastgelelik (mulberry32). */
function rng(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCtx(now = 1_000_000, seed = 1): e.EngineCtx {
  const rand = rng(seed);
  return { now, deck: new CardDeck(rand), rand };
}

/** A: p1,p2 (p1 kurucu) / B: p3,p4. */
function lobby(): RoomData {
  const room = createRoomData('ABCDE', 0);
  for (let i = 1; i <= 4; i++) joinPlayer(room, uid(i), `P${i}`, i);
  for (let i = 1; i <= 4; i++) e.setTeam(room, uid(i), i <= 2 ? 'A' : 'B');
  return room;
}

/** Tur özetinde bağlı herkes Tamam der (en az bekleme geçtikten sonra). */
function finishSummary(room: RoomData, ctx: e.EngineCtx): void {
  const later = { ...ctx, now: (room.summaryAt ?? ctx.now) + SUMMARY_MIN_MS + 1 };
  for (const p of room.players.filter((x) => x.connected)) e.ackSummary(room, p.id, later);
}

function started(ctx = makeCtx()): RoomData {
  const room = lobby();
  for (let i = 1; i <= 4; i++) e.setReady(room, uid(i), true, ctx);
  // 1. basamak karışıktır (çark); bu yardımcı testlerde düz Anlatma turları bekler: iki takım da 12. basamakta.
  room.board.positions.A = 12;
  room.board.positions.B = 12;
  room.round = null;
  room.turnTeam = 'A';
  room.narratorCursor = perTeam(0);
  room.observerCursor = perTeam(0);
  e.beginTurn(room, ctx);
  return room;
}

/** Tur öncesi aşamasında verilen basamağa kadar tahtayı ilerlet ve turu başlat. */
function playRoundAt(room: RoomData, ctx: e.EngineCtx) {
  const r = room.round!;
  if (room.phase === 'roulette') e.onDeadline(room, { ...ctx, now: room.phaseDeadline! });
  const res = e.startRound(room, room.round!.observerId, ctx);
  expect(res.ok).toBe(true);
  return r;
}

describe('lobi', () => {
  it('herkes hazır olmadan başlamaz', () => {
    const ctx = makeCtx();
    const room = lobby();
    e.setReady(room, uid(1), true, ctx);
    e.setReady(room, uid(2), true, ctx);
    e.setReady(room, uid(3), true, ctx);
    expect(room.phase).toBe('lobby');
    e.setReady(room, uid(4), true, ctx);
    expect(room.phase).toBe('pre_round');
  });

  it('takımda 2 oyuncudan azsa başlamaz', () => {
    const ctx = makeCtx();
    const room = lobby();
    e.setTeam(room, uid(2), 'B'); // A: p1, B: p2,p3,p4
    for (let i = 1; i <= 4; i++) e.setReady(room, uid(i), true, ctx);
    expect(room.phase).toBe('lobby');
  });

  it('takım seçmeden hazır olunamaz, takım değişince hazır sıfırlanır', () => {
    const ctx = makeCtx();
    const room = createRoomData('ABCDE', 0);
    joinPlayer(room, uid(1), 'P1', 1);
    expect(e.setReady(room, uid(1), true, ctx).ok).toBe(false);
    e.setTeam(room, uid(1), 'A');
    e.setReady(room, uid(1), true, ctx);
    expect(room.players[0]!.ready).toBe(true);
    e.setTeam(room, uid(1), 'B');
    expect(room.players[0]!.ready).toBe(false);
  });

  it('oyun sırasında takım değiştirilemez', () => {
    const room = started();
    expect(e.setTeam(room, uid(1), 'B').ok).toBe(false);
  });
});

describe('rol rotasyonu', () => {
  it('anlatıcı takım içinde döner, gözlemci rakip takımdan gelir', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const narrators: string[] = [];
    const observers: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
      const r = room.round!;
      expect(room.players.find((p) => p.id === r.narratorId)!.team).toBe(r.team);
      expect(room.players.find((p) => p.id === r.observerId)!.team).not.toBe(r.team);
      narrators.push(r.narratorId);
      observers.push(r.observerId);
      playRoundAt(room, ctx);
      e.endRound(room, ctx, false);
      finishSummary(room, ctx);
    }
    // A takımı sırayla p1, p2; B takımı p3, p4 anlatıcı olur.
    expect(narrators).toEqual([uid(1), uid(3), uid(2), uid(4)]);
    expect(observers).toEqual([uid(3), uid(1), uid(4), uid(2)]);
  });

  it('bağlantısı kopan oyuncu atlanır', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    room.players.find((p) => p.id === uid(2))!.connected = false;
    e.onRosterChanged(room, ctx);
    for (let turn = 0; turn < 4; turn++) {
      expect(room.round!.narratorId).not.toBe(uid(2));
      expect(room.round!.observerId).not.toBe(uid(2));
      playRoundAt(room, ctx);
      e.endRound(room, ctx, false);
      finishSummary(room, ctx);
    }
  });

  it('bir takımın tamamı kopunca oyun bekler, dönünce kaldığı yerden sürer', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    room.board.positions.A = 12;
    for (const id of [uid(3), uid(4)]) room.players.find((p) => p.id === id)!.connected = false;
    e.onRosterChanged(room, ctx);
    expect(room.phase).toBe('waiting');
    expect(room.board.positions.A).toBe(12); // skor korunur
    room.players.find((p) => p.id === uid(3))!.connected = true;
    e.onRosterChanged(room, ctx);
    expect(room.phase).toBe('pre_round');
    expect(room.round).not.toBeNull();
  });

  it('bekleme sırasında kurucu lobiye dönebilir', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    for (const id of [uid(3), uid(4)]) room.players.find((p) => p.id === id)!.connected = false;
    e.onRosterChanged(room, ctx);
    expect(e.continueFromSummary(room, uid(1)).ok).toBe(true);
    expect(room.phase).toBe('lobby');
  });

  it('tur sürerken oyuncu kopsa da süre işler ve tur normal biter', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    playRoundAt(room, ctx);
    room.players.find((p) => p.id === room.round!.narratorId)!.connected = false;
    e.onRosterChanged(room, ctx);
    expect(room.phase).toBe('round');
    e.onDeadline(room, { ...ctx, now: room.phaseDeadline! });
    expect(room.phase).toBe('round_summary');
  });
});

describe('anlatma modu', () => {
  it('doğru +1, yasaklı -1, pass hakkı 3', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    expect(room.round!.mode).toBe('anlatma');
    expect(room.round!.endsAt).toBe(ctx.now + 60_000);
    expect(room.roundCard?.kind).toBe('tabu');

    expect(e.markCorrect(room, r.observerId, undefined, ctx).ok).toBe(true);
    expect(e.markCorrect(room, r.observerId, undefined, ctx).ok).toBe(true);
    expect(e.markForbidden(room, r.observerId, undefined, ctx).ok).toBe(true);
    expect(room.round!.correct).toBe(2);
    expect(room.round!.forbiddenHits).toBe(1);

    for (let i = 0; i < 3; i++) expect(e.pass(room, r.narratorId, ctx).ok).toBe(true);
    expect(e.pass(room, r.narratorId, ctx).ok).toBe(false); // 4. pass reddedilir
    expect(room.round!.passesUsed).toBe(3);
  });

  it('yetkisiz roller işlem yapamaz', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    expect(e.markCorrect(room, r.narratorId, undefined, ctx).ok).toBe(false);
    expect(e.markForbidden(room, r.narratorId, undefined, ctx).ok).toBe(false);
    expect(e.pass(room, r.observerId, ctx).ok).toBe(false);
    expect(e.startRound(room, r.narratorId, ctx).ok).toBe(false);
  });

  it('süre dolunca skor adıma çevrilir, negatif skor geri götürmez', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    for (let i = 0; i < 5; i++) e.markCorrect(room, r.observerId, undefined, ctx);
    e.markForbidden(room, r.observerId, undefined, ctx);
    e.onDeadline(room, { ...ctx, now: room.round!.endsAt! });
    expect(room.phase).toBe('round_summary');
    expect(room.lastSummary).toMatchObject({ correct: 5, forbiddenHits: 1, stepsAdvanced: 4, newPosition: 16 });
    expect(room.board.positions.A).toBe(16);

    // B takımı net negatif oynar
    finishSummary(room, ctx);
    const r2 = playRoundAt(room, ctx);
    e.markForbidden(room, r2.observerId, undefined, ctx);
    e.onDeadline(room, { ...ctx, now: room.round!.endsAt! });
    expect(room.lastSummary!.stepsAdvanced).toBe(0);
    expect(room.board.positions.B).toBe(12);
  });

  it('süre bittikten sonra gelen eylem reddedilir ve turu kapatır', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    const late = { ...ctx, now: room.round!.endsAt! + 1 };
    expect(e.markCorrect(room, r.observerId, undefined, late).ok).toBe(false);
    expect(room.phase).toBe('round_summary');
  });
});

/** Tahtayı belirli konuma getirip o basamağın modunda tur başlatır. */
function roomAtPosition(pos: number, ctx: e.EngineCtx): RoomData {
  const room = started(ctx);
  room.board.positions.A = pos + 1;
  room.round = null;
  room.turnTeam = 'A';
  e.beginTurn(room, ctx);
  return room;
}

describe('üçlü kart modları (çizme, 15 kelime)', () => {
  const cases = [
    { pos: 6, mode: 'cizme', sec: 90 },
    { pos: 4, mode: 'onbes', sec: 120 },
    { pos: 2, mode: 'kukla', sec: 120 },
    { pos: 13, mode: 'kukla', sec: 120 },
    { pos: 17, mode: 'onbes', sec: 120 },
  ] as const;

  for (const c of cases) {
    it(`${c.mode}: tahta ${c.pos + 1}. basamak, ${c.sec} sn`, () => {
      const ctx = makeCtx();
      const room = roomAtPosition(c.pos, ctx);
      expect(room.phase).toBe('pre_round');
      expect(room.round!.mode).toBe(c.mode);
      e.startRound(room, room.round!.observerId, ctx);
      expect(room.round!.endsAt).toBe(ctx.now + c.sec * 1000);
      expect(room.roundCard?.kind).toBe('triple');
    });
  }

  it('3 kelime de bilinince otomatik yeni kart gelir', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(7, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    const first = room.roundCard as TripleCard;
    e.markCorrect(room, r.observerId, 0, ctx);
    e.markCorrect(room, r.observerId, 1, ctx);
    expect(room.round!.correct).toBe(2);
    expect((room.roundCard as TripleCard).words).toEqual(first.words);
    e.markCorrect(room, r.observerId, 2, ctx);
    expect(room.round!.correct).toBe(3);
    const next = room.roundCard as TripleCard;
    expect(next.solved).toEqual([false, false, false]);
    expect(next.words).not.toEqual(first.words);
  });

  it('pass: bilinmemiş kelime sayısı kadar hak düşer, bilinen skorda kalır', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(7, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    e.markCorrect(room, r.observerId, 1, ctx); // 1 bilindi, 2 kaldı
    expect(e.pass(room, r.narratorId, ctx).ok).toBe(true);
    expect(room.round!.passesUsed).toBe(2);
    expect(room.round!.correct).toBe(1);
    expect((room.roundCard as TripleCard).solved).toEqual([false, false, false]);
  });

  it('kalan hak bilinmemiş kelimeden azsa pass reddedilir', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(7, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    e.markCorrect(room, r.observerId, 1, ctx);
    e.pass(room, r.narratorId, ctx); // 2 hak gitti, 1 kaldı
    // Yeni kartta 3 bilinmemiş var, 1 hak yetmez
    expect(e.pass(room, r.narratorId, ctx).ok).toBe(false);
    // 2 kelime bilinirse 1 bilinmemiş kalır, 1 hak yeter
    e.markCorrect(room, r.observerId, 0, ctx);
    e.markCorrect(room, r.observerId, 2, ctx);
    expect(e.pass(room, r.narratorId, ctx).ok).toBe(true);
    expect(room.round!.passesUsed).toBe(3);
  });

  it('15 kelime: sayaç 0 olunca tur bitmez, kelime bilinebilir; Turu Bitir ile biter', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(17, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    expect(room.round!.cluesLeft).toBe(15);
    e.markCorrect(room, r.observerId, 0, ctx);
    for (let i = 0; i < 15; i++) expect(e.useClue(room, r.observerId, ctx).ok).toBe(true);
    expect(room.phase).toBe('round');
    expect(room.round!.cluesLeft).toBe(0);
    expect(e.useClue(room, r.observerId, ctx).ok).toBe(false); // eksiye düşmez
    expect(e.markCorrect(room, r.observerId, 1, ctx).ok).toBe(true); // 0'da da kelime bilinir
    expect(room.round!.correct).toBe(2);
    expect(e.finishRound(room, r.narratorId, ctx).ok).toBe(false); // yalnızca Gözlemci
    expect(e.finishRound(room, r.observerId, ctx).ok).toBe(true);
    expect(room.phase).toBe('round_summary');
    expect(room.lastSummary).toMatchObject({ endedByClueLimit: true, correct: 2, stepsAdvanced: 2 });
  });

  it('15 kelime: kalan kelime 0 değilken Turu Bitir reddedilir', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(17, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    expect(e.finishRound(room, r.observerId, ctx).ok).toBe(false);
  });

  it('15 kelime: iade +1 verir, başlangıç sayısını aşmaz', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(17, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    expect(e.refundClue(room, r.observerId, ctx).ok).toBe(false); // 15/15
    e.useClue(room, r.observerId, ctx);
    e.useClue(room, r.observerId, ctx);
    expect(room.round!.cluesLeft).toBe(13);
    expect(e.refundClue(room, r.narratorId, ctx).ok).toBe(false);
    expect(e.refundClue(room, r.observerId, ctx).ok).toBe(true);
    expect(room.round!.cluesLeft).toBe(14);
  });

  it('ipucu sayacı diğer modlarda çalışmaz', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    expect(e.useClue(room, r.observerId, ctx).ok).toBe(false);
  });
});

describe('karışık mod, kazanma ve tur geçişi', () => {
  it('Listede olmayan basamaklar (ör. 23.) çark ile mod seçer', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(22, ctx);
    expect(room.phase).toBe('roulette');
    expect(room.roulette).toMatchObject({ startedAt: ctx.now, result: room.round!.mode });
    expect(room.phaseDeadline).toBe(ctx.now + ROULETTE_MS);
    expect(e.startRound(room, room.round!.observerId, ctx).ok).toBe(false); // çark bitmeden başlamaz
    e.onDeadline(room, { ...ctx, now: room.phaseDeadline! });
    expect(room.phase).toBe('pre_round');
  });

  it('çark rastgele tüm modları üretir', () => {
    const modes = new Set<string>();
    for (let seed = 1; seed < 60; seed++) modes.add(roomAtPosition(22, makeCtx(1000, seed)).round!.mode);
    expect([...modes].sort()).toEqual(['anlatma', 'cizme', 'kukla', 'onbes']);
  });

  it('45. basamağa ulaşan takım kazanır, tur sınırı aşılsa da', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(BOARD_SIZE - 2, ctx);
    if (room.phase === 'roulette') e.onDeadline(room, { ...ctx, now: room.phaseDeadline! });
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    if (room.round!.mode === 'anlatma') for (let i = 0; i < 6; i++) e.markCorrect(room, r.observerId, undefined, ctx);
    else for (let i = 0; i < 3; i++) e.markCorrect(room, r.observerId, i, ctx);
    e.onDeadline(room, { ...ctx, now: room.round!.endsAt! });
    expect(room.phase).toBe('game_over');
    expect(room.winner).toBe('A');
    expect(room.board.positions.A).toBe(BOARD_SIZE);
  });

  it('özet zaman aşımıyla ya da kurucuyla geçilmez; herkes Tamam deyince sıra diğer takıma geçer', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    playRoundAt(room, ctx);
    e.endRound(room, ctx, false);
    expect(room.phaseDeadline).toBeNull();
    expect(e.continueFromSummary(room, uid(1)).ok).toBe(false); // kurucu bile atlatamaz
    expect(e.onDeadline(room, { ...ctx, now: ctx.now + 10 * 60_000 })).toBe(false);
    expect(room.phase).toBe('round_summary');
    finishSummary(room, ctx);
    expect(room.phase).toBe('pre_round');
    expect(room.turnTeam).toBe('B');
  });

  it('oyun bitince kurucu lobiye döndürür', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(BOARD_SIZE - 1, ctx);
    if (room.phase === 'roulette') e.onDeadline(room, { ...ctx, now: room.phaseDeadline! });
    e.startRound(room, room.round!.observerId, ctx);
    if (room.round!.mode === 'anlatma') e.markCorrect(room, room.round!.observerId, undefined, ctx);
    else e.markCorrect(room, room.round!.observerId, 0, ctx);
    e.onDeadline(room, { ...ctx, now: room.round!.endsAt! });
    expect(room.phase).toBe('game_over');
    e.continueFromSummary(room, uid(1));
    expect(room.phase).toBe('lobby');
    expect(room.board.positions).toEqual(perTeam(0));
    expect(room.players.every((p) => !p.ready)).toBe(true);
  });
});

describe('işaretleme ve geri alma', () => {
  it('anlatma: yasaklı kelime işaretlenir, kart başına tek -1, tekrar basınca geri alınır', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    expect(e.markForbidden(room, r.observerId, 1, ctx).ok).toBe(true);
    expect((room.roundCard as TabuCard).hit).toEqual([false, true, false, false, false, false]);
    expect(room.round!.forbiddenHits).toBe(1);
    e.markForbidden(room, r.observerId, 3, ctx);
    expect(room.round!.forbiddenHits).toBe(1); // aynı kartta ikinci kelime ek ceza değil
    e.markForbidden(room, r.observerId, 1, ctx);
    e.markForbidden(room, r.observerId, 3, ctx);
    expect((room.roundCard as TabuCard).hit.some(Boolean)).toBe(false);
    expect(room.round!.forbiddenHits).toBe(0); // hepsi geri alınınca -1 iade
    expect(e.markForbidden(room, r.narratorId, 0, ctx).ok).toBe(false);
    expect(e.markForbidden(room, r.observerId, 9, ctx).ok).toBe(false);
  });

  it('anlatma: işaretli kartta indexsiz forbidden ek ceza yazmadan sonraki karta geçer', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    const r = playRoundAt(room, ctx);
    e.markForbidden(room, r.observerId, 0, ctx);
    e.markForbidden(room, r.observerId, undefined, ctx);
    expect(room.round!.forbiddenHits).toBe(1);
    expect((room.roundCard as TabuCard).hit.some(Boolean)).toBe(false);
  });

  it('çizme / 15 kelime: tikli kelimeye tekrar basmak geri alır', () => {
    for (const pos of [7, 17]) {
      const ctx = makeCtx();
      const room = roomAtPosition(pos, ctx);
      e.startRound(room, room.round!.observerId, ctx);
      const obs = room.round!.observerId;
      e.markCorrect(room, obs, 1, ctx);
      expect(room.round!.correct).toBe(1);
      e.markCorrect(room, obs, 1, ctx);
      expect(room.round!.correct).toBe(0);
      expect((room.roundCard as TripleCard).solved).toEqual([false, false, false]);
      e.markCorrect(room, obs, 1, ctx); // yeniden işaretlenebilir
      expect(room.round!.correct).toBe(1);
    }
  });
});

describe('kelime seviyesi', () => {
  it('yalnızca kurucu, yalnızca lobide, 1-4 arası seviye seçer', () => {
    const ctx = makeCtx();
    const room = lobby();
    expect(room.level).toBe(1);
    expect(e.setLevel(room, uid(2), 3).ok).toBe(false); // kurucu değil
    expect(e.setLevel(room, uid(1), 3).ok).toBe(true);
    expect(room.level).toBe(3);
    expect(e.setLevel(room, uid(1), 5).ok).toBe(false);
    expect(e.setLevel(room, uid(1), 0).ok).toBe(false);
    for (let i = 1; i <= 4; i++) e.setReady(room, uid(i), true, ctx);
    expect(e.setLevel(room, uid(1), 2).ok).toBe(false); // oyun başladı
    expect(room.level).toBe(3);
  });

  it('kartlar seçilen seviyenin havuzundan gelir', () => {
    for (const level of [1, 2, 3, 4] as const) {
      const deck = new CardDeck();
      const tabu = deck.tabuCard(level);
      expect(WORDS.anlatma[level - 1]!.some((c) => c.word === tabu.word)).toBe(true);
      const triple = deck.tripleCard('cizme', level);
      for (const w of triple.words) expect(WORDS.cizme[level - 1]).toContain(w);
      const kukla = deck.tripleCard('kukla', level);
      for (const w of kukla.words) expect(WORDS.kukla[level - 1]).toContain(w);
    }
  });

  it('her mod ve seviyede en az 100 kelime var, mod toplamı yeterli ve seviyeler arası tekrar yok', () => {
    for (const mode of ['anlatma', 'cizme', 'kukla', 'onbes'] as const) {
      const all: string[] = [];
      for (const list of WORDS[mode]) {
        expect(list.length).toBeGreaterThanOrEqual(100);
        for (const item of list) all.push(typeof item === 'string' ? item : item.word);
      }
      // Kukla havuzu bilerek küçültüldü (yalnızca canlandırılabilir, anlamlı girdiler).
      expect(all.length).toBeGreaterThanOrEqual(mode === 'kukla' ? 600 : 1100);
      expect(new Set(all.map((w) => w.toLocaleLowerCase('tr-TR'))).size).toBe(all.length);
    }
  });

  it('anlatma kartlarında tam 6 yasaklı kelime var', () => {
    for (const list of WORDS.anlatma) {
      for (const c of list) expect(c.forbidden.length).toBe(6);
    }
    const card = new CardDeck().tabuCard(2);
    expect(card.forbidden).toHaveLength(6);
    expect(card.hit).toHaveLength(6);
  });
});

describe('kukla modu', () => {
  const kuklaRound = () => {
    const ctx = makeCtx();
    const room = roomAtPosition(2, ctx); // 3. basamak = Kukla
    e.startRound(room, room.round!.observerId, ctx);
    return { ctx, room };
  };

  it('3 kelimelik kart, 120 sn, 3 pass hakkı', () => {
    const { ctx, room } = kuklaRound();
    expect(room.round!.mode).toBe('kukla');
    const card = room.roundCard as TripleCard;
    expect(card.words).toHaveLength(3);
    expect(room.round!.endsAt).toBe(ctx.now + 120_000);
  });

  it('Gözlemci tik atar, Anlatıcı pass der: tiklenmemiş her kelime pass sayılır', () => {
    const { ctx, room } = kuklaRound();
    e.markCorrect(room, room.round!.observerId, 0, ctx);
    expect(room.round!.correct).toBe(1);
    expect(e.pass(room, room.round!.narratorId, ctx).ok).toBe(true);
    expect(room.round!.passesUsed).toBe(2);
    expect((room.roundCard as TripleCard).solved).toEqual([false, false, false]);
    expect(e.pass(room, room.round!.narratorId, ctx).ok).toBe(false); // 1 hak, 3 kelime
  });
});

describe('iptal (sorunlu kelime)', () => {
  it('Anlatma: iptal kartı geçer, puan ve pass yazmaz; yalnızca Gözlemci yapabilir', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    playRoundAt(room, ctx);
    const before = (room.roundCard as TabuCard).word;
    expect(e.cancelWord(room, room.round!.narratorId, undefined, ctx).ok).toBe(false);
    expect(e.cancelWord(room, room.round!.observerId, undefined, ctx).ok).toBe(true);
    expect((room.roundCard as TabuCard).word).not.toBe(before);
    expect(room.round).toMatchObject({ correct: 0, forbiddenHits: 0, passesUsed: 0 });
  });

  it('Anlatma: yasaklı kelime -1 yazar ve kartı geçer', () => {
    const ctx = makeCtx();
    const room = started(ctx);
    playRoundAt(room, ctx);
    const before = (room.roundCard as TabuCard).word;
    e.markForbidden(room, room.round!.observerId, undefined, ctx);
    expect(room.round!.forbiddenHits).toBe(1);
    expect((room.roundCard as TabuCard).word).not.toBe(before);
  });

  it('üçlü kart: iptal edilen kelime pass hakkı yemez, tik atılamaz, geri alınabilir', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(4, ctx); // 15 Kelime
    e.startRound(room, room.round!.observerId, ctx);
    const obs = room.round!.observerId;
    expect(e.cancelWord(room, obs, 1, ctx).ok).toBe(true);
    expect((room.roundCard as TripleCard).voided).toEqual([false, true, false]);
    expect(e.markCorrect(room, obs, 1, ctx).ok).toBe(false);
    expect(e.pass(room, room.round!.narratorId, ctx).ok).toBe(true);
    expect(room.round!.passesUsed).toBe(2); // 3 değil, iptal edilen sayılmadı
  });

  it('üçlü kart: kalan kelimeler bilinip biri iptal edilince yeni kart gelir; tikli kelime iptalinde puan geri alınır', () => {
    const ctx = makeCtx();
    const room = roomAtPosition(4, ctx);
    e.startRound(room, room.round!.observerId, ctx);
    const obs = room.round!.observerId;
    const first = room.roundCard as TripleCard;
    e.markCorrect(room, obs, 0, ctx);
    e.markCorrect(room, obs, 1, ctx);
    expect(room.round!.correct).toBe(2);
    e.cancelWord(room, obs, 1, ctx); // tikli kelime iptal: puan -1
    expect(room.round!.correct).toBe(1);
    e.cancelWord(room, obs, 2, ctx); // 0 bilindi, 1 ve 2 iptal: hepsi çözüldü/iptal -> yeni kart
    expect((room.roundCard as TripleCard).words).not.toEqual(first.words);
    expect((room.roundCard as TripleCard).voided).toEqual([false, false, false]);
  });
});

describe('tur özeti: herkes Tamam deyince geç', () => {
  function summaryRoom() {
    const ctx = makeCtx();
    const room = started(ctx);
    playRoundAt(room, ctx);
    e.endRound(room, ctx, false);
    expect(room.phase).toBe('round_summary');
    return { room, ctx };
  }

  it('erken basış reddedilir, herkes basınca sıradaki tura geçilir', () => {
    const { room, ctx } = summaryRoom();
    expect(e.ackSummary(room, uid(1), { ...ctx, now: ctx.now + 500 }).ok).toBe(false);
    const later = { ...ctx, now: ctx.now + SUMMARY_MIN_MS + 500 };
    for (const i of [1, 2, 3]) {
      expect(e.ackSummary(room, uid(i), later).ok).toBe(true);
      expect(room.phase).toBe('round_summary');
    }
    e.ackSummary(room, uid(4), later);
    expect(room.phase).not.toBe('round_summary');
    expect(room.summaryAcks).toEqual([]);
  });

  it('bağlantısı kopan oyuncu beklemeyi tıkamaz', () => {
    const { room, ctx } = summaryRoom();
    const later = { ...ctx, now: ctx.now + SUMMARY_MIN_MS + 500 };
    for (const i of [1, 2, 3]) e.ackSummary(room, uid(i), later);
    room.players.find((p) => p.id === uid(4))!.connected = false;
    e.onRosterChanged(room, later);
    expect(room.phase).not.toBe('round_summary');
  });
});

describe('takım kaptanı ve takım adı', () => {
  it('takımı ilk seçen kaptan olur ve adı değiştirebilir', () => {
    const room = lobby();
    expect(e.renameTeam(room, uid(1), 'A', 'Aslanlar').ok).toBe(true);
    expect(room.teamNames.A).toBe('Aslanlar');
  });

  it('kaptan olmayan, başka takımın kaptanı ve lobi dışı değişiklik reddedilir', () => {
    const room = lobby();
    expect(e.renameTeam(room, uid(2), 'A', 'Kaplanlar').ok).toBe(false);
    expect(e.renameTeam(room, uid(1), 'B', 'Kaplanlar').ok).toBe(false);
    expect(room.teamNames.A).toBe('Takım A');
    room.phase = 'round';
    expect(e.renameTeam(room, uid(1), 'A', 'Kaplanlar').ok).toBe(false);
  });

  it('boş, aynı adlı ve çok uzun adlar uygun şekilde ele alınır', () => {
    const room = lobby();
    expect(e.renameTeam(room, uid(1), 'A', '   ').ok).toBe(false);
    expect(e.renameTeam(room, uid(1), 'A', 'takım b').ok).toBe(false);
    e.renameTeam(room, uid(1), 'A', 'x'.repeat(50));
    expect(room.teamNames.A.length).toBeLessThanOrEqual(16);
  });

  it('kaptan takımdan ayrılırsa takımın ilk oyuncusu kaptan olur', () => {
    const room = lobby();
    room.players.find((p) => p.id === uid(1))!.team = null;
    expect(captainOf(room, 'A')).toBe(uid(2));
    expect(e.renameTeam(room, uid(2), 'A', 'Yeni').ok).toBe(true);
  });
});

describe('kaptanlık hakkı kaybı', () => {
  it('kaptan takımdan çıkıp geri dönse de hakkı geri gelmez', () => {
    const room = lobby();
    e.setTeam(room, uid(1), 'B'); // kaptan A'dan çıktı
    expect(captainOf(room, 'A')).toBe(uid(2));
    e.setTeam(room, uid(1), 'A'); // geri döndü
    expect(captainOf(room, 'A')).toBe(uid(2));
    expect(e.renameTeam(room, uid(1), 'A', 'Eski').ok).toBe(false);
  });

  it('odadan ayrılan kaptan geri girince hak almaz', () => {
    const room = lobby();
    removePlayer(room, uid(1));
    joinPlayer(room, uid(1), 'P1', 9);
    e.setTeam(room, uid(1), 'A');
    expect(captainOf(room, 'A')).toBe(uid(2));
  });

  it('boş takıma ilk giren kaptan olur', () => {
    const room = createRoomData('ABCDE', 0);
    joinPlayer(room, uid(1), 'P1', 1);
    e.setTeam(room, uid(1), 'B');
    expect(captainOf(room, 'B')).toBe(uid(1));
  });

  it('Anlatıcı Yujin ise tur süresi +15 sn uzar', () => {
    const ctx = makeCtx();
    const room = lobby();
    for (const p of room.players) p.name = 'YUJİN';
    room.board.positions.A = 12;
    room.board.positions.B = 12;
    room.turnTeam = 'A';
    for (let i = 1; i <= 4; i++) e.setReady(room, uid(i), true, ctx);
    e.beginTurn(room, ctx);
    expect(room.round!.durationSec).toBe(75);
    e.startRound(room, room.round!.observerId, ctx);
    expect(room.round!.endsAt).toBe(ctx.now + 75_000);
  });

  it('Yujin dışındaki Anlatıcıda süre değişmez', () => {
    const room = started();
    expect(room.round!.durationSec).toBe(60);
  });

  it('deste durumu saklanıp geri yüklenince çıkan kelimeler tekrar gelmez', () => {
    const first = new CardDeck(rng(7));
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(first.tabuCard(2).word);
    expect(seen.size).toBe(40);
    // Durable Object uyudu: yeni örnek, saklanan durumdan devam eder.
    const resumed = new CardDeck(rng(99), JSON.parse(JSON.stringify(first.snapshot())));
    for (let i = 0; i < 200; i++) {
      const w = resumed.tabuCard(2).word;
      expect(seen.has(w)).toBe(false);
      seen.add(w);
    }
  });

  it('havuz boyutu değişirse eski deste durumu yok sayılır', () => {
    const d = new CardDeck(rng(3), { 'anlatma:1': { size: 5, seed: 1, cursor: 3 } });
    expect(() => d.tabuCard(1)).not.toThrow();
  });

  it('Gözlemci saate tıklayınca süre durur, tekrar tıklayınca kaldığı yerden devam eder (her modda)', () => {
    for (const pos of [11, 17, 2]) {
      const ctx = makeCtx(1_000_000);
      const room = roomAtPosition(pos, ctx);
      const r = room.round!;
      e.startRound(room, r.observerId, ctx);
      const total = r.durationSec * 1000;
      // 10 sn sonra dur
      const t1 = { ...ctx, now: ctx.now + 10_000 };
      expect(e.togglePause(room, r.narratorId, t1).ok).toBe(false); // yalnızca Gözlemci
      expect(e.togglePause(room, r.observerId, t1).ok).toBe(true);
      expect(room.round!.pausedLeftMs).toBe(total - 10_000);
      // durdurulmuşken puan yazılamaz, süre dolmaz
      expect(e.markCorrect(room, r.observerId, 0, { ...ctx, now: ctx.now + 30_000 }).ok).toBe(false);
      expect(e.onDeadline(room, { ...ctx, now: ctx.now + total + 5_000 })).toBe(false);
      expect(room.phase).toBe('round');
      // 60 sn bekledikten sonra devam: kalan süre aynı kalır
      const t2 = { ...ctx, now: ctx.now + 70_000 };
      expect(e.togglePause(room, r.observerId, t2).ok).toBe(true);
      expect(room.round!.pausedLeftMs).toBeNull();
      expect(room.round!.endsAt).toBe(t2.now + total - 10_000);
      expect(room.phaseDeadline).toBe(room.round!.endsAt);
    }
  });

  it('durdurma unutulursa süre sonunda kendiliğinden devam eder', () => {
    const ctx = makeCtx(1_000_000);
    const room = roomAtPosition(11, ctx);
    const r = room.round!;
    e.startRound(room, r.observerId, ctx);
    e.togglePause(room, r.observerId, ctx);
    const later = { ...ctx, now: room.phaseDeadline! };
    expect(e.onDeadline(room, later)).toBe(true);
    expect(room.phase).toBe('round');
    expect(room.round!.pausedLeftMs).toBeNull();
  });
});
