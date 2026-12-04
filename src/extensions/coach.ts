import type { EvalScore, MoveClassification } from '../types/review';

/**
 * Türkçe satranç koçu yorum motoru (kural tabanlı veya LLM)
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

/** İlk prototipte metin yorumu üretmeyen boş adaptör */
export const nullCoachProvider: CoachCommentaryProvider = {
  id: 'none',
  getComment: () => null,
};

/**
 * Chess.com tarzı kural tabanlı Türkçe Satranç Koçu yorum motoru.
 * Sınıflandırma, mat tehdidi, alış/rok/terfi/şah örüntüleri ve en iyi hamle önerisini birleştirir.
 */
export const turkishCoachProvider: CoachCommentaryProvider = {
  id: 'tr-coach-v1',
  getComment(ctx: MoveAnalysisContext): string {
    const best = ctx.bestMoveSan ?? ctx.bestMoveUci;
    const isCheckmate = ctx.san.endsWith('#');
    const isCheck = ctx.san.endsWith('+');
    const isCapture = ctx.san.includes('x');
    const isCastle = ctx.san === 'O-O' || ctx.san === 'O-O-O';
    const isPromotion = ctx.san.includes('=');
    const hasMateAfter = ctx.evalAfter.type === 'mate';

    if (isCheckmate) {
      return `${ctx.san} ile şah mat! Oyun kusursuz bir bitirişle sona erdi.`;
    }

    switch (ctx.classification) {
      case 'book':
        return isCastle
          ? `${ctx.san} ile şah güvenliğe alındı — teorik açılış hamlesi.`
          : `${ctx.san} standart açılış teorisine uygun sağlam bir gelişim hamlesi.`;

      case 'brilliant':
        return `Parlak feda! ${ctx.san} taş feda ederek rakibin savunmasını parçalıyor ve belirleyici taktik üstünlük kuruyor.`;

      case 'great':
        if (hasMateAfter) {
          return `Harika hamle! ${ctx.san} zorunlu mat ağına giden tek kritik yolu buldu.`;
        }
        return `Harika hamle! ${ctx.san} bu konumda üstünlüğü koruyan veya dengeyi kurtaran tek güçlü seçimdi.`;

      case 'best':
        if (isPromotion) {
          return `${ctx.san} ile piyon terfisi konumun en güçlü devam yoluydu.`;
        }
        if (isCastle) {
          return `${ctx.san} ile şahı güvenliğe almak ve kaleyi oyuna sokmak en iyi seçimdi.`;
        }
        if (isCapture && isCheck) {
          return `${ctx.san} hem materyal alıyor hem de tempo ile şah çekiyor — motorun birinci tercihi.`;
        }
        return `${ctx.san} bu pozisyondaki en doğru hamleydi.`;

      case 'good':
        return best && best !== ctx.san
          ? `Sağlam bir hamle. ${best} biraz daha keskin olsa da konum dengede kalıyor.`
          : 'Sağlam ve planlı bir devam hamlesi.';

      case 'inaccuracy':
        return best && best !== ctx.san
          ? `Küçük bir eşitsizlik doğurdu. Bunun yerine ${best} daha aktif bir pozisyon verirdi.`
          : 'Konumda küçük bir üstünlük kaybına yol açtı.';

      case 'mistake':
        if (hasMateAfter) {
          return `Kritik hata! Rakibe zorunlu mat fırsatı doğdu.${best && best !== ctx.san ? ` ${best} savunmayı tutuyordu.` : ''}`;
        }
        return best && best !== ctx.san
          ? `Önemli bir hata — konum belirgin biçimde zayıfladı. ${best} çok daha sağlam bir devam yoluydu.`
          : 'Konumda belirgin avantaj kaybına neden olan bir hata.';

      case 'blunder':
        if (hasMateAfter) {
          return `Büyük hata! ${ctx.san} zorunlu mata izin verdi.${best && best !== ctx.san ? ` ${best} oynanmalıydı.` : ''}`;
        }
        return best && best !== ctx.san
          ? `Büyük hata! ${ctx.san} kritik materyal veya taktik kayba yol açtı; ${best} hamlesi oyunu tutuyordu.`
          : `Büyük hata! ${ctx.san} oyunun dengesini ciddi şekilde bozdu.`;
    }
  },
};
