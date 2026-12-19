import type { Category } from '@shared/time-controls';
import { IconBlitz, IconBullet, IconClassical, IconRapid } from './icons';

const ICONS = { bullet: IconBullet, blitz: IconBlitz, rapid: IconRapid, classical: IconClassical } as const;

export function CategoryIcon({ category, size = 20 }: { category: Category; size?: number }) {
  const Icon = ICONS[category];
  return <Icon size={size} color="var(--violet-light)" />;
}
