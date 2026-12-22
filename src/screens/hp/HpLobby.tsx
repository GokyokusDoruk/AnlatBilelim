/** Harry Potter lobisi: dört sabit bina, seviye ve takım adı ayarı yok. */
import { MIN_PLAYERS_PER_TEAM } from '@shared/constants';
import { HOUSE_NAMES, lapsFor } from '@shared/hp';
import { TEAM_IDS, type Player, type TeamId } from '@shared/types';
import { Button, Card, PlayerChip, teamTone } from '../../components/ui';
import { sendAction } from '../../net/connection';
import { useGameStore } from '../../store/gameStore';
import { useSelf, useTeamPlayers } from '../../store/selectors';
import { HOUSE_ICON } from './house';

export function HpLobby() {
  const unassigned = useTeamPlayers(null);
  return (
    <>
      <div className="teams">
        {TEAM_IDS.map((t) => (
          <HouseCard key={t} team={t} />
        ))}
      </div>
      {unassigned.length > 0 ? (
        <Card title="Bina seçmeyenler">
          <PlayerList players={unassigned} />
        </Card>
      ) : null}
      <ReadyCard />
    </>
  );
}

function HouseCard({ team }: { team: TeamId }) {
  const players = useTeamPlayers(team);
  const mine = useSelf()?.team === team;
  return (
    <Card team={team} title={`${HOUSE_ICON[team]} ${HOUSE_NAMES[team]} (${players.length})`}>
      <div className="stack">
        {players.length === 0 ? <span className="muted">Henüz kimse yok</span> : <PlayerList players={players} />}
        {mine ? null : (
          <Button variant={teamTone(team)} block onClick={() => sendAction({ t: 'lobby:setTeam', team })}>
            Bu binaya geç
          </Button>
        )}
      </div>
    </Card>
  );
}

function PlayerList({ players }: { players: Player[] }) {
  const self = useSelf();
  return (
    <div className="stack">
      {players.map((p) => (
        <div key={p.id} className="stack" style={{ gap: 4 }}>
          <PlayerChip player={p} isSelf={p.id === self?.id} compact={players.length > 4} />
          {self?.isHost && !p.connected ? (
            <Button size="sm" variant="ghost" onClick={() => sendAction({ t: 'hp:kick', playerId: p.id })}>
              {p.name} oyuncusunu çıkar
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ReadyCard() {
  const self = useSelf();
  const players = useGameStore((s) => s.players);
  const ready = self?.ready ?? false;
  return (
    <Card>
      <div className="stack">
        <Button
          variant={ready ? 'default' : 'success'}
          size="lg"
          block
          disabled={!self || self.team === null}
          onClick={() => sendAction({ t: 'lobby:setReady', ready: !ready })}
        >
          {ready ? 'Hazır değilim' : 'Hazırım'}
        </Button>
        <span className="muted">{lobbyHint(players)}</span>
      </div>
    </Card>
  );
}

/** Oyunun neden başlamadığını (ya da kaç tur süreceğini) söyler; kararı sunucu verir. */
function lobbyHint(players: readonly Player[]): string {
  const names = (list: readonly Player[]) => list.map((p) => p.name).join(', ');
  const teamless = players.filter((p) => p.team === null);
  if (teamless.length > 0) return `Bina seçmesi beklenenler: ${names(teamless)}`;
  const houses = TEAM_IDS.map((t) => ({ t, n: players.filter((p) => p.team === t).length })).filter((h) => h.n > 0);
  if (houses.length < 2) return 'En az iki binada oyuncu olmalı.';
  const small = houses.find((h) => h.n < MIN_PLAYERS_PER_TEAM);
  if (small) return `${HOUSE_NAMES[small.t]} binasında en az ${MIN_PLAYERS_PER_TEAM} kişi olmalı.`;
  const offline = players.filter((p) => !p.connected);
  if (offline.length > 0) return `Bağlantısı kopan bekleniyor: ${names(offline)}`;
  const turns = lapsFor(houses.map((h) => h.n)) * houses.length;
  const waiting = players.filter((p) => !p.ready);
  return waiting.length > 0 ? `Oyun ${turns} tur sürecek. Hazır olması beklenenler: ${names(waiting)}` : `Oyun ${turns} tur sürecek.`;
}
