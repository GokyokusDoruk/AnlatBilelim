import { memo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BOARD_STEPS, MODE_CONFIG } from '@shared/board';
import { BOARD_SIZE } from '@shared/constants';
import type { StepKind } from '@shared/types';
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
 * Takımın şu an oynadığı basamak: konum + tur içi net skor (piyon bulunduğu basamağın modunu oynar; başlangıçta 1. basamak). Bilinen kelime ileri, yasaklı kelime
 * geri götürür; 1..45 aralığında kalır. (Turun sonunda net negatifse oyundaki konum geri gitmez.)
 */
export function liveStep(base: number, net: number): number {
  return Math.max(1, Math.min(BOARD_SIZE, base + net));
}

/** Bir önceki, şu anki ve sonraki 2 basamak (1..45 aralığında). */
export function barSteps(step: number): number[] {
  return [step - 1, step, step + 1, step + 2].filter((n) => n >= 1 && n <= BOARD_SIZE);
}

/**
 * Dinleyici ekranının altındaki ince bar (4 oyun modunun hepsinde). Takım kelime bildikçe bir adım
 * ileri, yasaklı kelimede bir adım geri kayar; panel canlı güncellenir ve kayma yönü renkle belirtilir.
 */
export const StepBar = memo(function StepBar() {
  const step = useGameStore((s) => {
    const r = s.round;
    return r ? liveStep(s.board.positions[r.team], r.correct - r.forbiddenHits) : 1;
  });
  const prev = useRef(step);
  const dir = step > prev.current ? 'up' : step < prev.current ? 'down' : 'none';
  useEffect(() => {
    prev.current = step;
  }, [step]);
  const items = barSteps(step);
  // Geçiş animasyonu olan atalarda `fixed` bozulmasın diye doğrudan body'ye çizilir.
  return createPortal(
    <div className={`stepbar stepbar--${dir}`} role="status" aria-label={`Takım ${step}. basamakta`}>
      {items.map((n) => {
        const kind = kindOf(n);
        const role = n < step ? 'back' : n === step ? 'now' : 'ahead';
        const caption = role === 'back' ? 'Önceki' : role === 'now' ? 'Şu an' : n === step + 1 ? 'Sonraki' : 'Sonraki+1';
        return (
          <span key={`${n}-${role}`} className={`stepbar__item stepbar__item--${role}`}>
            <small className="stepbar__cap">{caption}</small>
            <span className="stepbar__top">
              <i className={`legend-dot legend-dot--${kind}`} />
              <b>{n}</b>
              <span className="stepbar__mode">{kind === 'finish' ? 'Bitiş' : STEP_LABEL[kind]}</span>
            </span>
          </span>
        );
      })}
    </div>,
    document.body,
  );
});
