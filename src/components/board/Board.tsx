import { memo, useCallback, useMemo, useState } from 'react';
import { BOARD_STEPS, MODE_CONFIG, nextStepFor } from '@shared/board';
import { BOARD_SIZE } from '@shared/constants';
import type { StepKind, TeamId } from '@shared/types';
import { useSteppedValue } from '../../hooks/useSteppedValue';
import { useGameStore } from '../../store/gameStore';
import { ModeTag } from '../ui';
import { project, SCREEN_H, SCREEN_W, SQUASH } from './projection';
import { buildSpiral, starPoints, VIEW } from './spiral';
import { cx } from '../ui/cx';
import './board.css';

const CELL_COLOR: Record<StepKind, string> = {
  anlatma: 'var(--mode-anlatma)',
  cizme: 'var(--mode-cizme)',
  kukla: 'var(--mode-kukla)',
  onbes: 'var(--mode-onbes)',
  karisik: 'url(#board-mix)',
};

const KIND_LABEL: Record<StepKind, string> = {
  anlatma: MODE_CONFIG.anlatma.label,
  cizme: MODE_CONFIG.cizme.label,
  kukla: MODE_CONFIG.kukla.label,
  onbes: MODE_CONFIG.onbes.label,
  karisik: 'Karışık',
};

const CELL_R = 12;
const LAYOUT = buildSpiral();
const START_PLANE = (() => {
  const a = LAYOUT.points[0]!;
  const b = LAYOUT.points[1]!;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x - ((b.x - a.x) / len) * 30, y: a.y - ((b.y - a.y) / len) * 30 };
})();

/** Her basamağın ekran konumu önceden hesaplanır. Index 0 = başlangıç. */
const SCREEN = LAYOUT.points.map((p) => project(p.x, p.y));
const START = project(START_PLANE.x, START_PLANE.y);

/** Yol çizgisi (izdüşümlü). */
const PATH = (() => {
  const nums = [...LAYOUT.path.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)];
  return nums
    .map((m, i) => {
      const q = project(Number(m[1]), Number(m[2]));
      return `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
    })
    .join(' ');
})();

/** Tahta plakası: düzlemdeki daire izdüşümü. */
const SLAB = (() => {
  const pts: string[] = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const q = project(VIEW / 2 + Math.cos(a) * 196, VIEW / 2 + Math.sin(a) * 196);
    pts.push(`${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`);
  }
  return pts.join(' ') + ' Z';
})();

/** Çizim sırası: uzaktan yakına (ressam algoritması). */
const DRAW_ORDER = BOARD_STEPS.map((_, i) => i + 1).sort((a, b) => SCREEN[a]!.y - SCREEN[b]!.y);

const STAR = (() => {
  const c = SCREEN[BOARD_SIZE]!;
  const pts: string[] = [];
  const raw = starPoints(VIEW / 2, VIEW / 2, 24, 10.5).split(' ');
  for (const pair of raw) {
    const [x, y] = pair.split(',').map(Number) as [number, number];
    const q = project(x, y);
    pts.push(`${q.x.toFixed(1)},${q.y.toFixed(1)}`);
  }
  return { points: pts.join(' '), cx: c.x, cy: c.y, s: c.s };
})();

/** Piyonun ekran konumu. Aynı hücredeki iki takım yan yana durur. */
function tokenPos(position: number, team: TeamId, shared: boolean) {
  const base = position <= 0 ? START : SCREEN[Math.min(position, BOARD_SIZE)]!;
  const side = team === 'A' ? -1 : 1;
  const dx = shared || position <= 0 ? side * 11 * base.s : 0;
  return { x: base.x + dx, y: base.y, s: base.s };
}

interface CellProps {
  step: number;
  kind: StepKind;
  nextA: boolean;
  nextB: boolean;
  selected: boolean;
  onPick: (step: number) => void;
}

const Cell = memo(function Cell({ step, kind, nextA, nextB, selected, onPick }: CellProps) {
  const p = SCREEN[step]!;
  const finish = step === BOARD_SIZE;
  const rx = (finish ? 26 : CELL_R) * p.s;
  const ry = rx * SQUASH;
  const label = finish ? `${step}. basamak, bitiş` : `${step}. basamak, ${KIND_LABEL[kind]}`;
  return (
    <g
      className={cx('board__cell', finish && 'board__cell--finish', selected && 'board__cell--selected')}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      onClick={(e) => {
        e.stopPropagation();
        onPick(step);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPick(step);
        }
      }}
    >
      <ellipse className="board__hit" cx={p.x} cy={p.y} rx={rx + 6} ry={ry + 8} />
      {finish ? (
        <>
          <ellipse className="board__pedestal" cx={p.x} cy={p.y + 4} rx={rx} ry={ry} />
          <polygon points={STAR.points} fill="var(--accent)" stroke="#fff6cf" strokeWidth={1.5} strokeLinejoin="round" />
        </>
      ) : (
        <>
          <ellipse className="board__side" cx={p.x} cy={p.y + 4 * p.s} rx={rx} ry={ry} />
          <ellipse cx={p.x} cy={p.y} rx={rx} ry={ry} fill={CELL_COLOR[kind]} className="board__top" />
          <text x={p.x} y={p.y} className="board__num" style={{ fontSize: 10.5 * p.s }}>
            {step}
          </text>
        </>
      )}
      {selected ? <ellipse className="board__ring" cx={p.x} cy={p.y} rx={rx + 3} ry={ry + 3} /> : null}
      {nextA || nextB ? (
        <ellipse className={cx('board__next', nextA ? 'board__next--a' : 'board__next--b')} cx={p.x} cy={p.y} rx={rx + 5} ry={ry + 5} />
      ) : null}
    </g>
  );
});

/** Seçili basamağın modunu hücrenin üstünde küçük bir etiketle gösterir. */
function StepTip({ step }: { step: number }) {
  const p = SCREEN[step]!;
  const finish = step === BOARD_SIZE;
  const kind = BOARD_STEPS[step - 1]!;
  const text = finish ? `${step} · Bitiş` : `${step} · ${KIND_LABEL[kind]}`;
  const w = text.length * 6.4 + 18;
  const h = 22;
  const lift = 20 * p.s + 12;
  const x = Math.min(SCREEN_W - w - 4, Math.max(4, p.x - w / 2));
  const y = Math.max(4, p.y - lift - h);
  const cx0 = p.x - x;
  return (
    <g className="board__tip" transform={`translate(${x} ${y})`} pointerEvents="none" role="status">
      <rect width={w} height={h} rx={11} style={{ stroke: CELL_COLOR[kind] === 'url(#board-mix)' ? 'var(--accent)' : CELL_COLOR[kind] }} />
      <path d={`M${cx0 - 5} ${h - 0.5} L${cx0} ${h + 5} L${cx0 + 5} ${h - 0.5}`} />
      <text x={w / 2} y={h / 2}>
        {text}
      </text>
    </g>
  );
}

/** Üç boyutlu görünümlü piyon: gölge, taban, gövde, baş ve takım harfi. Her adımda zıplar. */
function Pawn({ team, x, y, s, turn, steps }: { team: TeamId; x: number; y: number; s: number; turn: boolean; steps: number }) {
  return (
    <g className={cx('pawn', `pawn--${team.toLowerCase()}`, turn && 'pawn--turn')} style={{ transform: `translate(${x}px, ${y}px)` }}>
      <g transform={`scale(${(s * 1.25).toFixed(3)})`}>
        <ellipse className="pawn__shadow" cx={0} cy={1} rx={12} ry={4.5} />
        <g key={steps} className="pawn__hop">
          <ellipse className="pawn__base" cx={0} cy={-2} rx={11} ry={4.5} />
          <path className="pawn__body" d="M-10 -3 Q-7 -9 -4.5 -21 L4.5 -21 Q7 -9 10 -3 Q0 3 -10 -3 Z" />
          <circle className="pawn__head" cx={0} cy={-28} r={8.5} />
          <ellipse className="pawn__shine" cx={-2.8} cy={-31} rx={2.6} ry={1.8} />
          <text className="pawn__letter" x={0} y={-27.5}>
            {team}
          </text>
        </g>
      </g>
    </g>
  );
}

export interface BoardProps {
  positions: Record<TeamId, number>;
  /** Takım adları; verilmezse "Takım A/B". */
  names?: Record<TeamId, string>;
  /** Sırası gelen takım; sıradaki basamağı vurgulanır. Null ise vurgu yok. */
  turnTeam: TeamId | null;
  /** Verilirse piyonlar önce bu konumdan başlar, sonra gerçek konuma adım adım yürür (tur sonu gösterimi). */
  animateFrom?: Record<TeamId, number>;
}

const DEFAULT_NAMES: Record<TeamId, string> = { A: 'Takım A', B: 'Takım B', C: '', D: '' };
export const STEP_MS = 420;
export const MAX_WALK_MS = 5600;

/** Saf görünüm: yüksekten bakışlı 3B spiral tahta (45. basamak ortada yıldız), piyonlar tek tek zıplayarak yürür. */
export const BoardView = memo(function BoardView({ positions, turnTeam, animateFrom, names = DEFAULT_NAMES }: BoardProps) {
  const a = useSteppedValue(positions.A, STEP_MS, MAX_WALK_MS, animateFrom?.A ?? positions.A);
  const b = useSteppedValue(positions.B, STEP_MS, MAX_WALK_MS, animateFrom?.B ?? positions.B);
  const sharedCell = a > 0 && a === b;
  const nextStep = turnTeam ? nextStepFor(positions[turnTeam]) : null;
  const steps = useMemo(() => BOARD_STEPS.map((kind, i) => ({ step: i + 1, kind })), []);
  const byStep = useMemo(() => new Map(steps.map((x) => [x.step, x])), [steps]);
  const [picked, setPicked] = useState<number | null>(null);
  const onPick = useCallback((step: number) => setPicked((cur) => (cur === step ? null : step)), []);
  const pa = tokenPos(a, 'A', sharedCell);
  const pb = tokenPos(b, 'B', sharedCell);
  // Önde (ekranda aşağıda) olan piyon sonra çizilsin.
  const pawns = (
    [
      ['A', pa, a],
      ['B', pb, b],
    ] as const
  )
    .slice()
    .sort((x, y) => x[1].y - y[1].y);

  return (
    <svg
      className="board"
      viewBox={`0 0 ${SCREEN_W} ${SCREEN_H}`}
      role="img"
      aria-label={`Oyun tahtası. ${names.A} ${positions.A}. basamakta, ${names.B} ${positions.B}. basamakta. Bir basamağa dokunarak modunu görebilirsin.`}
      onClick={() => setPicked(null)}
    >
      <defs>
        <linearGradient id="board-mix" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffb020" />
          <stop offset="0.35" stopColor="#2ed47a" />
          <stop offset="0.65" stopColor="#c06bff" />
          <stop offset="1" stopColor="#22c3e6" />
        </linearGradient>
        <radialGradient id="board-slab" cx="50%" cy="50%" r="60%">
          <stop offset="0" stopColor="#3a2d73" />
          <stop offset="1" stopColor="#1f1747" />
        </radialGradient>
      </defs>
      <path className="board__slab-edge" d={SLAB} transform="translate(0 12)" />
      <path className="board__slab" d={SLAB} />
      <path className="board__path" d={PATH} />
      <g className="board__start" transform={`translate(${START.x} ${START.y})`}>
        <ellipse rx={22 * START.s} ry={22 * START.s * SQUASH} />
        <text y={1} style={{ fontSize: 7.5 * START.s }}>
          BAŞLA
        </text>
      </g>
      {DRAW_ORDER.map((step) => {
        const c = byStep.get(step)!;
        return <Cell key={step} step={step} kind={c.kind} nextA={turnTeam === 'A' && nextStep === step} nextB={turnTeam === 'B' && nextStep === step} selected={picked === step} onPick={onPick} />;
      })}
      {pawns.map(([team, pos, value]) => (
        <Pawn key={team} team={team} x={pos.x} y={pos.y} s={pos.s} turn={turnTeam === team} steps={value} />
      ))}
      {picked !== null ? <StepTip step={picked} /> : null}
    </svg>
  );
});

/** Harita renklerinin küçük açıklaması: renkli nokta + mod adı. */
export function BoardLegendCompact() {
  return (
    <div className="legend-compact" aria-label="Harita renkleri">
      {(['anlatma', 'cizme', 'kukla', 'onbes', 'karisik'] as const).map((k) => (
        <span key={k} className="legend-compact__item">
          <i className={`legend-dot legend-dot--${k}`} />
          {KIND_LABEL[k]}
        </span>
      ))}
    </div>
  );
}

export function BoardLegend() {
  return (
    <div className="board-legend">
      {(['anlatma', 'cizme', 'kukla', 'onbes', 'karisik'] as const).map((k) => (
        <ModeTag key={k} kind={k} />
      ))}
    </div>
  );
}

/** Yarış şeridi: iki takımın ilerlemesi ve fark, tahtadan bağımsız net okunur. */
export const RaceBar = memo(function RaceBar({ positions, turnTeam, names }: { positions: Record<TeamId, number>; turnTeam: TeamId | null; names: Record<TeamId, string> }) {
  const diff = positions.A - positions.B;
  const lead = diff === 0 ? 'Başa baş!' : `${names[diff > 0 ? 'A' : 'B']} ${Math.abs(diff)} adım önde`;
  return (
    <div className="race" aria-label={lead}>
      {(['A', 'B'] as const).map((t) => (
        <div key={t} className={cx('race__lane', turnTeam === t && 'race__lane--turn')}>
          <span className={`race__name race__name--${t.toLowerCase()}`} title={names[t]}>
            {t}
          </span>
          <div className="race__track">
            <div className={`race__fill race__fill--${t.toLowerCase()}`} style={{ width: `${(positions[t] / BOARD_SIZE) * 100}%` }} />
            <span className="race__flag">★</span>
          </div>
          <span className="race__pos">
            {positions[t]}/{BOARD_SIZE}
          </span>
        </div>
      ))}
      <div className="race__lead">{lead}</div>
    </div>
  );
});

/** Store'a bağlı sürüm: yalnızca pozisyonlar ve sıra değişince render olur. */
export function Board({ showLegend = true, highlightTurn = true }: { showLegend?: boolean; highlightTurn?: boolean }) {
  const positions = useGameStore((s) => s.board.positions);
  const names = useGameStore((s) => s.teamNames);
  const turnTeam = useGameStore((s) => (highlightTurn && s.phase !== 'lobby' && s.phase !== 'game_over' ? s.turnTeam : null));
  return (
    <div>
      <RaceBar positions={positions} turnTeam={turnTeam} names={names} />
      <BoardView positions={positions} turnTeam={turnTeam} names={names} />
      {showLegend ? <BoardLegend /> : null}
    </div>
  );
}
