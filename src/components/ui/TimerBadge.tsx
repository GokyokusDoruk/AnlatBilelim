import { memo } from 'react';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import { cx } from './cx';

interface Props {
  endsAt: number | null;
  totalSec: number;
  /** Süre durdurulduysa kalan ms (sayaç donar). */
  pausedLeftMs?: number | null;
  /** Verilirse saat tıklanabilir olur (Gözlemci: durdur / devam ettir). */
  onToggle?: () => void;
}

/**
 * Tur satırının sağındaki geri sayım. Kendi state'ini tutar; saniyede bir yalnızca
 * bu küçük bileşen render olur, ekranın geri kalanı etkilenmez.
 * Gözlemci için tıklanabilir: süreyi durdurur / devam ettirir.
 */
export const TimerBadge = memo(function TimerBadge({ endsAt, totalSec, pausedLeftMs = null, onToggle }: Props) {
  const paused = pausedLeftMs != null;
  const left = useServerCountdown(paused ? null : endsAt);
  const shown = paused ? Math.ceil(pausedLeftMs / 1000) : (left ?? totalSec);
  const mm = Math.floor(shown / 60);
  const ss = String(shown % 60).padStart(2, '0');
  const className = cx(
    'timer',
    !paused && left !== null && left <= 10 && 'timer--critical',
    !paused && left !== null && left > 10 && left <= 20 && 'timer--warn',
    paused && 'timer--paused',
    onToggle && 'timer--button',
  );
  const label = paused ? '⏸' : null;
  if (onToggle) {
    return (
      <button type="button" className={className} onClick={onToggle} aria-label={paused ? 'Süreyi devam ettir' : 'Süreyi durdur'} title={paused ? 'Devam ettir' : 'Durdur'}>
        {label} {mm}:{ss}
      </button>
    );
  }
  return (
    <div className={className} role="timer" aria-live="off">
      {label} {mm}:{ss}
    </div>
  );
});
