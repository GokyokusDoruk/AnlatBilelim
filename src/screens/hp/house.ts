import type { CSSProperties } from 'react';
import type { TeamId } from '@shared/types';

export const HOUSE_ICON: Record<TeamId, string> = { A: '🦁', B: '🦡', C: '🦅', D: '🐍' };

export const houseStyle = (team: TeamId) => ({ '--house': `var(--team-${team.toLowerCase()})` }) as CSSProperties;
