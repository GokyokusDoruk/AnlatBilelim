/** Tur özeti ve oyun sonu ekranları. Süsleme sadece CSS'tir (canvas / rAF yok), sızıntı riski taşımaz. */
import { useEffect, useState } from 'react';
import { BOARD_STEPS } from '@shared/board';
import { BOARD_SIZE, SUMMARY_MIN_MS } from '@shared/constants';
import type { RoundSummary, TeamId } from '@shared/types';
import { BoardView } from '../components/board/Board';
import { Button, Card, ModeTag } from '../components/ui';
import { sendAction } from '../net/connection';
import { useGameStore } from '../store/gameStore';
import { useTeamName } from '../store/selectors';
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
  const connected = useGameStore((x) => x.players.filter((p) => p.connected).length);
  const isHost = useIsHost();
  const acked = selfId !== null && acks.includes(selfId);
  return (
    <div className="stack">
      <Button variant="primary" size="lg" block disabled={!ready || acked} onClick={() => sendAction({ t: 'summary:ack' })}>
        {acked ? 'Diğerleri bekleniyor…' : 'Tamam'}
      </Button>
      <span className="muted" style={{ textAlign: 'center' }}>
        Herkes Tamam deyince devam edilir ({acks.length}/{connected})
      </span>
      {isHost ? (
        <Button variant="ghost" onClick={() => sendAction({ t: 'summary:continue' })}>
          Beklemeden devam (kurucu)
        </Button>
      ) : null}
    </div>
  );
}

/** Oynayan takımın ilerleme sonrası konumu: bir geri, şu an, iki ileri (hangi modları oynayacakları). */
function UpcomingStrip({ position }: { position: number }) {
  const items = [position - 1, position, position + 1, position + 2].filter((n) => n >= 1 && n <= BOARD_SIZE);
  return (
    <div className="upcoming" aria-label="Takımının yaklaşan basamakları">
      <div className="upcoming__title">Takımının yolu</div>
      <div className="upcoming__row">
        {items.map((n) => {
          const role = n < position ? 'back' : n === position ? 'now' : n === position + 1 ? 'next' : 'later';
          return (
            <div key={n} className={`upcoming__item upcoming__item--${role}`}>
              <span className="upcoming__tag">{role === 'back' ? 'Geride' : role === 'now' ? 'Şu an' : role === 'next' ? 'Sıradaki' : 'Sonraki'}</span>
              <span className="upcoming__num">{n === BOARD_SIZE ? '★' : n}</span>
              {n === BOARD_SIZE ? <span className="mode-tag">Bitiş</span> : <ModeTag kind={BOARD_STEPS[n - 1]!} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SummaryView() {
  const s = useGameStore((x) => x.lastSummary);
  const positions = useGameStore((x) => x.board.positions);
  const names = useGameStore((x) => x.teamNames);
  const myTeam = useGameStore((x) => x.players.find((p) => p.id === x.selfId)?.team ?? null);
  if (!s) return null;
  const other: TeamId = s.team === 'A' ? 'B' : 'A';
  const from = { ...positions, [s.team]: s.newPosition - s.stepsAdvanced };
  return (
    <Card title="Tur Bitti!" team={s.team}>
      <div className="stack">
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
        <TeamBar team={s.team} position={s.newPosition} gained={s.stepsAdvanced} />
        <TeamBar team={other} position={positions[other]} gained={0} />
        {myTeam === s.team ? <UpcomingStrip position={s.newPosition} /> : null}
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
