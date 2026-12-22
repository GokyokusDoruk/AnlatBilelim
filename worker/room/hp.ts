/**
 * Harry Potter modu motoru: haritasız, puanlı, 2-4 binalı oyun akışı.
 *
 * Kart işaretleme, pas ve süre kuralları `engine.ts` ile ortaktır; bu dosya yalnızca bu moda özgü
 * olanı taşır: sabit tur çizelgesi, tur raporu, kopan oyuncuyu bekleme ve eşitlik bozma.
 * `engine.ts` gibi saf mantıktır (Cloudflare API'si yok).
 */
import { roundDurationSec, MODE_CONFIG } from '../../shared/board';
import { MIN_PLAYERS_PER_TEAM } from '../../shared/constants';
import { lapsFor, modeForLap, narratorSlot, observerSlot, observerTeamIndex } from '../../shared/hp';
import { perTeam, TEAM_IDS, type Card, type GameMode, type HpPublicState, type HpReport, type HpWordEntry, type Player, type TeamId, type WordFate } from '../../shared/types';
import type { ActionResult, EngineCtx } from './engine';
import { findPlayer, removePlayer, type RoomData } from './RoomData';

export interface HpData {
  /** Oynayan binalar ve oyun başındaki kadroları; görev sırası bu kadrolardan hesaplanır. */
  teams: TeamId[];
  rosters: Record<TeamId, string[]>;
  totalTurns: number;
  /** Oynanan/sıradaki tur (0'dan başlar). */
  turnIndex: number;
  /** Eşitlik bozma: hangi takımlar, kaçıncı uzatma, sıradaki takım. */
  tie: { teams: TeamId[]; round: number; index: number } | null;
  scores: Record<TeamId, number>;
  excused: string[];
  /** Bu oyunda çıkan kelimeler (bütün türler). */
  usedWords: string[];
  /** Süren turda masadan kalkan kelimeler; tur bitince rapora döner. */
  log: HpWordEntry[];
  report: HpReport | null;
}

const OK: ActionResult = { ok: true };
const deny = (message: string): ActionResult => ({ ok: false, code: 'not_allowed', message });

// ---------------------------------------------------------------------------
// Kadro yardımcıları
// ---------------------------------------------------------------------------

/** Oyunda sayılan oyuncu: odada ve kurucu onsuz devam etmemiş (kopuk olabilir, o zaman beklenir). */
function isActive(room: RoomData, id: string): boolean {
  return !room.hp!.excused.includes(id) && findPlayer(room, id) !== undefined;
}

function activeMembers(room: RoomData, team: TeamId): Player[] {
  return room.players.filter((p) => p.team === team && isActive(room, p.id));
}

function pickFrom(room: RoomData, team: TeamId, slot: number): string | null {
  const roster = room.hp!.rosters[team];
  for (let i = 0; i < roster.length; i++) {
    const id = roster[(slot + i) % roster.length]!;
    if (isActive(room, id)) return id;
  }
  return null;
}

/** Anlatacak biri ve onu dinleyecek en az bir kişi var mı? */
function canPlay(room: RoomData, team: TeamId): boolean {
  return activeMembers(room, team).length >= MIN_PLAYERS_PER_TEAM && pickFrom(room, team, 0) !== null;
}

/**
 * Oyunun beklediği kopuk oyuncular. Tur sürerken yalnızca anlatan takım ve denetleyici beklenir;
 * izleyen rakipler turu durdurmaz ama sonraki tur onları bekler.
 */
export function missingIds(room: RoomData): string[] {
  if (!room.hp || room.phase === 'lobby' || room.phase === 'game_over') return [];
  const r = room.phase === 'round' ? room.round : null;
  return room.players
    .filter((p) => p.team !== null && !p.connected && isActive(room, p.id))
    .filter((p) => !r || p.team === r.team || p.id === r.observerId)
    .map((p) => p.id);
}

/** Beklenen biri varsa gösterilecek uyarı; yoksa (ve Normal modda) null. */
export function waitingMessage(room: RoomData): string | null {
  const names = missingIds(room).map((id) => findPlayer(room, id)!.name);
  return names.length > 0 ? `Geri bağlanması bekleniyor: ${names.join(', ')}` : null;
}

/** Kurucu koparsa yetki en eski bağlı oyuncuya geçer. */
function settleHost(room: RoomData): void {
  if (room.players.some((p) => p.isHost && p.connected)) return;
  const next = room.players.filter((p) => p.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
  if (!next) return;
  for (const p of room.players) p.isHost = p === next;
}

/** Odadan çıkmış bir kadro oyuncusu dönerse eski binasına oturur. */
export function restoreSeat(room: RoomData, playerId: string): boolean {
  const p = findPlayer(room, playerId);
  if (!room.hp || !p || p.team !== null) return false;
  const team = room.hp.teams.find((t) => room.hp!.rosters[t].includes(playerId));
  if (!team) return false;
  p.team = team;
  return true;
}

// ---------------------------------------------------------------------------
// Başlangıç ve tur sırası
// ---------------------------------------------------------------------------

/** Herkes bağlı, bir binada ve hazır; en az 2 bina dolu ve hiçbirinde tek kişi yok. */
export function canStartHp(room: RoomData): boolean {
  if (!room.players.every((p) => p.team !== null && p.connected && p.ready)) return false;
  const sizes = TEAM_IDS.map((t) => room.players.filter((p) => p.team === t).length).filter((n) => n > 0);
  return room.phase === 'lobby' && sizes.length >= 2 && sizes.every((n) => n >= MIN_PLAYERS_PER_TEAM);
}

export function startHpGame(room: RoomData): void {
  const rosterOf = (t: TeamId) =>
    room.players
      .filter((p) => p.team === t)
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => p.id);
  const rosters: Record<TeamId, string[]> = { A: rosterOf('A'), B: rosterOf('B'), C: rosterOf('C'), D: rosterOf('D') };
  const teams = TEAM_IDS.filter((t) => rosters[t].length > 0);
  room.hp = {
    teams,
    rosters,
    totalTurns: lapsFor(teams.map((t) => rosters[t].length)) * teams.length,
    turnIndex: 0,
    tie: null,
    scores: perTeam(0),
    excused: [],
    usedWords: [],
    log: [],
    report: null,
  };
  room.winner = null;
  room.lastSummary = null;
  beginHpTurn(room);
}

/** Sıradaki turun takımı, sütunu ve türü; oyun bittiyse null. Gerekirse eşitlik bozmayı başlatır. */
function currentSlot(room: RoomData): { team: TeamId; lap: number; mode: GameMode } | null {
  const hp = room.hp!;
  const sizes = hp.teams.map((t) => hp.rosters[t].length);
  if (hp.turnIndex < hp.totalTurns) {
    const lap = Math.floor(hp.turnIndex / hp.teams.length);
    return { team: hp.teams[hp.turnIndex % hp.teams.length]!, lap, mode: modeForLap(lap, sizes) };
  }
  if (!hp.tie || hp.tie.index >= hp.tie.teams.length) {
    const tied = leaders(hp).filter((t) => canPlay(room, t));
    if (tied.length < 2) return null;
    hp.tie = { teams: tied, round: hp.tie ? hp.tie.round + 1 : 0, index: 0 };
  }
  return { team: hp.tie.teams[hp.tie.index]!, lap: lapsFor(sizes) + hp.tie.round, mode: 'anlatma' };
}

function leaders(hp: HpData): TeamId[] {
  const top = Math.max(...hp.teams.map((t) => hp.scores[t]));
  return hp.teams.filter((t) => hp.scores[t] === top);
}

function stepTurn(hp: HpData): void {
  if (hp.turnIndex < hp.totalTurns) hp.turnIndex++;
  else if (hp.tie) hp.tie.index++;
}

/** Çizelgedeki takım çıkaramıyorsa sıradaki rakip takıma bakılır. */
function pickObserver(room: RoomData, team: TeamId, lap: number): string | null {
  const { teams, rosters } = room.hp!;
  const start = observerTeamIndex(teams.indexOf(team), lap, teams.length);
  for (let i = 0; i < teams.length; i++) {
    const rival = teams[(start + i) % teams.length]!;
    if (rival === team) continue;
    const id = pickFrom(room, rival, observerSlot(lap, rosters[rival].length));
    if (id) return id;
  }
  return null;
}

/** Oynanabilir ilk turu kurar; kalmadıysa oyunu bitirir. */
function beginHpTurn(room: RoomData): void {
  const hp = room.hp!;
  room.roundCard = null;
  room.phaseDeadline = null;
  room.summaryAcks = [];
  room.summaryAt = null;
  hp.log = [];
  hp.report = null;
  for (let slot = currentSlot(room); slot; stepTurn(hp), slot = currentSlot(room)) {
    if (!canPlay(room, slot.team)) continue;
    const narratorId = pickFrom(room, slot.team, narratorSlot(slot.lap, hp.rosters[slot.team].length))!;
    const observerId = pickObserver(room, slot.team, slot.lap);
    if (!observerId) continue;
    room.turnTeam = slot.team;
    room.round = {
      mode: slot.mode,
      step: 0,
      team: slot.team,
      narratorId,
      observerId,
      endsAt: null,
      durationSec: roundDurationSec(slot.mode, findPlayer(room, narratorId)!.name),
      pausedLeftMs: null,
      passesUsed: 0,
      correct: 0,
      forbiddenHits: 0,
      cluesLeft: MODE_CONFIG[slot.mode].clueLimit ?? null,
    };
    room.phase = 'pre_round';
    return;
  }
  const top = leaders(hp);
  room.round = null;
  room.winner = top.length === 1 ? top[0]! : null;
  room.phase = 'game_over';
}

// ---------------------------------------------------------------------------
// Kartlar ve rapor
// ---------------------------------------------------------------------------

export function dealHpCard(room: RoomData, ctx: EngineCtx): void {
  room.roundCard = ctx.deck.hpCard(room.round!.mode, room.hp!.usedWords);
}

/** Masadan kalkan kartı rapora yazar; üçlü kartta `fate` yalnızca açıkta kalan kelimeler içindir. */
export function recordCard(hp: HpData, card: Card, fate: WordFate): void {
  if (card.kind === 'tabu') {
    hp.log.push({ word: card.word, fate });
    return;
  }
  card.words.forEach((word, i) => {
    hp.log.push({ word, fate: card.solved[i] ? 'correct' : card.voided[i] ? 'cancel' : fate });
  });
}

/** Tur bitti: açık kart da rapora girer, puanı denetleyici onaylayana kadar toplam değişmez. */
export function endHpRound(room: RoomData): void {
  const hp = room.hp!;
  const r = room.round!;
  if (room.roundCard) recordCard(hp, room.roundCard, 'left');
  const computed = Math.max(0, r.correct - r.forbiddenHits);
  hp.report = { entries: hp.log, computed, score: computed, confirmed: false };
  room.roundCard = null;
  room.round = { ...r, pausedLeftMs: null };
  room.phase = 'round_summary';
  room.phaseDeadline = null;
  room.summaryAcks = [];
  room.summaryAt = null;
}

function openReport(room: RoomData, playerId: string): HpReport | null {
  if (room.phase !== 'round_summary' || room.round?.observerId !== playerId) return null;
  return room.hp?.report ?? null;
}

/** Puan değişince onay ve Tamamlar sıfırlanır: herkes son puanı görerek onaylar. */
export function setScore(room: RoomData, playerId: string, score: unknown): ActionResult {
  const report = openReport(room, playerId);
  if (!report) return deny('Puanı yalnızca denetleyici, tur sonunda değiştirebilir.');
  if (typeof score !== 'number' || !Number.isInteger(score) || score < 0 || score > report.entries.length) {
    return { ok: false, code: 'bad_message', message: `Puan 0 ile ${report.entries.length} arasında olmalı.` };
  }
  if (score === report.score) return OK;
  room.hp!.report = { ...report, score, confirmed: false };
  room.summaryAcks = [];
  return OK;
}

/** Onay, denetleyicinin kendi Tamam'ı yerine de geçer. */
export function confirmScore(room: RoomData, playerId: string): ActionResult {
  const report = openReport(room, playerId);
  if (!report) return deny('Puanı yalnızca denetleyici onaylayabilir.');
  room.hp!.report = { ...report, confirmed: true };
  return ackReport(room, playerId);
}

export function ackReport(room: RoomData, playerId: string): ActionResult {
  if (room.phase !== 'round_summary') return deny('Şu an onaylanamaz.');
  if (!room.hp!.report?.confirmed) return deny('Önce denetleyici puanı onaylamalı.');
  if (!room.summaryAcks.includes(playerId)) room.summaryAcks = [...room.summaryAcks, playerId];
  advanceIfReady(room);
  return OK;
}

/** Takımı olan herkes bağlı ve Tamam dediyse puanı işler, sıradaki tura geçer. */
function advanceIfReady(room: RoomData): void {
  const hp = room.hp!;
  if (room.phase !== 'round_summary' || !hp.report?.confirmed || missingIds(room).length > 0) return;
  const awaited = room.players.filter((p) => p.team !== null && isActive(room, p.id));
  if (awaited.length === 0 || !awaited.every((p) => room.summaryAcks.includes(p.id))) return;
  const team = room.round!.team;
  hp.scores = { ...hp.scores, [team]: hp.scores[team] + hp.report.score };
  stepTurn(hp);
  beginHpTurn(room);
}

// ---------------------------------------------------------------------------
// Kopma, ayrılma ve kurucu kararları
// ---------------------------------------------------------------------------

export function excuse(room: RoomData, hostId: string, targetId: unknown, ctx: EngineCtx): ActionResult {
  if (!findPlayer(room, hostId)?.isHost) return deny('Bunu yalnızca oda kurucusu yapabilir.');
  if (typeof targetId !== 'string' || !missingIds(room).includes(targetId)) return deny('Bu oyuncu beklenmiyor.');
  room.hp!.excused = [...room.hp!.excused, targetId];
  onHpRosterChanged(room, ctx);
  return OK;
}

export function kick(room: RoomData, hostId: string, targetId: unknown): ActionResult {
  if (room.gameType !== 'hp' || room.phase !== 'lobby') return deny('Oyuncu yalnızca lobide çıkarılabilir.');
  if (!findPlayer(room, hostId)?.isHost) return deny('Bunu yalnızca oda kurucusu yapabilir.');
  const target = typeof targetId === 'string' ? findPlayer(room, targetId) : undefined;
  if (!target || target.connected) return deny('Yalnızca bağlantısı kopan oyuncu çıkarılabilir.');
  removePlayer(room, target.id);
  if (canStartHp(room)) startHpGame(room);
  return OK;
}

/** Bağlanma, kopma, ayrılma ve "onsuz devam" sonrası oyunu tutarlı hâle getirir. */
export function onHpRosterChanged(room: RoomData, ctx: EngineCtx): void {
  settleHost(room);
  const hp = room.hp;
  if (!hp) {
    // Lobide son engel (kopuk ya da takımsız oyuncu) kalktıysa oyun başlar.
    if (room.phase === 'lobby' && canStartHp(room)) startHpGame(room);
    return;
  }
  // Onsuz devam edilen oyuncu dönerse görevlerine de döner.
  hp.excused = hp.excused.filter((id) => !findPlayer(room, id)?.connected);

  const r = room.round;
  if (!r) return;
  const rolesHold = isActive(room, r.narratorId) && isActive(room, r.observerId);

  if (room.phase === 'pre_round') {
    if (!rolesHold || !canPlay(room, r.team)) beginHpTurn(room);
    return;
  }
  if (room.phase === 'round_summary') {
    if (!isActive(room, r.observerId)) handOverObserver(room);
    advanceIfReady(room);
    return;
  }
  if (room.phase === 'round') keepRoundGoing(room, ctx);
}

function keepRoundGoing(room: RoomData, ctx: EngineCtx): void {
  const hp = room.hp!;
  if (!canPlay(room, room.round!.team)) {
    endHpRound(room);
    if (!isActive(room, room.round!.observerId)) handOverObserver(room);
    return;
  }
  if (!isActive(room, room.round!.narratorId)) {
    const { team, narratorId } = room.round!;
    const slot = hp.rosters[team].indexOf(narratorId) + 1;
    room.round = { ...room.round!, narratorId: pickFrom(room, team, slot)! };
    if (room.roundCard) recordCard(hp, room.roundCard, 'cancel');
    dealHpCard(room, ctx);
  }
  if (!isActive(room, room.round!.observerId) && !handOverObserver(room)) {
    endHpRound(room);
    handOverObserver(room);
    return;
  }
  const r = room.round!;
  if (missingIds(room).length === 0 || r.endsAt === null) return;
  if (r.pausedLeftMs === null) {
    if (ctx.now >= r.endsAt) {
      endHpRound(room);
      return;
    }
    room.round = { ...r, pausedLeftMs: r.endsAt - ctx.now };
  }
  room.phaseDeadline = null; // süre kendiliğinden başlamaz: herkes dönünce denetleyici sürdürür
}

/** Denetleyicinin görevini takımındaki sıradakine, o da yoksa başka rakibe verir. Kimse yoksa puan hesaplandığı gibi kalır. */
function handOverObserver(room: RoomData): boolean {
  const hp = room.hp!;
  const { observerId, team } = room.round!;
  const own = hp.teams.find((t) => hp.rosters[t].includes(observerId))!;
  const order = [own, ...hp.teams.filter((t) => t !== own && t !== team)];
  for (const t of order) {
    const id = pickFrom(room, t, hp.rosters[t].indexOf(observerId) + 1);
    if (id) {
      room.round = { ...room.round!, observerId: id };
      return true;
    }
  }
  if (hp.report) hp.report = { ...hp.report, confirmed: true };
  return false;
}

// ---------------------------------------------------------------------------
// İstemciye giden görünüm
// ---------------------------------------------------------------------------

export function hpPublicState(room: RoomData): HpPublicState | null {
  const hp = room.hp;
  if (!hp) return null;
  return {
    teams: hp.teams,
    scores: hp.scores,
    turnNo: Math.min(hp.turnIndex + 1, hp.totalTurns),
    totalTurns: hp.totalTurns,
    tieBreak: hp.tie !== null && hp.turnIndex >= hp.totalTurns,
    missing: missingIds(room),
    excused: hp.excused,
    report: hp.report,
  };
}
