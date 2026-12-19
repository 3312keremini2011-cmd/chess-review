import type { BadgeMeta, MoveClassification } from '../types/review';

export const BADGE_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'blunder',
];

/**
 * BriChess move classification badge metadata (warm amber/charcoal compatible palette).
 */
export const BADGE_META: Record<MoveClassification, BadgeMeta> = {
  book: {
    id: 'book',
    symbol: 'BK',
    label: 'Book Theory',
    shortLabel: 'Book',
    color: '#ffffff',
    bgColor: '#a88865',
  },
  brilliant: {
    id: 'brilliant',
    symbol: '!!',
    label: 'Brilliant Move',
    shortLabel: 'Brilliant',
    color: '#ffffff',
    bgColor: '#1bada6',
  },
  great: {
    id: 'great',
    symbol: '!',
    label: 'Great Find',
    shortLabel: 'Great',
    color: '#ffffff',
    bgColor: '#4c8ed6',
  },
  best: {
    id: 'best',
    symbol: '★',
    label: 'Best Move',
    shortLabel: 'Best',
    color: '#ffffff',
    bgColor: '#81b64c',
  },
  good: {
    id: 'good',
    symbol: '✓',
    label: 'Solid Move',
    shortLabel: 'Good',
    color: '#ffffff',
    bgColor: '#729e53',
  },
  inaccuracy: {
    id: 'inaccuracy',
    symbol: '?!',
    label: 'Inaccuracy',
    shortLabel: 'Inaccuracy',
    color: '#1b1305',
    bgColor: '#e5b53a',
  },
  mistake: {
    id: 'mistake',
    symbol: '?',
    label: 'Mistake',
    shortLabel: 'Mistake',
    color: '#ffffff',
    bgColor: '#e37e32',
  },
  blunder: {
    id: 'blunder',
    symbol: '??',
    label: 'Blunder',
    shortLabel: 'Blunder',
    color: '#ffffff',
    bgColor: '#d94646',
  },
};

export function createEmptyBadgeCounts(): Record<MoveClassification, number> {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}
