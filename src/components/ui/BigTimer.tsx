import { memo } from 'react';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import { cx } from './cx';

/**
 * Dinleyici ekranındaki kocaman geri sayım. Sunucu saatine göre akar; her oyuncuda aynı anda sıfırlanır.
 * Kendi state'ini tutar: saniyede yalnızca bu bileşen render olur. Süre durdurulduysa donar.
 */
export const BigTimer = memo(function BigTimer({ endsAt, totalSec, pausedLeftMs = null }: { endsAt: number | null; totalSec: number; pausedLeftMs?: number | null }) {
  const paused = pausedLeftMs != null;
  const left = useServerCountdown(paused ? null : endsAt);
  const shown = paused ? Math.ceil(pausedLeftMs / 1000) : (left ?? totalSec);
  const mm = Math.floor(shown / 60);
  const ss = String(shown % 60).padStart(2, '0');
  return (
    <div
      className={cx('big-timer', !paused && left !== null && left <= 10 && 'big-timer--critical', !paused && left !== null && left > 10 && left <= 20 && 'big-timer--warn', paused && 'big-timer--paused')}
      role="timer"
      aria-live="off"
    >
      {mm}:{ss}
      {paused ? <span className="big-timer__pause">⏸ Süre durduruldu</span> : null}
    </div>
  );
});
