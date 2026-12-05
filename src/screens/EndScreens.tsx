/** Tur özeti ve oyun sonu ekranları. Süsleme sadece CSS'tir (canvas / rAF yok), sızıntı riski taşımaz. */
import { useEffect, useState } from 'react';
import { BOARD_SIZE, SUMMARY_MIN_MS } from '@shared/constants';
import type { RoundSummary, TeamId } from '@shared/types';
import { BoardLegendCompact, BoardView, MAX_WALK_MS, STEP_MS } from '../components/board/Board';
import { kindOf, STEP_LABEL, stepWindow } from '../components/game/StepBar';
import { useSteppedValue } from '../hooks/useSteppedValue';
import { Button, Card, ModeTag } from '../components/ui';
import { sendAction } from '../net/connection';
import { useGameStore } from '../store/gameStore';
import { useTeamName } from '../store/selectors';
import { useShallow } from 'zustand/react/shallow';
import './end.css';


function useIsHost() {
  return useGameStore((x) => x.players.find((p) => p.id === x.selfId)?.isHost ?? false);
}

function TeamBar({ team, position, gained }: { team: TeamId; position: number; gained: number }) {
  const name = useTeamName(team);
  const pct = Math.min(100, (position / BOARD_SIZE) * 100);
  return (
    <div className="endbar">
      <div className="endbar__head">
        <strong>{name}</strong>
        <span>
          {position} / {BOARD_SIZE}
          {gained > 0 ? <em className="endbar__gain"> +{gained}</em> : null}
        </span>
      </div>
      <div className="endbar__track">
        <div className={`endbar__fill endbar__fill--${team}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat${tone ? ` stat--${tone}` : ''}`}>
      <div className="stat__value">{value}</div>
      <div className="stat__label">{label}</div>
    </div>
  );
}

function summaryHeadline(s: RoundSummary): string {
  if (s.stepsAdvanced === 0) return 'Bu tur adım gelmedi';
  if (s.stepsAdvanced >= 5) return 'Harika bir tur!';
  return `${s.stepsAdvanced} adım ilerledi`;
}

/** Özet ekranı en az SUMMARY_MIN_MS görünür; "Tamam" ondan sonra açılır. */
function useMinWait(ms: number): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return ready;
}

function SummaryAck() {
  const ready = useMinWait(SUMMARY_MIN_MS);
  const selfId = useGameStore((x) => x.selfId);
  const acks = useGameStore((x) => x.summaryAcks);
  const waitingFor = useGameStore(useShallow((x) => x.players.filter((p) => p.connected && !x.summaryAcks.includes(p.id)).map((p) => p.name)));
  const acked = selfId !== null && acks.includes(selfId);
  return (
    <div className="stack">
      <Button variant="primary" size="lg" block disabled={!ready || acked} onClick={() => sendAction({ t: 'summary:ack' })}>
        {acked ? 'Diğerleri bekleniyor…' : 'Tamam'}
      </Button>
      <span className="muted" style={{ textAlign: 'center' }}>
        {waitingFor.length > 0 ? `Herkes Tamam deyince devam edilir. Bekleniyor: ${waitingFor.join(', ')}` : 'Herkes hazır, devam ediliyor…'}
      </span>
    </div>
  );
}

/** Takımın canlı konumu: bir geri, şu an, iki ileri basamağın modları. */
function UpcomingStrip({ position }: { position: number }) {
  const here = Math.max(1, position);
  const items = stepWindow(here);
  return (
    <div className="upcoming" aria-label="Takımının yaklaşan basamakları">
      <div className="upcoming__title">Takımının yolu</div>
      <div className="upcoming__row">
        {items.map((n) => {
          const role = n < here ? 'back' : n === here ? 'now' : n === here + 1 ? 'next' : 'later';
          const kind = kindOf(n);
          return (
            <div key={n} className={`upcoming__item upcoming__item--${role}`}>
              <span className="upcoming__tag">{role === 'back' ? 'Önceki' : role === 'now' ? 'Bulunduğun' : role === 'next' ? 'Sıradaki' : 'Sonraki'}</span>
              <span className="upcoming__num">{kind === 'finish' ? '★' : n}</span>
              {kind === 'finish' ? <span className="mode-tag">Bitiş</span> : <ModeTag kind={kind} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Haritanın üstünde: hangi takımdaysan o takımın canlı basamağı ve sıradaki oyun. */
function MyProgress({ team, position }: { team: TeamId; position: number }) {
  const name = useTeamName(team);
  const nextStep = Math.min(Math.max(position, 1), BOARD_SIZE);
  const nextKind = kindOf(nextStep);
  return (
    <div className={`myprogress myprogress--${team.toLowerCase()}`} role="status">
      <div className="myprogress__where">
        {name}: {position === 0 ? 'Başlangıçtasın' : position >= BOARD_SIZE ? 'Bitiş basamağındasın!' : `${position}. basamaktasın`}
      </div>
      {position < BOARD_SIZE ? (
        <div className="myprogress__next">
          Sıradaki oyun: <strong>{nextKind === 'finish' ? 'Bitiş' : STEP_LABEL[nextKind]}</strong> ({nextStep}. basamak)
        </div>
      ) : null}
    </div>
  );
}

export function SummaryView() {
  const s = useGameStore((x) => x.lastSummary);
  const positions = useGameStore((x) => x.board.positions);
  const names = useGameStore((x) => x.teamNames);
  const myTeam = useGameStore((x) => x.players.find((p) => p.id === x.selfId)?.team ?? null);
  const mine: TeamId = myTeam ?? 'A';
  // Piyonla aynı hızda yürür; yazı ve yol şeridi piyonla birlikte canlı güncellenir.
  const startPos = s && s.team === mine ? s.newPosition - s.stepsAdvanced : positions[mine];
  const livePos = useSteppedValue(positions[mine], STEP_MS, MAX_WALK_MS, startPos);
  if (!s) return null;
  const other: TeamId = s.team === 'A' ? 'B' : 'A';
  const from = { ...positions, [s.team]: s.newPosition - s.stepsAdvanced };
  return (
    <Card title="Tur Bitti!" team={s.team}>
      <div className="stack">
        {myTeam ? <MyProgress team={myTeam} position={livePos} /> : null}
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <ModeTag kind={s.mode} />
          <strong>{summaryHeadline(s)}</strong>
        </div>
        {s.endedByClueLimit ? <span className="muted">15 ipucu hakkı bitti, tur erken sona erdi.</span> : null}
        <div className="stats">
          <Stat label="Bilinen" value={s.correct} tone="good" />
          {s.mode === 'anlatma' ? <Stat label="Yasaklı" value={s.forbiddenHits} tone={s.forbiddenHits ? 'bad' : undefined} /> : null}
          <Stat label="Pass" value={s.passesUsed} />
          <Stat label="Adım" value={`+${s.stepsAdvanced}`} tone={s.stepsAdvanced ? 'good' : undefined} />
        </div>
        <BoardView positions={positions} turnTeam={null} animateFrom={from} names={names} />
        <BoardLegendCompact />
        <TeamBar team={s.team} position={s.newPosition} gained={s.stepsAdvanced} />
        <TeamBar team={other} position={positions[other]} gained={0} />
        {myTeam ? <UpcomingStrip position={livePos} /> : null}
        <SummaryAck />
      </div>
    </Card>
  );
}

const CONFETTI = Array.from({ length: 28 }, (_, i) => i);

export function GameOverView() {
  const winner = useGameStore((x) => x.winner);
  const winnerName = useGameStore((x) => (x.winner ? x.teamNames[x.winner] : ''));
  const positions = useGameStore((x) => x.board.positions);
  const isHost = useIsHost();
  return (
    <div className={`gameover${winner ? ` gameover--${winner}` : ''}`}>
      {winner ? (
        <div className="confetti" aria-hidden>
          {CONFETTI.map((i) => (
            <span key={i} style={{ ['--i' as string]: i }} />
          ))}
        </div>
      ) : null}
      <Card title={winner ? `${winnerName} kazandı!` : 'Oyun bitti'} team={winner}>
        <div className="stack">
          <div className="gameover__trophy" aria-hidden>
            🏆
          </div>
          <TeamBar team="A" position={positions.A} gained={0} />
          <TeamBar team="B" position={positions.B} gained={0} />
          {isHost ? (
            <Button variant="primary" size="lg" block onClick={() => sendAction({ t: 'summary:continue' })}>
              Lobiye dön
            </Button>
          ) : (
            <span className="muted">Kurucu lobiye dönecek.</span>
          )}
        </div>
      </Card>
    </div>
  );
}
