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

/**
 * Dinleyici ekranının altındaki ince bar: takımın şu anki basamağı ve çevresi. Takım bildikçe
 * (bilinen − yasaklı) canlı olarak ilerler; böylece sıradaki oyunlar önceden görülür.
 */
export const StepBar = memo(function StepBar() {
  const position = useGameStore((s) => {
    const r = s.round;
    if (!r) return 0;
    return advance(s.board.positions[r.team], r.correct - r.forbiddenHits);
  });
  const items = stepWindow(position);
  // Geçiş animasyonu olan atalarda `fixed` bozulmasın diye doğrudan body'ye çizilir.
  return createPortal(
    <div className="stepbar" role="status" aria-label={`Takım ${position}. basamakta`}>
      {position === 0 ? <span className="stepbar__item stepbar__item--now">Başlangıç</span> : null}
      {items.map((n) => {
        const kind = kindOf(n);
        const role = n < position ? 'back' : n === position ? 'now' : 'ahead';
        return (
          <span key={n} className={`stepbar__item stepbar__item--${role}`}>
            <i className={`legend-dot legend-dot--${kind === 'finish' ? 'finish' : kind}`} />
            <b>{n}</b>
            {kind === 'finish' ? 'Bitiş' : STEP_LABEL[kind]}
          </span>
        );
      })}
    </div>,
    document.body,
  );
});
