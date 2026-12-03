import { memo } from 'react';
import { createPortal } from 'react-dom';
import { BOARD_STEPS, MODE_CONFIG } from '@shared/board';
import { BOARD_SIZE } from '@shared/constants';
import type { StepKind } from '@shared/types';
import { advance } from '@shared/board';
import { useGameStore } from '../../store/gameStore';
import './stepbar.css';

export const STEP_LABEL: Record<StepKind, string> = {
  anlatma: MODE_CONFIG.anlatma.label,
  cizme: MODE_CONFIG.cizme.label,
  kukla: MODE_CONFIG.kukla.label,
  onbes: MODE_CONFIG.onbes.label,
  karisik: 'Karışık',
};

/** Konumun etrafındaki basamaklar: bir geri, şu an, iki ileri (1..45 aralığında). */
export function stepWindow(position: number): number[] {
  return [position - 1, position, position + 1, position + 2].filter((n) => n >= 1 && n <= BOARD_SIZE);
}

export const kindOf = (step: number): StepKind | 'finish' => (step >= BOARD_SIZE ? 'finish' : BOARD_STEPS[step - 1]!);

/** Takımın şu an oynadığı basamak: konum + tur içi net skor + 1 (en fazla bitiş basamağı). */
export function liveStep(base: number, net: number): number {
  return Math.min(BOARD_SIZE, advance(base, net) + 1);
}

/** Şu anki basamak ve ondan sonraki 2 basamak. */
export function barSteps(step: number): number[] {
  return [step, step + 1, step + 2].filter((n) => n <= BOARD_SIZE);
}

const BAR_TAG = ['Şimdi', 'Sıradaki', 'Sonra'] as const;

/**
 * Dinleyici ekranının altındaki ince bar (4 oyun modunun hepsinde): takımın oynadığı basamak ve
 * sonraki 2 basamağın oyunu. Takım bir kelime bildikçe (bilinen − yasaklı) bir adım kayar, böylece
 * bildikleri takdirde hangi oyuna geçecekleri önceden görünür.
 */
export const StepBar = memo(function StepBar() {
  const step = useGameStore((s) => {
    const r = s.round;
    return r ? liveStep(s.board.positions[r.team], r.correct - r.forbiddenHits) : 1;
  });
  const items = barSteps(step);
  // Geçiş animasyonu olan atalarda `fixed` bozulmasın diye doğrudan body'ye çizilir.
  return createPortal(
    <div className="stepbar" role="status" aria-label={`Takım ${step}. basamakta`}>
      {items.map((n, i) => {
        const kind = kindOf(n);
        return (
          <span key={n} className={`stepbar__item stepbar__item--${i === 0 ? 'now' : 'ahead'}`}>
            <em>{BAR_TAG[i]}</em>
            <i className={`legend-dot legend-dot--${kind}`} />
            <b>{n}</b>
            {kind === 'finish' ? 'Bitiş' : STEP_LABEL[kind]}
          </span>
        );
      })}
    </div>,
    document.body,
  );
});
