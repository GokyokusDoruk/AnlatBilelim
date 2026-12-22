import type { ReactNode } from 'react';
import type { TeamId } from '@shared/types';
import { cx } from './cx';

export type BadgeTone = 'default' | 'team-a' | 'team-b' | 'team-c' | 'team-d' | 'success' | 'warning' | 'danger';

export const teamTone = (team: TeamId) => `team-${team.toLowerCase() as Lowercase<TeamId>}` as const;

export function Badge({ tone = 'default', dot, children }: { tone?: BadgeTone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={cx('badge', tone !== 'default' && `badge--${tone}`)}>
      {dot ? <span className="badge__dot" aria-hidden /> : null}
      {children}
    </span>
  );
}
