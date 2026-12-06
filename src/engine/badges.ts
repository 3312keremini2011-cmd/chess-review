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

export const BADGE_META: Record<MoveClassification, BadgeMeta> = {
  book: {
    id: 'book',
    symbol: 'B',
    label: 'Teori (Book)',
    shortLabel: 'Teori',
    color: '#ffffff',
    bgColor: '#a88865',
  },
  brilliant: {
    id: 'brilliant',
    symbol: '!!',
    label: 'Parlak Hamle (Brilliant)',
    shortLabel: 'Parlak',
    color: '#ffffff',
    bgColor: '#1bada6',
  },
  great: {
    id: 'great',
    symbol: '!',
    label: 'Harika Hamle (Great)',
    shortLabel: 'Harika',
    color: '#ffffff',
    bgColor: '#4c8ed6',
  },
  best: {
    id: 'best',
    symbol: '★',
    label: 'En İyi Hamle (Best)',
    shortLabel: 'En İyi',
    color: '#ffffff',
    bgColor: '#81b64c',
  },
  good: {
    id: 'good',
    symbol: '✓',
    label: 'Mükemmel / İyi',
    shortLabel: 'İyi',
    color: '#ffffff',
    bgColor: '#729e53',
  },
  inaccuracy: {
    id: 'inaccuracy',
    symbol: '?!',
    label: 'Şüpheli Hamle (Inaccuracy)',
    shortLabel: 'Şüpheli',
    color: '#1b160e',
    bgColor: '#e5b93c',
  },
  mistake: {
    id: 'mistake',
    symbol: '?',
    label: 'Hata (Mistake)',
    shortLabel: 'Hata',
    color: '#ffffff',
    bgColor: '#e0822a',
  },
  blunder: {
    id: 'blunder',
    symbol: '??',
    label: 'Büyük Hata (Blunder)',
    shortLabel: 'Büyük Hata',
    color: '#ffffff',
    bgColor: '#ca3a36',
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
