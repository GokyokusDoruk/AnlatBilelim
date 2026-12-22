import { useIsHp, useMyRole, useRound } from '../../store/selectors';
import { StepBar } from '../../components/game/StepBar';
import { AnlatmaRound } from './AnlatmaRound';
import { TripleRound } from './TripleRound';

/** Aktif tur: moda ve role göre ilgili ekranı seçer. */
export function RoundScreen() {
  const round = useRound();
  const role = useMyRole();
  const isHp = useIsHp();
  if (!round || !role) return null;
  const screen = round.mode === 'anlatma' ? <AnlatmaRound round={round} role={role} /> : <TripleRound round={round} role={role} />;
  return (
    <div style={role === 'listener' && !isHp ? { paddingBottom: 50 } : undefined}>
      {screen}
      {role === 'listener' && !isHp ? <StepBar /> : null}
    </div>
  );
}
