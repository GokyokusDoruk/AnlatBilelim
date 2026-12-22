import { canPass, MODE_CONFIG, passCost, passesLeft } from '@shared/board';
import type { Role, RoundPublicState, TripleCard } from '@shared/types';
import { ActionButton } from '../../components/game/ActionButton';
import { ClueCounter, ScorePill } from '../../components/game/Meters';
import { TripleCardView } from '../../components/game/WordCard';
import { Spinner } from '../../components/ui';
import { sendAction } from '../../net/connection';
import { useGameStore } from '../../store/gameStore';
import { useIsHp, usePassLimit } from '../../store/selectors';
import { ListenerDraw } from '../../components/draw/ListenerDraw';
import { NarratorDraw } from '../../components/draw/NarratorDraw';
import { ListenerBig, ListenerView, PassLine, RoundShell } from './parts';

const CLUE_TOTAL = MODE_CONFIG.onbes.clueLimit ?? 15;

/**
 * 3 kelimelik kart modları (Çizme, Kukla, 15 Kelime). Kart, tik ve pass mantığı ortaktır;
 * Çizme tuvali (Task 6) ve Kukla sahnesi (Task 7) Anlatıcı/Dinleyici ekranına bu çerçeveden eklenir.
 */
export function TripleRound({ round, role }: { round: RoundPublicState; role: Role }) {
  const card = useGameStore((s) => (s.privateData?.card?.kind === 'triple' ? s.privateData.card : null));
  const isClueMode = round.cluesLeft !== null;
  const isHp = useIsHp();
  const stage = round.mode === 'cizme' ? <ListenerDraw /> : null;

  // Dinleyici: Çizme'de yalnızca çizim ekranı; diğerlerinde kocaman sayaç + sayılar.
  if (role === 'listener') {
    if (round.mode === 'cizme') {
      return (
        <RoundShell round={round} role={role}>
          <ListenerDraw />
        </RoundShell>
      );
    }
    return (
      <RoundShell round={round} role={role} hideTimer>
        <ListenerBig round={round} />
      </RoundShell>
    );
  }

  // Gözlemci'nin takım arkadaşı: Dinleyici ekranı (tuval dahil) + salt okunur Gözlemci ekranı.
  if (role === 'observerMate') {
    return (
      <RoundShell round={round} role={role}>
        <ListenerView round={round}>
          {isClueMode ? <ClueCounter left={round.cluesLeft!} total={CLUE_TOTAL} /> : null}
          {stage}
        </ListenerView>
        {card ? <TripleCardView card={card} /> : <Spinner label="Kart yükleniyor" />}
        <ObserverControls round={round} isClueMode={isClueMode} readOnly />
      </RoundShell>
    );
  }

  // Çizme modunda Anlatıcı kelimeler + tuval görür; Gözlemci yalnızca 3 kelimelik kartı.
  if (round.mode === 'cizme' && role === 'narrator') {
    return (
      <RoundShell round={round} role={role}>
        {card ? <NarratorDraw round={round} card={card} /> : <Spinner label="Kart yükleniyor" />}
      </RoundShell>
    );
  }

  return (
    <RoundShell round={round} role={role}>
      {isClueMode ? <ClueCounter left={round.cluesLeft!} total={CLUE_TOTAL} /> : null}
      {card ? (
        <TripleCardView
          card={card}
          onTick={role === 'observer' ? (index) => sendAction({ t: 'round:correct', index }) : undefined}
          onCancel={role === 'observer' ? (index) => sendAction({ t: 'round:cancel', index }) : undefined}
        />
      ) : (
        <Spinner label="Kart yükleniyor" />
      )}
      {role === 'narrator' ? <NarratorControls round={round} card={card} /> : <ObserverControls round={round} isClueMode={isClueMode} />}
      {/* Harry Potter modunda denetleyici çizimi de görür. */}
      {isHp && role === 'observer' ? stage : null}
    </RoundShell>
  );
}

function NarratorControls({ round, card }: { round: RoundPublicState; card: TripleCard | null }) {
  const limit = usePassLimit(round.mode);
  const left = passesLeft(limit, round.passesUsed);
  const cost = card ? passCost(card) : 0;
  return (
    <div className="round__actions">
      <ActionButton
        variant="primary"
        size="lg"
        block
        disabled={!canPass(limit, round.passesUsed, card)}
        onClick={() => sendAction({ t: 'round:pass' })}
      >
        Pass ({left} hak kaldı)
      </ActionButton>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <PassLine round={round} />
        {card ? (
          <span className="muted" style={{ fontSize: 13 }}>
            Pass {cost} hak düşer{left < cost ? ' (yetmiyor)' : ''}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** `readOnly`: Gözlemci'nin takım arkadaşı butonu görür ama basamaz (skor zaten Dinleyici bölümünde). */
function ObserverControls({ round, isClueMode, readOnly = false }: { round: RoundPublicState; isClueMode: boolean; readOnly?: boolean }) {
  if (useIsHp() && readOnly) return <PassLine round={round} />;
  return (
    <>
      {isClueMode ? (
        <>
          {round.cluesLeft === 0 ? (
            <ActionButton variant="primary" size="lg" block disabled={readOnly} onClick={() => sendAction({ t: 'round:finish' })}>
              Turu Bitir
            </ActionButton>
          ) : (
            <ActionButton variant="danger" size="lg" block disabled={readOnly} onClick={() => sendAction({ t: 'round:clueUsed' })}>
              Kelime Kullanıldı (−1)
            </ActionButton>
          )}
          <ActionButton
            variant="ghost"
            size="md"
            block
            disabled={readOnly || (round.cluesLeft ?? 0) >= CLUE_TOTAL}
            onClick={() => sendAction({ t: 'round:clueRefund' })}
          >
            Kelime İade Edildi (+1)
          </ActionButton>
        </>
      ) : null}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {readOnly ? <span className="muted" style={{ fontSize: 13 }}>Tikleri ve butonu yalnızca Gözlemci kullanır</span> : <ScorePill label="Bilinen" value={round.correct} />}
        <PassLine round={round} />
      </div>
    </>
  );
}
