/** Harry Potter modunun oyun ekranları: puan tablosu, tur öncesi, tur, tur raporu ve sıralama. */
import { HOUSE_NAMES } from '@shared/hp';
import type { TeamId, WordFate } from '@shared/types';
import { ActionButton } from '../../components/game/ActionButton';
import { Button, Card, ModeTag, teamTone } from '../../components/ui';
import { sendAction } from '../../net/connection';
import { useGameStore } from '../../store/gameStore';
import { useFocusMode, useHp, useMyRole, usePhase, usePlayerName, useRound, useSelf } from '../../store/selectors';
import { HP_ROLE_LABEL } from '../rounds/parts';
import { RoundScreen } from '../rounds/RoundScreen';
import { HOUSE_ICON, houseStyle } from './house';
import '../end.css';

export function HpGameView() {
  const phase = usePhase();
  const focus = useFocusMode();
  return (
    <>
      <MissingNote />
      <JoinHouse />
      {phase === 'pre_round' ? <PreRound /> : null}
      {phase === 'round' ? (
        <>
          <ResumeBar />
          <RoundScreen />
        </>
      ) : null}
      {phase === 'round_summary' ? <ReportView /> : null}
      {phase === 'game_over' ? <GameOver /> : null}
      {focus || phase === 'game_over' ? null : <ScoreBoard />}
    </>
  );
}

/** Kopan oyuncular; kurucu gerekirse onsuz devam edebilir. */
function MissingNote() {
  const missing = useHp()?.missing;
  const players = useGameStore((s) => s.players);
  const isHost = useSelf()?.isHost ?? false;
  if (!missing || missing.length === 0) return null;
  const list = players.filter((p) => missing.includes(p.id));
  return (
    <div className="notice" role="status">
      <div className="stack">
        <span>Geri bağlanması bekleniyor: {list.map((p) => p.name).join(', ')}</span>
        {isHost
          ? list.map((p) => (
              <Button key={p.id} size="sm" onClick={() => sendAction({ t: 'hp:excuse', playerId: p.id })}>
                {p.name} olmadan devam et
              </Button>
            ))
          : null}
      </div>
    </div>
  );
}

/** Oyun başladıktan sonra gelen oyuncu bir binaya dinleyici olarak katılır. */
function JoinHouse() {
  const hp = useHp();
  const self = useSelf();
  const phase = usePhase();
  if (!hp || !self || self.team !== null || phase === 'game_over') return null;
  return (
    <Card title="Hangi binaya katılıyorsun?">
      <div className="stack">
        {hp.teams.map((t) => (
          <Button key={t} variant={teamTone(t)} block onClick={() => sendAction({ t: 'lobby:setTeam', team: t })}>
            {HOUSE_ICON[t]} {HOUSE_NAMES[t]}
          </Button>
        ))}
        <span className="muted">Oyun başladığı için bu oyunda yalnızca dinleyici olursun.</span>
      </div>
    </Card>
  );
}

function ScoreRow({ team, rank, points, turn }: { team: TeamId; rank?: number; points: number; turn?: boolean }) {
  return (
    <div className={`hp-score__row${turn ? ' hp-score__row--turn' : ''}`} style={houseStyle(team)}>
      <strong>{rank ?? HOUSE_ICON[team]}</strong>
      <strong>
        {rank ? `${HOUSE_ICON[team]} ` : ''}
        {HOUSE_NAMES[team]}
      </strong>
      <span className="hp-score__points">{points}</span>
    </div>
  );
}

function ScoreBoard() {
  const hp = useHp();
  const turnTeam = useGameStore((s) => s.turnTeam);
  if (!hp) return null;
  return (
    <Card title={hp.tieBreak ? 'Puanlar · Eşitlik bozma turu' : `Puanlar · Tur ${hp.turnNo} / ${hp.totalTurns}`}>
      <div className="hp-score">
        {[...hp.teams]
          .sort((a, b) => hp.scores[b] - hp.scores[a])
          .map((t) => (
            <ScoreRow key={t} team={t} points={hp.scores[t]} turn={t === turnTeam} />
          ))}
      </div>
    </Card>
  );
}

function PreRound() {
  const round = useRound();
  const role = useMyRole();
  const teamless = useSelf()?.team === null;
  const blocked = (useHp()?.missing.length ?? 0) > 0;
  const narrator = usePlayerName(round?.narratorId);
  const observer = usePlayerName(round?.observerId);
  if (!round || !role) return null;
  return (
    <>
      <Card team={round.team} title={teamless ? 'Sıradaki tur' : `Rolün: ${HP_ROLE_LABEL[role]}`}>
        <div className="stack">
          <div className="row">
            <strong>
              {HOUSE_ICON[round.team]} {HOUSE_NAMES[round.team]}
            </strong>
            <ModeTag kind={round.mode} />
          </div>
          <span>
            Anlatıcı: <strong>{narrator}</strong>
          </span>
          <span>
            Denetleyici: <strong>{observer}</strong>
          </span>
        </div>
      </Card>
      {role === 'observer' ? (
        <Button variant="primary" size="lg" block disabled={blocked} onClick={() => sendAction({ t: 'round:start' })}>
          Turu Başlat
        </Button>
      ) : (
        <p className="muted" style={{ textAlign: 'center' }}>
          {observer} turu başlatacak.
        </p>
      )}
    </>
  );
}

/** Süre durmuşken denetleyiciye belirgin bir devam düğmesi. */
function ResumeBar() {
  const round = useRound();
  const role = useMyRole();
  const blocked = (useHp()?.missing.length ?? 0) > 0;
  if (!round || round.pausedLeftMs === null || role !== 'observer') return null;
  return (
    <Button variant="success" size="lg" block disabled={blocked} onClick={() => sendAction({ t: 'round:togglePause' })}>
      {blocked ? 'Oyuncu bekleniyor' : 'Süreyi devam ettir'}
    </Button>
  );
}

const FATES: readonly { fate: WordFate; label: string; color: string }[] = [
  { fate: 'correct', label: '✓ Bilinen', color: 'var(--success)' },
  { fate: 'forbidden', label: '✗ Yasaklı', color: 'var(--danger)' },
  { fate: 'pass', label: '→ Pas', color: 'var(--warning)' },
  { fate: 'cancel', label: '⊘ İptal', color: 'var(--text-dim)' },
  { fate: 'left', label: '– Süre bitti', color: 'var(--text-dim)' },
];

function ReportView() {
  const round = useRound();
  const report = useHp()?.report;
  const role = useMyRole();
  const narrator = usePlayerName(round?.narratorId);
  const observer = usePlayerName(round?.observerId);
  if (!round || !report) return null;
  const isObserver = role === 'observer';
  const setScore = (score: number) => sendAction({ t: 'hp:setScore', score });
  return (
    <Card team={round.team} title={`${HOUSE_ICON[round.team]} ${HOUSE_NAMES[round.team]} · Tur raporu`}>
      <div className="stack">
        <div className="row">
          <ModeTag kind={round.mode} />
          <span>
            Anlatan: <strong>{narrator}</strong>
          </span>
        </div>
        {FATES.map(({ fate, label, color }) => {
          const words = report.entries.filter((x) => x.fate === fate);
          if (words.length === 0) return null;
          return (
            <div key={fate} className="hp-fate" style={{ ['--fate' as string]: color }}>
              <span className="hp-fate__title">
                {label} ({words.length})
              </span>
              <div className="hp-fate__words">
                {words.map((w, i) => (
                  <span key={i} className="hp-word">
                    {w.word}
                  </span>
                ))}
              </div>
            </div>
          );
        })}

        <div className="hp-final">
          <strong>{report.confirmed ? 'Onaylanan puan' : isObserver ? 'Puanı kontrol et ve onayla' : `${observer} puanı kontrol ediyor`}</strong>
          <div className="hp-final__row">
            {isObserver ? (
              <Button aria-label="Puanı azalt" disabled={report.score <= 0} onClick={() => setScore(report.score - 1)}>
                −
              </Button>
            ) : null}
            <span className="hp-final__value" aria-live="polite">
              {report.score}
            </span>
            {isObserver ? (
              <Button aria-label="Puanı artır" disabled={report.score >= report.entries.length} onClick={() => setScore(report.score + 1)}>
                +
              </Button>
            ) : null}
          </div>
          {report.score !== report.computed ? <span className="muted">İşaretlerden hesaplanan: {report.computed}</span> : null}
          {isObserver && !report.confirmed ? (
            <ActionButton variant="success" size="lg" block onClick={() => sendAction({ t: 'hp:confirm' })}>
              Puanı Onayla
            </ActionButton>
          ) : null}
        </div>
        {report.confirmed ? <AckBar /> : null}
      </div>
    </Card>
  );
}

function AckBar() {
  const self = useSelf();
  const acks = useGameStore((s) => s.summaryAcks);
  const players = useGameStore((s) => s.players);
  const excused = useHp()?.excused ?? [];
  const waiting = players.filter((p) => p.team !== null && !excused.includes(p.id) && !acks.includes(p.id));
  if (!self || self.team === null) return null;
  const done = acks.includes(self.id);
  return (
    <>
      <Button variant="primary" size="lg" block disabled={done} onClick={() => sendAction({ t: 'summary:ack' })}>
        {done ? 'Diğerleri bekleniyor…' : 'Tamam'}
      </Button>
      <span className="muted" style={{ textAlign: 'center' }}>
        Bekleniyor: {waiting.map((p) => p.name).join(', ')}
      </span>
    </>
  );
}

function GameOver() {
  const hp = useHp();
  const winner = useGameStore((s) => s.winner);
  const isHost = useSelf()?.isHost ?? false;
  if (!hp) return null;
  const order = [...hp.teams].sort((a, b) => hp.scores[b] - hp.scores[a]);
  const rankOf = (t: TeamId) => 1 + order.filter((x) => hp.scores[x] > hp.scores[t]).length;
  return (
    <Card team={winner} title={winner ? `${HOUSE_NAMES[winner]} kazandı!` : 'Oyun berabere bitti'}>
      <div className="stack">
        <div className="gameover__trophy" aria-hidden>
          {winner ? HOUSE_ICON[winner] : '🏆'}
        </div>
        <div className="hp-score">
          {order.map((t) => (
            <ScoreRow key={t} team={t} rank={rankOf(t)} points={hp.scores[t]} />
          ))}
        </div>
        {isHost ? (
          <Button variant="primary" size="lg" block onClick={() => sendAction({ t: 'summary:continue' })}>
            Lobiye dön
          </Button>
        ) : (
          <span className="muted">Kurucu lobiye dönecek.</span>
        )}
      </div>
    </Card>
  );
}
