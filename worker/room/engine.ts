/**
 * Oyun motoru: lobi, takım seçimi, rol rotasyonu, tur akışı, skor ve pass matematiği.
 *
 * Saf mantık: Cloudflare API'sine dokunmaz. `RoomData`'yı doğrudan değiştirir ve
 * zaman (`now`), rastgelelik (`rand`) ve kart destesi bağlam olarak enjekte edilir;
 * bu yüzden vitest ile deterministik test edilebilir. Durable Object yalnızca
 * I/O yapar (WebSocket, depolama, alarm).
 */
import { advance, ALL_MODES, canPass, MODE_CONFIG, nextStepFor, passCost, passLimit, roundDurationSec, stepKind, hasWon } from '../../shared/board';
import { MIN_PLAYERS_PER_TEAM, PAUSE_MAX_MS, ROULETTE_MS, SUMMARY_MIN_MS } from '../../shared/constants';
import type { ErrorCode } from '../../shared/protocol';
import type { CardDeck } from '../../shared/words';
import { perTeam, TEAM_IDS, type Card, type GameMode, type Player, type TeamId, type TripleCard, type WordFate } from '../../shared/types';
import { sanitizeName } from '../../shared/validation';
import * as hp from './hp';
import { captainOf, findPlayer, settleCaptains, type RoomData } from './RoomData';

export interface EngineCtx {
  now: number;
  deck: CardDeck;
  rand: () => number;
}

export type ActionResult = { ok: true } | { ok: false; code: ErrorCode; message: string };

const OK: ActionResult = { ok: true };
const fail = (code: ErrorCode, message: string): ActionResult => ({ ok: false, code, message });

export const otherTeam = (t: TeamId): TeamId => (t === 'A' ? 'B' : 'A');

// ---------------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------------

/** Takımın bağlı oyuncuları, katılma sırasına göre (rotasyon için sabit sıralama). */
export function connectedTeamPlayers(room: RoomData, team: TeamId): Player[] {
  return room.players.filter((p) => p.team === team && p.connected).sort((a, b) => a.joinedAt - b.joinedAt);
}

function teamSize(room: RoomData, team: TeamId): number {
  let n = 0;
  for (const p of room.players) if (p.team === team) n++;
  return n;
}

export function inGame(room: RoomData): boolean {
  return room.phase !== 'lobby';
}

function pickRotating(list: Player[], cursor: number): Player | null {
  if (list.length === 0) return null;
  return list[cursor % list.length]!;
}

// ---------------------------------------------------------------------------
// Lobi
// ---------------------------------------------------------------------------

export function setTeam(room: RoomData, playerId: string, team: TeamId): ActionResult {
  const p = findPlayer(room, playerId);
  if (!p) return fail('not_allowed', 'Oyuncu bulunamadı.');
  const allowed = room.gameType === 'hp' ? (room.hp?.teams ?? TEAM_IDS) : (['A', 'B'] as const);
  if (!(allowed as readonly unknown[]).includes(team)) return fail('bad_message', 'Geçersiz takım.');
  // Oyun sürerken takım değiştirilemez; sadece takımsız kalan geç katılımcı takım seçebilir.
  if (inGame(room) && p.team !== null) return fail('not_allowed', 'Oyun sırasında takım değiştirilemez.');
  // Takımı ilk seçen kaptan olur; takımdan çıkan kaptan hakkını kaybeder (geri dönse bile).
  p.team = team;
  p.ready = false;
  settleCaptains(room);
  return OK;
}

/** Takım adını yalnızca o takımın kaptanı, yalnızca lobide değiştirir. */
export function renameTeam(room: RoomData, playerId: string, team: TeamId, name: unknown): ActionResult {
  if (room.gameType === 'hp') return fail('not_allowed', 'Bina adları sabittir.');
  if (team !== 'A' && team !== 'B') return fail('bad_message', 'Geçersiz takım.');
  if (room.phase !== 'lobby') return fail('not_allowed', 'Takım adı yalnızca lobide değişir.');
  const p = findPlayer(room, playerId);
  if (!p || p.team !== team || captainOf(room, team) !== playerId) return fail('not_allowed', 'Takım adını yalnızca takım kaptanı değiştirebilir.');
  const clean = sanitizeName(name);
  if (!clean) return fail('bad_message', 'Geçersiz takım adı.');
  const other = room.teamNames[team === 'A' ? 'B' : 'A'];
  if (clean.toLocaleLowerCase('tr') === other.toLocaleLowerCase('tr')) return fail('not_allowed', 'İki takımın adı aynı olamaz.');
  room.teamNames = { ...room.teamNames, [team]: clean };
  return OK;
}

/** Kelime seviyesi: yalnızca oda kurucusu, yalnızca lobide. */
export function setLevel(room: RoomData, playerId: string, level: number): ActionResult {
  if (room.gameType === 'hp') return fail('not_allowed', 'Bu modda seviye yok.');
  const p = findPlayer(room, playerId);
  if (!p?.isHost) return fail('not_allowed', 'Seviyeyi yalnızca oda kurucusu seçebilir.');
  if (room.phase !== 'lobby') return fail('not_allowed', 'Oyun başladıktan sonra seviye değişmez.');
  if (level !== 1 && level !== 2 && level !== 3 && level !== 4) return fail('bad_message', 'Geçersiz seviye.');
  room.level = level;
  return OK;
}

export function setReady(room: RoomData, playerId: string, ready: boolean, ctx: EngineCtx): ActionResult {
  const p = findPlayer(room, playerId);
  if (!p) return fail('not_allowed', 'Oyuncu bulunamadı.');
  if (room.phase !== 'lobby') return fail('not_allowed', 'Oyun zaten başladı.');
  if (p.team === null) return fail('not_allowed', 'Önce bir takım seç.');
  p.ready = ready;
  if (canStart(room)) startGame(room, ctx);
  return OK;
}

/** Herkes hazır, hiçbir oyuncu takımsız değil ve her takımda en az 2 oyuncu var. */
export function canStart(room: RoomData): boolean {
  if (room.phase !== 'lobby') return false;
  if (room.gameType === 'hp') return hp.canStartHp(room);
  if (teamSize(room, 'A') < MIN_PLAYERS_PER_TEAM || teamSize(room, 'B') < MIN_PLAYERS_PER_TEAM) return false;
  return room.players.every((p) => p.team !== null && (p.ready || !p.connected));
}

// ---------------------------------------------------------------------------
// Oyun / tur akışı
// ---------------------------------------------------------------------------

export function startGame(room: RoomData, ctx: EngineCtx): void {
  if (room.gameType === 'hp') {
    hp.startHpGame(room);
    return;
  }
  room.board = { positions: perTeam(0) };
  room.turnTeam = 'A';
  room.winner = null;
  room.lastSummary = null;
  room.narratorCursor = perTeam(0);
  room.observerCursor = perTeam(0);
  beginTurn(room, ctx);
}

/** Lobiye dön: tahta ve hazır durumları sıfırlanır, oyuncular odada kalır. */
export function resetToLobby(room: RoomData): void {
  room.phase = 'lobby';
  room.hp = null;
  room.round = null;
  room.roundCard = null;
  room.roulette = null;
  room.lastSummary = null;
  room.winner = null;
  room.phaseDeadline = null;
  room.summaryAcks = [];
  room.summaryAt = null;
  room.board = { positions: perTeam(0) };
  room.turnTeam = 'A';
  for (const p of room.players) p.ready = false;
}

/** Sıradaki takım için rolleri seçer, basamağın modunu belirler (Karışık ise çark döner). */
export function beginTurn(room: RoomData, ctx: EngineCtx): void {
  const team = room.turnTeam;
  const rival = otherTeam(team);
  const narrator = pickRotating(connectedTeamPlayers(room, team), room.narratorCursor[team]);
  const observer = pickRotating(connectedTeamPlayers(room, rival), room.observerCursor[rival]);
  if (!narrator || !observer) {
    // Bir takımda bağlı oyuncu kalmadı: tahta ve skor korunur, kopanlar dönünce oyun sürer.
    room.phase = 'waiting';
    room.round = null;
    room.roundCard = null;
    room.roulette = null;
    room.phaseDeadline = null;
    return;
  }

  const step = nextStepFor(room.board.positions[team]);
  const kind = stepKind(step);
  const mode: GameMode =
    kind === 'karisik' ? ALL_MODES[Math.floor(ctx.rand() * ALL_MODES.length)]! : kind;

  room.narratorCursor[team]++;
  room.observerCursor[rival]++;

  room.round = {
    mode,
    step,
    team,
    narratorId: narrator.id,
    observerId: observer.id,
    endsAt: null,
    durationSec: roundDurationSec(mode, narrator.name),
    pausedLeftMs: null,
    passesUsed: 0,
    correct: 0,
    forbiddenHits: 0,
    cluesLeft: MODE_CONFIG[mode].clueLimit ?? null,
  };
  room.roundCard = null;

  if (kind === 'karisik') {
    room.phase = 'roulette';
    room.roulette = { result: mode, startedAt: ctx.now, seed: Math.floor(ctx.rand() * 0x7fffffff) };
    room.phaseDeadline = ctx.now + ROULETTE_MS;
  } else {
    room.phase = 'pre_round';
    room.roulette = null;
    room.phaseDeadline = null;
  }
}

/** Gözlemci "Tur Başlat"a bastı: süre işlemeye başlar, kartlar görünür olur. */
export function startRound(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const r = room.round;
  if (room.phase !== 'pre_round' || !r) return fail('not_allowed', 'Şu an tur başlatılamaz.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Turu yalnızca Gözlemci başlatabilir.');
  const waiting = hp.waitingMessage(room);
  if (waiting) return fail('not_allowed', waiting);
  const endsAt = ctx.now + (r.durationSec ?? MODE_CONFIG[r.mode].durationSec) * 1000;
  room.round = { ...r, endsAt };
  room.phase = 'round';
  room.phaseDeadline = endsAt;
  room.roulette = null;
  dealCard(room, ctx);
  return OK;
}

/** `closed`: masadan kalkan kart; Harry Potter modunun tur raporuna yazılır. */
function dealCard(room: RoomData, ctx: EngineCtx, closed?: { card: Card; fate: WordFate }): void {
  if (room.hp) {
    if (closed) hp.recordCard(room.hp, closed.card, closed.fate);
    hp.dealHpCard(room, ctx);
    return;
  }
  const mode = room.round!.mode;
  room.roundCard = mode === 'anlatma' ? ctx.deck.tabuCard(room.level) : ctx.deck.tripleCard(mode, room.level);
}

/** Aktif tur için ortak kontrol; süre dolmuşsa turu kapatır. */
function activeRound(room: RoomData, ctx: EngineCtx): ActionResult | null {
  const r = room.round;
  if (room.phase !== 'round' || !r || r.endsAt === null) return fail('not_allowed', 'Tur şu an aktif değil.');
  if (r.pausedLeftMs != null) return fail('not_allowed', 'Süre durduruldu.');
  if (ctx.now >= r.endsAt) {
    endRound(room, ctx, false);
    return fail('not_allowed', 'Süre doldu.');
  }
  return null;
}

/** Anlatma: Doğru Bilindi (+1). Üçlü kart modları: `index`teki kelimeye tik. */
export function markCorrect(room: RoomData, playerId: string, index: number | undefined, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  const card = room.roundCard;
  if (!card) return fail('not_allowed', 'Kart yok.');

  if (card.kind === 'tabu') {
    room.round = { ...r, correct: r.correct + 1 };
    dealCard(room, ctx, { card, fate: 'correct' });
    return OK;
  }

  if (index === undefined || !Number.isInteger(index) || index < 0 || index > 2) {
    return fail('bad_message', 'Geçersiz kelime.');
  }
  if (card.voided[index]) return fail('not_allowed', 'İptal edilen kelimeye tik atılamaz.');
  if (card.solved[index]) {
    // Gözlemci aynı kelimeye tekrar basarsa "bilemedi" olarak geri alınır.
    const undone = card.solved.map((v, i) => (i === index ? false : v)) as unknown as TripleCard['solved'];
    room.round = { ...r, correct: Math.max(0, r.correct - 1) };
    room.roundCard = { ...card, solved: undone };
    return OK;
  }
  const solved = card.solved.map((v, i) => (i === index ? true : v)) as unknown as TripleCard['solved'];
  room.round = { ...r, correct: r.correct + 1 };
  if (solved.every((v, i) => v || card.voided[i])) dealCard(room, ctx, { card: { ...card, solved }, fate: 'left' }); // hepsi bilindi/iptal: otomatik yeni kart
  else room.roundCard = { ...card, solved };
  return OK;
}

/**
 * Anlatma, yasaklı kelime.
 *  - `index` verilirse: o yasaklı kelime "kullanıldı" olarak işaretlenir (yeşil); aynı kelimeye tekrar basmak geri alır.
 *    Kart başına tek -1: ilk işaret -1, işaretlerin hepsi geri alınırsa -1 iade.
 *  - `index` yoksa: kart yanmış sayılır, yeni kart gelir (işaret yoksa -1 burada yazılır).
 */
export function markForbidden(room: RoomData, playerId: string, index: number | undefined, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.mode !== 'anlatma') return fail('not_allowed', 'Bu modda yasaklı kelime yok.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  const card = room.roundCard;
  if (!card || card.kind !== 'tabu') return fail('not_allowed', 'Kart yok.');
  const anyHit = card.hit.some(Boolean);

  if (index === undefined) {
    room.round = { ...r, forbiddenHits: r.forbiddenHits + (anyHit ? 0 : 1) };
    dealCard(room, ctx, { card, fate: 'forbidden' });
    return OK;
  }
  if (!Number.isInteger(index) || index < 0 || index >= card.forbidden.length) return fail('bad_message', 'Geçersiz kelime.');
  const hit = card.hit.map((v, i) => (i === index ? !v : v));
  const nowAny = hit.some(Boolean);
  const delta = nowAny === anyHit ? 0 : nowAny ? 1 : -1;
  room.round = { ...r, forbiddenHits: r.forbiddenHits + delta };
  room.roundCard = { ...card, hit };
  return OK;
}

/**
 * Gözlemci sorunlu bir kelimeyi iptal eder (anlamsız/yanlış kelime vb.): puan yazmaz, pass hakkı harcamaz.
 *  - Anlatma: kart geçilir, yeni kart gelir.
 *  - Üçlü kartlar: `index`teki kelime yok sayılır (tekrar basılırsa geri alınır). Tik atılmışsa tik de geri alınır.
 *    Kartta iptal edilmemiş her kelime bilindiyse otomatik yeni kart gelir.
 */
export function cancelWord(room: RoomData, playerId: string, index: number | undefined, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  const card = room.roundCard;
  if (!card) return fail('not_allowed', 'Kart yok.');
  if (card.kind === 'tabu') {
    // Kartta yasaklı kelime işareti varsa -1 zaten yazılmıştır; iptal bunu da geri alır.
    const hits = card.hit.some(Boolean) ? 1 : 0;
    room.round = { ...r, forbiddenHits: Math.max(0, r.forbiddenHits - hits) };
    dealCard(room, ctx, { card, fate: 'cancel' });
    return OK;
  }
  if (index === undefined || !Number.isInteger(index) || index < 0 || index > 2) return fail('bad_message', 'Geçersiz kelime.');
  const voided = card.voided.map((v, i) => (i === index ? !v : v)) as unknown as TripleCard['voided'];
  let solved = card.solved;
  let correct = r.correct;
  if (voided[index] && card.solved[index]) {
    solved = card.solved.map((v, i) => (i === index ? false : v)) as unknown as TripleCard['solved'];
    correct = Math.max(0, correct - 1);
  }
  room.round = { ...r, correct };
  if (voided[index] && solved.every((v, i) => v || voided[i])) {
    dealCard(room, ctx, { card: { ...card, solved, voided }, fate: 'left' });
  } else {
    room.roundCard = { ...card, solved, voided };
  }
  return OK;
}

/** 15 Kelime: "Kelime Kullanıldı (-1)". Sayaç 0'da durur; tur süre dolunca ya da Gözlemci "Turu Bitir" deyince biter. */
export function useClue(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.cluesLeft === null) return fail('not_allowed', 'Bu modda ipucu sayacı yok.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  if (r.cluesLeft <= 0) return fail('not_allowed', 'Kalan kelime yok; turu bitirebilirsin.');
  room.round = { ...r, cluesLeft: r.cluesLeft - 1 };
  return OK;
}

/** 15 Kelime: "Kelime İade Edildi (+1)"; yanlışlıkla düşülen kelime geri verilir (en fazla başlangıç sayısına kadar). */
export function refundClue(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.cluesLeft === null) return fail('not_allowed', 'Bu modda ipucu sayacı yok.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  const limit = MODE_CONFIG[r.mode].clueLimit ?? r.cluesLeft;
  if (r.cluesLeft >= limit) return fail('not_allowed', 'Kelime sayısı zaten başlangıç değerinde.');
  room.round = { ...r, cluesLeft: r.cluesLeft + 1 };
  return OK;
}

/** 15 Kelime: kalan kelime 0 olunca Gözlemci "Turu Bitir" ile turu kapatır. */
export function finishRound(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  if (r.cluesLeft === null) return fail('not_allowed', 'Bu modda tur kendiliğinden süre dolunca biter.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Bunu yalnızca Gözlemci yapabilir.');
  if (r.cluesLeft > 0) return fail('not_allowed', 'Turu bitirmek için kalan kelime 0 olmalı.');
  endRound(room, ctx, true);
  return OK;
}

/** Gözlemci saate tıklar: süreyi durdurur, tekrar tıklayınca kaldığı yerden devam ettirir. */
export function togglePause(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const r = room.round;
  if (room.phase !== 'round' || !r || r.endsAt === null) return fail('not_allowed', 'Tur şu an aktif değil.');
  if (r.observerId !== playerId) return fail('not_allowed', 'Süreyi yalnızca Gözlemci durdurabilir.');
  if (r.pausedLeftMs != null) {
    const waiting = hp.waitingMessage(room);
    if (waiting) return fail('not_allowed', waiting);
    resume(room, r, ctx);
    return OK;
  }
  if (ctx.now >= r.endsAt) {
    endRound(room, ctx, false);
    return fail('not_allowed', 'Süre doldu.');
  }
  room.round = { ...r, pausedLeftMs: r.endsAt - ctx.now };
  room.phaseDeadline = ctx.now + PAUSE_MAX_MS; // unutulursa kendiliğinden devam eder
  return OK;
}

function resume(room: RoomData, r: NonNullable<RoomData['round']>, ctx: EngineCtx): void {
  const endsAt = ctx.now + (r.pausedLeftMs ?? 0);
  room.round = { ...r, endsAt, pausedLeftMs: null };
  room.phaseDeadline = endsAt;
}

/**
 * Pass (yalnızca Anlatıcı).
 *  - Anlatma: 1 pass hakkı, yeni kart. Hak bitince reddedilir.
 *  - Üçlü kartlar: kartta tik atılmamış kelime sayısı kadar hak düşer (turda toplam: Normal 3, Harry Potter 10).
 *    Kalan hak, bilinmemiş kelime sayısından azsa reddedilir. Bilinenler zaten skora yazılmıştır.
 */
export function pass(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  const blocked = activeRound(room, ctx);
  if (blocked) return blocked;
  const r = room.round!;
  const card = room.roundCard;
  if (!card) return fail('not_allowed', 'Kart yok.');

  if (r.narratorId !== playerId) return fail('not_allowed', 'Pass yalnızca Anlatıcı içindir.');
  if (!canPass(passLimit(r.mode, room.gameType), r.passesUsed, card)) return fail('not_allowed', 'Yeterli pass hakkın yok.');
  room.round = { ...r, passesUsed: r.passesUsed + passCost(card) };
  dealCard(room, ctx, { card, fate: 'pass' });
  return OK;
}

/** Turu bitirir: net skor adıma çevrilir (negatif = 0), kazanan kontrol edilir. */
export function endRound(room: RoomData, ctx: EngineCtx, endedByClueLimit: boolean): void {
  const r = room.round;
  if (!r || (room.phase !== 'round')) return;
  if (room.hp) {
    hp.endHpRound(room);
    return;
  }
  const net = r.correct - r.forbiddenHits;
  const before = room.board.positions[r.team];
  const after = advance(before, net);
  room.board = { positions: { ...room.board.positions, [r.team]: after } };
  room.lastSummary = {
    team: r.team,
    mode: r.mode,
    correct: r.correct,
    forbiddenHits: r.forbiddenHits,
    passesUsed: r.passesUsed,
    stepsAdvanced: after - before,
    newPosition: after,
    endedByClueLimit,
  };
  room.roundCard = null;
  if (hasWon(after)) {
    room.winner = r.team;
    room.phase = 'game_over';
    room.phaseDeadline = null;
  } else {
    room.phase = 'round_summary';
    room.phaseDeadline = null; // zaman aşımı yok: bağlı herkes "Tamam" demeden tur geçilmez
    room.summaryAcks = [];
    room.summaryAt = ctx.now;
  }
}

/** Oyun bitti ya da oyuncu beklenirken kurucu lobiye döner. Tur özeti yalnızca herkesin "Tamam"ıyla geçilir. */
export function continueFromSummary(room: RoomData, playerId: string): ActionResult {
  const p = findPlayer(room, playerId);
  if (!p?.isHost) return fail('not_allowed', 'Bunu yalnızca oda kurucusu yapabilir.');
  if (room.phase === 'game_over' || room.phase === 'waiting') {
    resetToLobby(room);
    return OK;
  }
  return fail('not_allowed', 'Tur özetinde herkes Tamam deyince devam edilir.');
}

/**
 * Tur özetinde "Tamam": bağlı herkes basınca (ya da süre dolunca) sıradaki tura geçilir.
 * Özet en az SUMMARY_MIN_MS görünür kalır, daha erken basış reddedilir.
 */
export function ackSummary(room: RoomData, playerId: string, ctx: EngineCtx): ActionResult {
  if (room.phase !== 'round_summary') return fail('not_allowed', 'Şu an onaylanamaz.');
  if (!findPlayer(room, playerId)) return fail('not_allowed', 'Oyuncu bulunamadı.');
  if (room.hp) return hp.ackReport(room, playerId);
  if (room.summaryAt !== null && ctx.now < room.summaryAt + SUMMARY_MIN_MS) return fail('not_allowed', 'Biraz bekle.');
  if (!room.summaryAcks.includes(playerId)) room.summaryAcks = [...room.summaryAcks, playerId];
  advanceIfAllAcked(room, ctx);
  return OK;
}

function advanceIfAllAcked(room: RoomData, ctx: EngineCtx): void {
  if (room.phase !== 'round_summary') return;
  const connected = room.players.filter((p) => p.connected);
  if (connected.length > 0 && connected.every((p) => room.summaryAcks.includes(p.id))) advanceTurn(room, ctx);
}

function advanceTurn(room: RoomData, ctx: EngineCtx): void {
  room.summaryAcks = [];
  room.summaryAt = null;
  room.turnTeam = otherTeam(room.turnTeam);
  room.round = null;
  beginTurn(room, ctx);
}

/** Alarm: süresi dolan faz geçişini uygular. */
export function onDeadline(room: RoomData, ctx: EngineCtx): boolean {
  if (room.phaseDeadline === null || ctx.now < room.phaseDeadline) return false;
  switch (room.phase) {
    case 'roulette':
      room.phase = 'pre_round';
      room.phaseDeadline = null;
      return true;
    case 'round':
      if (room.round?.pausedLeftMs != null) {
        resume(room, room.round, ctx); // durdurma süresi doldu: sayaç devam eder
        return true;
      }
      endRound(room, ctx, false);
      return true;
    default:
      room.phaseDeadline = null;
      return false;
  }
}

/**
 * Oyuncu ayrıldı veya bağlantısı koptu: oyun akışını güvenli tut.
 *  - Bir takımda hiç bağlı oyuncu kalmadıysa oyun "waiting" durumunda bekler; dönünce kaldığı yerden sürer.
 *  - Tur öncesinde (çark/Tur Başlat bekleme) Anlatıcı veya Gözlemci düştüyse roller yeniden seçilir.
 *  - Tur sürerken süre işlemeye devam eder; rol sahibi dönerse kaldığı yerden devam eder.
 */
export function onRosterChanged(room: RoomData, ctx: EngineCtx): void {
  if (room.gameType === 'hp') {
    hp.onHpRosterChanged(room, ctx);
    return;
  }
  if (room.phase === 'lobby') {
    return;
  }
  const bothTeamsPresent = connectedTeamPlayers(room, 'A').length > 0 && connectedTeamPlayers(room, 'B').length > 0;
  if (room.phase === 'waiting') {
    if (bothTeamsPresent) beginTurn(room, ctx); // kopanlar döndü: kaldığı yerden devam
    return;
  }
  if (room.phase === 'game_over') return;
  if (room.phase === 'round_summary') {
    advanceIfAllAcked(room, ctx); // ayrılan oyuncu beklemeyi tıkamasın
    return;
  }
  if (room.phase === 'pre_round' || room.phase === 'roulette') {
    const r = room.round;
    const narrator = r && findPlayer(room, r.narratorId);
    const observer = r && findPlayer(room, r.observerId);
    if (!narrator?.connected || !observer?.connected) {
      // Roller yeniden seçilir; çark yeniden dönmesin diye aynı takım ve basamak korunur.
      room.round = null;
      beginTurn(room, ctx);
    }
  }
}

/** Sadece geliştirme: tahtayı ayarlar ve sıradaki turu yeni basamağa göre yeniden başlatır. */
export function devSetBoard(room: RoomData, a: number, b: number, ctx: EngineCtx): ActionResult {
  if (room.gameType === 'hp' || !inGame(room) || !Number.isInteger(a) || !Number.isInteger(b)) return fail('bad_message', 'Geçersiz istek.');
  const clamp = (n: number) => Math.max(0, Math.min(44, n));
  room.board = { positions: { ...perTeam(0), A: clamp(a), B: clamp(b) } };
  room.round = null;
  room.roundCard = null;
  beginTurn(room, ctx);
  return OK;
}
