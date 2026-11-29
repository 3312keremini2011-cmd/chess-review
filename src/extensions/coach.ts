import type { EvalScore, MoveClassification } from '../types/review';

/**
 * İleride eklenecek Türkçe satranç koçu yorum motoru (kural tabanlı veya LLM)
 * için standart bağlam ve sağlayıcı arayüzü.
 */
export interface MoveAnalysisContext {
  ply: number;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  bestMoveUci: string;
  bestMoveSan?: string;
  classification: MoveClassification;
  winLoss: number;
  evalBefore: EvalScore;
  evalAfter: EvalScore;
}

export interface CoachCommentaryProvider {
  readonly id: string;
  getComment(ctx: MoveAnalysisContext): Promise<string | null> | string | null;
}

/** İlk prototipte metin yorumu üretmeyen varsayılan boş adaptör */
export const nullCoachProvider: CoachCommentaryProvider = {
  id: 'none',
  getComment: () => null,
};
