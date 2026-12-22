import type { ReactNode } from 'react';
import type { GameMode, Role, RoundPublicState } from '@shared/types';
import { Badge, BigTimer, ModeTag, TimerBadge, teamTone } from '../../components/ui';
import { PassMeter, ScorePill } from '../../components/game/Meters';
import { sendAction } from '../../net/connection';
import { useIsHp, usePassLimit, usePlayerName } from '../../store/selectors';
import '../../components/game/game.css';

export const ROLE_LABEL: Record<Role, string> = { narrator: 'Anlatıcı', observer: 'Gözlemci', observerMate: 'Gözlemci Takımı', listener: 'Dinleyici' };

/** Harry Potter modunda rakibin adı "denetleyici"dir; oynamayan bütün takımlar izleyicidir. */
export const HP_ROLE_LABEL: Record<Role, string> = { narrator: 'Anlatıcı', observer: 'Denetleyici', observerMate: 'İzleyici', listener: 'Dinleyici' };

/** Dinleyici ekranındaki fiil: moda göre. */
export const VERB: Record<GameMode, string> = {
  anlatma: 'anlatıyor',
  cizme: 'çiziyor',
  kukla: 'kukla oluyor',
  onbes: 'anlatıyor',
};

/** Tüm tur ekranlarının ortak çerçevesi: rol, mod etiketi ve sayaç satırı; satır kaydırınca üstte kalır. */
export function RoundShell({ round, role, children, hideTimer = false }: { round: RoundPublicState; role: Role; children: ReactNode; hideTimer?: boolean }) {
  const isHp = useIsHp();
  return (
    <div className="round">
      <div className="round__role">
        <div className="round__tags">
          <Badge tone={teamTone(round.team)}>{(isHp ? HP_ROLE_LABEL : ROLE_LABEL)[role]}</Badge>
          <ModeTag kind={round.mode} />
          {isHp ? null : <span className="muted" style={{ fontSize: 13 }}>{round.step}. basamak</span>}
        </div>
        {hideTimer ? null : (
          <TimerBadge
            endsAt={round.endsAt}
            totalSec={round.durationSec}
            pausedLeftMs={round.pausedLeftMs}
            onToggle={role === 'observer' && round.endsAt !== null ? () => sendAction({ t: 'round:togglePause' }) : undefined}
          />
        )}
      </div>
      {children}
    </div>
  );
}

export function PassLine({ round }: { round: RoundPublicState }) {
  const limit = usePassLimit(round.mode);
  return (
    <span>
      Pass hakkı <PassMeter used={round.passesUsed} limit={limit} />
    </span>
  );
}

function BigStat({ label, value, size, low = false }: { label: string; value: number; size: 'third' | 'half'; low?: boolean }) {
  return (
    <div className={`big-stat big-stat--${size}${low ? ' big-stat--low' : ''}`}>
      <span className="big-stat__value" aria-live="polite">{value}</span>
      <span className="big-stat__label">{label}</span>
    </div>
  );
}

/**
 * Dinleyici (anlatan takımın diğer üyeleri): kocaman sayaç, altında tur sayıları.
 *  - Anlatma / Kukla: sayacın 1/3 boyutunda "bilinen kelime".
 *  - 15 Kelime: sayacın yarısı boyutunda "kalan kelime" ve "bilinen kelime".
 * Kart verisi bu istemciye hiç gelmez.
 */
export function ListenerBig({ round }: { round: RoundPublicState }) {
  const narrator = usePlayerName(round.narratorId);
  return (
    <div className="listener">
      <div className="listener__headline listener__headline--small">
        {narrator} {VERB[round.mode]}
        <span className="listener__dots" aria-hidden />
      </div>
      <BigTimer endsAt={round.endsAt} totalSec={round.durationSec} pausedLeftMs={round.pausedLeftMs} />
      {round.cluesLeft !== null ? (
        <div className="big-stats">
          <BigStat label="Kalan kelime" value={round.cluesLeft} size="half" low={round.cluesLeft <= 3} />
          <BigStat label="Bildiniz" value={round.correct} size="half" />
        </div>
      ) : (
        <BigStat label="Bildiniz" value={round.correct} size="third" />
      )}
    </div>
  );
}

/** Gözlemci'nin takımı için kompakt görünüm (küçük sayaç + skor). */
export function ListenerView({ round, children }: { round: RoundPublicState; children?: ReactNode }) {
  const narrator = usePlayerName(round.narratorId);
  const net = round.correct - round.forbiddenHits;
  return (
    <div className="listener">
      <div className="listener__headline">
        {narrator} {VERB[round.mode]}
        <span className="listener__dots" aria-hidden />
      </div>
      {children}
      {round.mode === 'anlatma' ? (
        <ScorePill label="Tur skoru" value={net} />
      ) : (
        <ScorePill label="Bilinen" value={round.correct} />
      )}
    </div>
  );
}
