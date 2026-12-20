import type { ReactNode } from 'react';
import { IconBook, IconLike, IconStar } from '@/ui/icons';
import { CLASS_LABEL, type MoveClass } from './review';

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const GLYPH: Record<MoveClass, ReactNode> = {
  brilliant: '!!', great: '!', tricky: '!?', inaccuracy: '?!', mistake: '?', blunder: '??',
  book: <IconBook size="66%" />, best: <IconStar size="72%" />, excellent: <IconLike size="64%" />,
  good: <svg viewBox="0 0 24 24" width="66%" height="66%"><path {...stroke} d="M5 13l5 5 9-11" /></svg>,
  forced: <svg viewBox="0 0 24 24" width="64%" height="64%"><path {...stroke} d="M5 12h13M13 6l6 6-6 6" /></svg>,
  miss: <svg viewBox="0 0 24 24" width="62%" height="62%"><path {...stroke} d="M6 6l12 12M18 6L6 18" /></svg>,
};

/** Round badge of a move class. Its size follows the container: 1em of text is the glyph, the disc fills `--disc`. */
export function ClassIcon({ value }: { value: MoveClass }) {
  return <span className={`cls-icon cls-${value}`} role="img" aria-label={CLASS_LABEL[value]}>{GLYPH[value]}</span>;
}
