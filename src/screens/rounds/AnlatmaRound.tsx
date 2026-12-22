import { canPass, passCost, passesLeft } from '@shared/board';
import type { Role, RoundPublicState, TabuCard } from '@shared/types';
import { ActionButton } from '../../components/game/ActionButton';
import { ScorePill } from '../../components/game/Meters';
import { TabuCardView } from '../../components/game/WordCard';
import { Spinner } from '../../components/ui';
import { sendAction } from '../../net/connection';
import { useGameStore } from '../../store/gameStore';
import { useIsHp, usePassLimit } from '../../store/selectors';
import { ListenerBig, ListenerView, PassLine, RoundShell } from './parts';

/** Anlatma modu (60 sn): 1 kelime + 6 yasaklı. */
export function AnlatmaRound({ round, role }: { round: RoundPublicState; role: Role }) {
  const card = useGameStore((s) => (s.privateData?.card?.kind === 'tabu' ? s.privateData.card : null));

  if (role === 'listener') {
    return (
      <RoundShell round={round} role={role} hideTimer>
        <ListenerBig round={round} />
      </RoundShell>
    );
  }
  // Gözlemci'nin takım arkadaşı: Dinleyici ekranı + salt okunur Gözlemci ekranı (butonlar kapalı).
  if (role === 'observerMate') {
    return (
      <RoundShell round={round} role={role}>
        <ListenerView round={round} />
        {card ? <TabuCardView card={card} /> : <Spinner label="Kart yükleniyor" />}
        <ObserverControls round={round} card={card} readOnly />
      </RoundShell>
    );
  }
  return (
    <RoundShell round={round} role={role}>
      {card ? (
        <TabuCardView card={card} onToggle={role === 'observer' ? () => sendAction({ t: 'round:forbidden' }) : undefined} />
      ) : <Spinner label="Kart yükleniyor" />}
      {role === 'narrator' ? <NarratorControls round={round} card={card} /> : <ObserverControls round={round} card={card} />}
    </RoundShell>
  );
}

function NarratorControls({ round, card }: { round: RoundPublicState; card: TabuCard | null }) {
  const limit = usePassLimit(round.mode);
  const left = passesLeft(limit, round.passesUsed);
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
        {card ? <span className="muted" style={{ fontSize: 13 }}>Pass maliyeti: {passCost(card)}</span> : null}
      </div>
    </div>
  );
}

/** `readOnly`: Gözlemci'nin takım arkadaşı butonları görür ama basamaz (skor zaten Dinleyici bölümünde). */
function ObserverControls({ round, card, readOnly = false }: { round: RoundPublicState; card: TabuCard | null; readOnly?: boolean }) {
  // Harry Potter modunda izleyenler paneli görür, düğmeleri hiç görmez.
  if (useIsHp() && readOnly) return <PassLine round={round} />;
  return (
    <>
      <div className="round__actions round__actions--two">
        <ActionButton variant="success" size="lg" disabled={readOnly} onClick={() => sendAction({ t: 'round:correct' })}>
          Doğru Bilindi (+1)
        </ActionButton>
        <ActionButton variant="danger" size="lg" disabled={readOnly} onClick={() => sendAction({ t: 'round:forbidden' })}>
          Yasaklı Kelime (−1)
        </ActionButton>
      </div>
      <ActionButton variant="default" disabled={readOnly || !card} onClick={() => sendAction({ t: 'round:cancel' })}>
        İptal (kelimede sorun var, geç)
      </ActionButton>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        {readOnly ? <span className="muted" style={{ fontSize: 13 }}>Butonları yalnızca Gözlemci kullanır</span> : <ScorePill label="Tur skoru" value={round.correct - round.forbiddenHits} />}
        <PassLine round={round} />
      </div>
    </>
  );
}
