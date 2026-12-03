import { memo } from 'react';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import { cx } from './cx';

/**
 * Dinleyici ekranındaki kocaman geri sayım. Sunucu saatine göre akar; her oyuncuda aynı anda sıfırlanır.
 * Kendi state'ini tutar: saniyede yalnızca bu bileşen render olur.
 */
export const BigTimer = memo(function BigTimer({ endsAt, totalSec }: { endsAt: number | null; totalSec: number }) {
  const left = useServerCountdown(endsAt);
  const shown = left ?? totalSec;
  const mm = Math.floor(shown / 60);
  const ss = String(shown % 60).padStart(2, '0');
  return (
    <div
      className={cx('big-timer', left !== null && left <= 10 && 'big-timer--critical', left !== null && left > 10 && left <= 20 && 'big-timer--warn')}
      role="timer"
      aria-live="off"
    >
      {mm}:{ss}
    </div>
  );
});
