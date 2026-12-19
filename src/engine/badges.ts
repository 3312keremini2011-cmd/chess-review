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
 * BriChess original move classification visual identity (distinct neon-dark palette).
 */
export const BADGE_META: Record<MoveClassification, BadgeMeta> = {
  book: {
    id: 'book',
    symbol: 'BK',
    label: 'Book Theory',
    shortLabel: 'Book',
    color: '#ffffff',
    bgColor: '#8b5cf6',
  },
  brilliant: {
    id: 'brilliant',
    symbol: '!!',
    label: 'Brilliant Move',
    shortLabel: 'Brilliant',
    color: '#04171c',
    bgColor: '#06d6d0',
  },
  great: {
    id: 'great',
    symbol: '!',
    label: 'Great Find',
    shortLabel: 'Great',
    color: '#ffffff',
    bgColor: '#3b82f6',
  },
  best: {
    id: 'best',
    symbol: '★',
    label: 'Best Move',
    shortLabel: 'Best',
    color: '#051a0d',
    bgColor: '#22c55e',
  },
  good: {
    id: 'good',
    symbol: '✓',
    label: 'Solid Move',
    shortLabel: 'Good',
    color: '#051c15',
    bgColor: '#34d399',
  },
  inaccuracy: {
    id: 'inaccuracy',
    symbol: '?!',
    label: 'Inaccuracy',
    shortLabel: 'Inaccuracy',
    color: '#1b1305',
    bgColor: '#f59e0b',
  },
  mistake: {
    id: 'mistake',
    symbol: '?',
    label: 'Mistake',
    shortLabel: 'Mistake',
    color: '#ffffff',
    bgColor: '#f97316',
  },
  blunder: {
    id: 'blunder',
    symbol: '??',
    label: 'Blunder',
    shortLabel: 'Blunder',
    color: '#ffffff',
    bgColor: '#ef4444',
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
