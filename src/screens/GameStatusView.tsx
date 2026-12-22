/** Oyun fazına göre ekran seçici: çark, tur öncesi, tur, özet, oyun sonu. */
import { BOARD_SIZE } from '@shared/constants';
import type { Role } from '@shared/types';
import { Badge, Button, Card, ModeTag } from '../components/ui';
import { ModeRoulette } from '../components/roulette/ModeRoulette';
import { GameOverView, SummaryView } from './EndScreens';
import { HpGameView } from './hp/HpGameView';
import { RoundScreen } from './rounds/RoundScreen';
import { useShallow } from 'zustand/react/shallow';
import { sendAction, serverNow } from '../net/connection';
import { useGameStore } from '../store/gameStore';
import { useFocusMode, useIsHp, useMyRole, usePlayerName, usePhase, useRound } from '../store/selectors';

const ROLE_LABEL: Record<Role, string> = { narrator: 'Anlatıcı', observer: 'Gözlemci', observerMate: 'Gözlemci Takımı', listener: 'Dinleyici' };

export function GameStatusView() {
  const phase = usePhase();
  const focus = useFocusMode();
  if (useIsHp()) return <HpGameView />;
  return (
    <>
      <DisconnectNote />
      {focus || phase === 'round_summary' ? null : <ScoreBar />}
      <div className="phase-enter" key={phase}>
        {phase === 'roulette' ? <RouletteInfo /> : null}
        {phase === 'pre_round' ? <PreRound /> : null}
        {phase === 'round' ? <RoundScreen /> : null}
        {phase === 'round_summary' ? <SummaryView /> : null}
        {phase === 'waiting' ? <WaitingView /> : null}
        {phase === 'game_over' ? <GameOverView /> : null}
      </div>
    </>
  );
}

function ScoreBar() {
  const positions = useGameStore((s) => s.board.positions);
  const turnTeam = useGameStore((s) => s.turnTeam);
  const names = useGameStore((s) => s.teamNames);
  return (
    <div className="teams">
      {(['A', 'B'] as const).map((t) => (
        <Card key={t} team={t}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{names[t]}</strong>
            {turnTeam === t ? <Badge tone={t === 'A' ? 'team-a' : 'team-b'}>Sırada</Badge> : null}
          </div>
          <div style={{ fontSize: 28, fontFamily: 'var(--font-display)', fontWeight: 800 }}>
            {positions[t]} / {BOARD_SIZE}
          </div>
        </Card>
      ))}
    </div>
  );
}

function RoleLine() {
  const round = useRound();
  const role = useMyRole();
  const narrator = usePlayerName(round?.narratorId);
  const observer = usePlayerName(round?.observerId);
  if (!round || !role) return null;
  return (
    <Card title={`Rolün: ${ROLE_LABEL[role]}`}>
      <div className="stack">
        <div className="row">
          <ModeTag kind={round.mode} />
          <span className="muted">{round.step}. basamak</span>
        </div>
        <span>Anlatıcı: <strong>{narrator}</strong></span>
        <span>Gözlemci: <strong>{observer}</strong></span>
      </div>
    </Card>
  );
}

function RouletteInfo() {
  const roulette = useGameStore((s) => s.roulette);
  const turnTeam = useGameStore((s) => s.turnTeam);
  const teamNames = useGameStore((s) => s.teamNames);
  if (!roulette) return null;
  return (
    <Card title="Karışık basamak: mod çarkı">
      <ModeRoulette result={roulette.result} startedAt={roulette.startedAt} seed={roulette.seed} now={serverNow} team={turnTeam} teamName={teamNames[turnTeam]} />
    </Card>
  );
}

function PreRound() {
  const role = useMyRole();
  return (
    <>
      <RoleLine />
      {role === 'observer' ? (
        <Button variant="primary" size="lg" block onClick={() => sendAction({ t: 'round:start' })}>
          Tur Başlat
        </Button>
      ) : (
        <p className="muted" style={{ textAlign: 'center' }}>Gözlemcinin turu başlatması bekleniyor.</p>
      )}
    </>
  );
}

/** Oyun sürerken bağlantısı kopanları gösterir; dönünce kaldıkları yerden devam ederler. */
function DisconnectNote() {
  const names = useGameStore(useShallow((s) => s.players.filter((p) => !p.connected && p.team !== null).map((p) => p.name)));
  const phase = usePhase();
  if (names.length === 0 || phase === 'waiting') return null;
  return (
    <div className="notice" role="status">
      Bağlantısı kopan: {names.join(', ')}. Oyun devam ediyor, dönünce kaldığı yerden katılır.
    </div>
  );
}

function WaitingView() {
  const names = useGameStore(useShallow((s) => s.players.filter((p) => !p.connected && p.team !== null).map((p) => p.name)));
  const isHost = useGameStore((s) => s.players.find((p) => p.id === s.selfId)?.isHost ?? false);
  return (
    <Card title="Oyuncu bekleniyor">
      <div className="stack">
        <span>Bir takımda bağlı oyuncu kalmadı{names.length ? `: ${names.join(', ')}` : ''}.</span>
        <span className="muted">Kopan oyuncular geri dönünce oyun kaldığı yerden devam eder. Skorlar korunuyor.</span>
        {isHost ? (
          <Button variant="ghost" onClick={() => sendAction({ t: 'summary:continue' })}>
            Beklemeden lobiye dön (kurucu)
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
