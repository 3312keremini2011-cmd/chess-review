import { useId } from 'react';
import type { CoachMood } from '../extensions/coach';

interface GothamCoachAvatarProps {
  mood: CoachMood;
  size?: number;
  className?: string;
}

const MOOD_ARIA_LABELS: Record<CoachMood, string> = {
  welcome: 'Koç Levy gülümseyerek analize hazır',
  book: 'Koç Levy düşünceli biçimde açılış teorisini inceliyor',
  brilliant_rook: 'Koç Levy kale fedası karşısında büyük bir heyecanla şaşkın',
  brilliant: 'Koç Levy parlak hamle karşısında hayranlıkla şaşkın',
  great: 'Koç Levy harika hamleyi coşkuyla onaylıyor',
  best: 'Koç Levy en iyi hamleye güvenle gülümsüyor',
  good: 'Koç Levy iyi hamleye sakin bir tebessümle bakıyor',
  inaccuracy: 'Koç Levy küçük hata karşısında kaşını kaldırıp sorguluyor',
  mistake: 'Koç Levy hata karşısında endişeli bakıyor',
  blunder: 'Koç Levy büyük hata karşısında dehşet içinde şaşkın',
  checkmate: 'Koç Levy şah matı zafer gülümsemesiyle kutluyor',
  rage_lightning:
    'Koç Levy karanlık öfke halinde, gözlerinden sarı yıldırımlar fışkırıyor',
  rage_laser:
    'Koç Levy karanlık öfke halinde, gözlerinden kırmızı lazer ışını ateşliyor',
};

const MOOD_BG_COLORS: Record<CoachMood, { base: string; glow: string }> = {
  welcome: { base: '#33312E', glow: '#E69F24' },
  book: { base: '#363029', glow: '#B8895E' },
  brilliant_rook: { base: '#152F33', glow: '#1BADA6' },
  brilliant: { base: '#152F33', glow: '#26C6DA' },
  great: { base: '#1E2D3D', glow: '#4E9AF1' },
  best: { base: '#213224', glow: '#6FB447' },
  good: { base: '#293326', glow: '#85B863' },
  inaccuracy: { base: '#363122', glow: '#E4B83A' },
  mistake: { base: '#3A281C', glow: '#E58F32' },
  blunder: { base: '#3C1E1E', glow: '#E2554F' },
  checkmate: { base: '#342A1B', glow: '#F0A420' },
  rage_lightning: { base: '#141311', glow: '#FFE600' },
  rage_laser: { base: '#140808', glow: '#FF1E1E' },
};

/**
 * Kullanıcının GothamChess (Levy Rozman) SVG portresi üzerine kurulu,
 * her hamle sınıflandırmasına göre yüz mimikleri ve ağır hatalarda
 * gemini-svg(1).svg tabanlı sarı yıldırımlı / kırmızı lazerli öfke formunu çizen koç avatarı.
 */
export function GothamCoachAvatar({
  mood,
  size = 76,
  className,
}: GothamCoachAvatarProps) {
  const uid = useId();
  const browLeftGradId = `${uid}-browL`;
  const browRightGradId = `${uid}-browR`;
  const hairClipId = `${uid}-hairClip`;
  const faceClipId = `${uid}-faceClip`;
  const auraGradId = `${uid}-auraGrad`;
  const darkBgId = `${uid}-darkBg`;
  const crimsonHoodieId = `${uid}-crimsonHoodie`;
  const eyeBagGradId = `${uid}-eyeBagGrad`;
  const bottomFadeId = `${uid}-bottomFade`;
  const gauntFaceClipId = `${uid}-gauntFaceClip`;
  const eyeGlowId = `${uid}-eyeGlow`;
  const boltGlowFilterId = `${uid}-boltGlow`;

  const palette = MOOD_BG_COLORS[mood];
  const ariaLabel = MOOD_ARIA_LABELS[mood];

  // Öfke formu: gemini-svg(1).svg karanlık portre + gözlerden sarı yıldırımlar / kırmızı lazer
  if (mood === 'rage_lightning' || mood === 'rage_laser') {
    const isLaser = mood === 'rage_laser';
    const eyeCore = isLaser ? '#FFFFFF' : '#FFFDE7';
    const eyeMid = isLaser ? '#FF2424' : '#FFE600';
    const eyeOuter = isLaser ? '#D90000' : '#FF9900';

    return (
      <div
        className={`gotham-avatar-wrap mood-${mood}${className ? ` ${className}` : ''}`}
        style={{ width: size, height: size }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 400 400"
          width={size}
          height={size}
          role="img"
          aria-label={ariaLabel}
          className="gotham-avatar-svg gotham-rage-svg"
        >
          <title>{ariaLabel}</title>
          <defs>
            <radialGradient id={darkBgId} cx="50%" cy="46%" r="62%">
              <stop offset="0%" stopColor={isLaser ? '#361616' : '#2B2825'} />
              <stop offset="68%" stopColor={isLaser ? '#210E0E' : '#1E1C1A'} />
              <stop offset="100%" stopColor="#141311" />
            </radialGradient>

            <linearGradient id={crimsonHoodieId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#8B0B0D" />
              <stop offset="60%" stopColor="#690608" />
              <stop offset="100%" stopColor="#380304" />
            </linearGradient>

            <radialGradient id={eyeBagGradId} cx="50%" cy="55%" r="55%">
              <stop offset="0%" stopColor="#785247" stopOpacity="0.72" />
              <stop offset="65%" stopColor="#9A6E60" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#F5C9B2" stopOpacity="0" />
            </radialGradient>

            <linearGradient id={bottomFadeId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#141311" stopOpacity="0" />
              <stop offset="100%" stopColor="#141311" stopOpacity="0.75" />
            </linearGradient>

            <radialGradient id={eyeGlowId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={eyeCore} stopOpacity="1" />
              <stop offset="38%" stopColor={eyeMid} stopOpacity="0.96" />
              <stop offset="72%" stopColor={eyeOuter} stopOpacity="0.55" />
              <stop offset="100%" stopColor={eyeOuter} stopOpacity="0" />
            </radialGradient>

            <filter id={boltGlowFilterId} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <clipPath id={gauntFaceClipId}>
              <path
                d="M 134 138
                   C 136 105, 144 74, 155 61
                   C 164 58, 236 58, 245 61
                   C 256 74, 264 105, 266 138
                   C 269 156, 269 172, 263 188
                   C 257 205, 254 226, 248 245
                   C 242 262, 224 282, 200 285
                   C 176 282, 158 262, 152 245
                   C 146 226, 143 205, 137 188
                   C 131 172, 131 156, 134 138 Z"
              />
            </clipPath>
          </defs>

          {/* Arka Plan (gemini-svg(1).svg) */}
          <rect width="400" height="400" fill={`url(#${darkBgId})`} />

          {/* Arka elektrik/öfke şimşekleri */}
          {!isLaser && (
            <g className="gotham-lightning-bg" opacity="0.55" aria-hidden="true">
              <polyline
                points="28,22 68,78 46,96 92,158"
                fill="none"
                stroke="#FFE600"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points="374,26 330,84 352,102 308,162"
                fill="none"
                stroke="#FFE600"
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          )}

          {/* Kapüşonlu */}
          <g id={`${uid}-rage-hoodie`}>
            <path
              d="M 24 400
                 C 48 358, 92 320, 146 290
                 L 254 290
                 C 308 320, 352 358, 376 400 Z"
              fill={`url(#${crimsonHoodieId})`}
            />
            <path
              d="M 140 294 L 200 356 L 260 294 L 250 288 L 200 344 L 150 288 Z"
              fill="#A11214"
              opacity="0.75"
            />
          </g>

          {/* Boyun */}
          <g id={`${uid}-rage-neck`}>
            <path
              d="M 152 252 L 248 252 L 250 302 L 200 352 L 150 302 Z"
              fill="#E3A48B"
            />
            <path
              d="M 152 252 L 166 252 L 164 316 L 150 302 Z"
              fill="#C78870"
              opacity="0.65"
            />
            <path
              d="M 248 252 L 234 252 L 236 316 L 250 302 Z"
              fill="#C78870"
              opacity="0.65"
            />
            <path
              d="M 152 252
                 L 248 252
                 L 248 274
                 C 234 298, 217 314, 200 315
                 C 183 314, 166 298, 152 274 Z"
              fill="#9E6250"
              opacity="0.78"
            />
          </g>

          {/* Baş ve Yüz (gemini-svg(1).svg birebir geometri) */}
          <g className="gotham-rage-head">
            <g id={`${uid}-rage-hair`}>
              <path
                d="M 124 146
                   C 122 112, 127 72, 141 51
                   C 150 37, 168 32, 200 32
                   C 232 32, 250 37, 259 51
                   C 273 72, 278 112, 276 146 Z"
                fill="#171312"
              />
              <path
                d="M 143 50 C 156 39, 244 39, 257 50"
                fill="none"
                stroke="#26201E"
                strokeWidth="4"
                strokeLinecap="round"
                opacity="0.6"
              />
            </g>

            <g id={`${uid}-rage-ears`}>
              <path
                d="M 134 141 C 122 138, 117 143, 120 158 C 123 175, 128 194, 137 199 Z"
                fill="#C99886"
              />
              <path
                d="M 131 151 C 125 151, 124 164, 128 178 C 130 184, 132 188, 135 189"
                fill="none"
                stroke="#9C6F61"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <path
                d="M 266 141 C 278 138, 283 143, 280 158 C 277 175, 272 194, 263 199 Z"
                fill="#C99886"
              />
              <path
                d="M 269 151 C 275 151, 276 164, 272 178 C 270 184, 268 188, 265 189"
                fill="none"
                stroke="#9C6F61"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </g>

            <g id={`${uid}-rage-face`}>
              <path
                d="M 134 138
                   C 136 105, 144 74, 155 61
                   C 164 58, 236 58, 245 61
                   C 256 74, 264 105, 266 138
                   C 269 156, 269 172, 263 188
                   C 257 205, 254 226, 248 245
                   C 242 262, 224 282, 200 285
                   C 176 282, 158 262, 152 245
                   C 146 226, 143 205, 137 188
                   C 131 172, 131 156, 134 138 Z"
                fill="#F5CBB6"
              />
              <g clipPath={`url(#${gauntFaceClipId})`}>
                <path
                  d="M 144 58 L 256 58 L 256 71 C 232 66, 168 66, 144 71 Z"
                  fill="#CFA18D"
                  opacity="0.35"
                />
                <path
                  d="M 132 178 C 145 188, 155 206, 159 242 C 154 252, 146 248, 138 228 Z"
                  fill="#B58272"
                  opacity="0.52"
                />
                <path
                  d="M 268 178 C 255 188, 245 206, 241 242 C 246 252, 254 248, 262 228 Z"
                  fill="#B58272"
                  opacity="0.52"
                />
                <ellipse cx="164" cy="161" rx="28" ry="20" fill={`url(#${eyeBagGradId})`} />
                <ellipse cx="236" cy="161" rx="28" ry="20" fill={`url(#${eyeBagGradId})`} />
                <path
                  d="M 192 152 L 188 188 L 195 190 Z"
                  fill="#D49E88"
                  opacity="0.45"
                />
                <path
                  d="M 208 152 L 212 188 L 205 190 Z"
                  fill="#D49E88"
                  opacity="0.45"
                />
              </g>
            </g>

            {/* Kaşlar */}
            <g id={`${uid}-rage-eyebrows`}>
              <path
                d="M 143 135 C 155 129, 173 128, 187 132 C 188 136, 186 139, 182 139 C 170 137, 155 137, 144 140 Z"
                fill="#4D352B"
                transform="rotate(9 165 135)"
              />
              <path
                d="M 257 135 C 245 129, 227 128, 213 132 C 212 136, 214 139, 218 139 C 230 137, 245 137, 256 140 Z"
                fill="#4D352B"
                transform="rotate(-9 235 135)"
              />
            </g>

            {/* Gözler (gemini-svg(1).svg + Parlayan Enerji Çekirdeği) */}
            <g id={`${uid}-rage-eyes`}>
              <path
                d="M 146 157 C 150 143, 180 143, 185 157 C 180 171, 151 171, 146 157 Z"
                fill={eyeMid}
              />
              <path
                d="M 146 157 C 150 143, 180 143, 185 157"
                fill="none"
                stroke="#5A3B30"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M 148 159 C 154 170, 177 170, 184 159"
                fill="none"
                stroke="#8C6255"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.8"
              />

              <path
                d="M 215 157 C 220 143, 250 143, 254 157 C 249 171, 220 171, 215 157 Z"
                fill={eyeMid}
              />
              <path
                d="M 215 157 C 220 143, 250 143, 254 157"
                fill="none"
                stroke="#5A3B30"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M 216 159 C 223 170, 246 170, 252 159"
                fill="none"
                stroke="#8C6255"
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.8"
              />
            </g>

            {/* Gözlük (gemini-svg(1).svg) */}
            <g id={`${uid}-rage-glasses`} opacity="0.62">
              <line
                x1="129"
                y1="147"
                x2="140"
                y2="148"
                stroke="#9C857D"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <line
                x1="271"
                y1="147"
                x2="260"
                y2="148"
                stroke="#9C857D"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <rect
                x="139"
                y="140"
                width="52"
                height="36"
                rx="13"
                fill="none"
                stroke="#9C857D"
                strokeWidth="3.2"
              />
              <rect
                x="209"
                y="140"
                width="52"
                height="36"
                rx="13"
                fill="none"
                stroke="#9C857D"
                strokeWidth="3.2"
              />
              <path
                d="M 191 151 Q 200 148 209 151"
                fill="none"
                stroke="#9C857D"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </g>

            {/* Burun */}
            <g id={`${uid}-rage-nose`}>
              <path
                d="M 196 152 L 204 152 L 206 187 L 194 187 Z"
                fill="#FDE0CF"
                opacity="0.72"
              />
              <path
                d="M 186 190
                   C 186 186, 191 186, 194 188
                   C 197 192, 203 192, 206 188
                   C 209 186, 214 186, 214 190
                   C 214 195, 208 196, 205 195
                   C 202 197, 198 197, 195 195
                   C 192 196, 186 195, 186 190 Z"
                fill="#DEA48B"
              />
            </g>

            {/* Ağız */}
            <g id={`${uid}-rage-mouth`}>
              <path
                d="M 176 220 Q 200 221 224 220"
                fill="none"
                stroke="#7A4C3E"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <path
                d="M 184 226 Q 200 229 216 226"
                fill="none"
                stroke="#D1947D"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </g>

            {/* Bıyık & Sakal (gemini-svg(1).svg) */}
            <g id={`${uid}-rage-facial-hair`}>
              <path
                d="M 164 218
                   C 164 205, 179 201, 200 201
                   C 221 201, 236 205, 236 218
                   C 235 221, 232 220, 230 217
                   C 222 211, 212 210, 200 210
                   C 188 210, 178 211, 170 217
                   C 168 220, 165 221, 164 218 Z"
                fill="#2E1E18"
              />
              <path
                d="M 163 233
                   C 161 251, 165 268, 174 276
                   C 182 283, 191 286, 200 286
                   C 209 286, 218 283, 226 276
                   C 235 268, 239 251, 237 233
                   C 232 236, 230 248, 223 255
                   C 218 260, 211 261, 207 259
                   L 207 244
                   L 212 236
                   L 188 236
                   L 193 244
                   L 193 259
                   C 189 261, 182 260, 177 255
                   C 170 248, 168 236, 163 233 Z"
                fill="#2B1C16"
              />
            </g>

            {/* Göz Parlaması + Sarı Yıldırımlar / Kırmızı Lazer Çıkışı */}
            <g className="gotham-eye-energy" aria-hidden="true">
              <circle cx="165" cy="157" r="32" fill={`url(#${eyeGlowId})`} />
              <circle cx="235" cy="157" r="32" fill={`url(#${eyeGlowId})`} />
              <circle cx="165" cy="157" r="8.5" fill={eyeCore} />
              <circle cx="235" cy="157" r="8.5" fill={eyeCore} />

              {isLaser ? (
                <g className="gotham-laser-flare" filter={`url(#${boltGlowFilterId})`}>
                  <line
                    x1="120"
                    y1="157"
                    x2="280"
                    y2="157"
                    stroke="#FF2424"
                    strokeWidth="6"
                    strokeLinecap="round"
                    opacity="0.88"
                  />
                  <line
                    x1="145"
                    y1="157"
                    x2="255"
                    y2="157"
                    stroke="#FFFFFF"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <circle cx="165" cy="157" r="14" fill="#FF1E1E" opacity="0.7" />
                  <circle cx="235" cy="157" r="14" fill="#FF1E1E" opacity="0.7" />
                </g>
              ) : (
                <g
                  className="gotham-eye-bolts"
                  filter={`url(#${boltGlowFilterId})`}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {/* Sol gözden çıkan ana sarı yıldırımlar */}
                  <g className="gotham-bolt-group-a">
                    <polyline
                      points="165,157 132,140 118,154 78,126 52,142 14,116"
                      stroke="#FFAE00"
                      strokeWidth="7.5"
                    />
                    <polyline
                      points="165,157 132,140 118,154 78,126 52,142 14,116"
                      stroke="#FFFBE0"
                      strokeWidth="3.2"
                    />
                    <polyline
                      points="165,157 148,186 124,198 106,232 70,256"
                      stroke="#FFE600"
                      strokeWidth="5.2"
                    />
                    <polyline
                      points="165,157 148,186 124,198 106,232 70,256"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <polyline
                      points="165,157 146,118 122,94 114,54"
                      stroke="#FFE600"
                      strokeWidth="4.2"
                    />
                  </g>

                  {/* Sağ gözden çıkan ana sarı yıldırımlar */}
                  <g className="gotham-bolt-group-b">
                    <polyline
                      points="235,157 268,140 282,154 322,126 348,142 386,116"
                      stroke="#FFAE00"
                      strokeWidth="7.5"
                    />
                    <polyline
                      points="235,157 268,140 282,154 322,126 348,142 386,116"
                      stroke="#FFFBE0"
                      strokeWidth="3.2"
                    />
                    <polyline
                      points="235,157 252,186 276,198 294,232 330,256"
                      stroke="#FFE600"
                      strokeWidth="5.2"
                    />
                    <polyline
                      points="235,157 252,186 276,198 294,232 330,256"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                    <polyline
                      points="235,157 254,118 278,94 286,54"
                      stroke="#FFE600"
                      strokeWidth="4.2"
                    />
                  </g>
                </g>
              )}
            </g>
          </g>

          {/* Alt Gölgelendirme */}
          <rect x="0" y="345" width="400" height="55" fill={`url(#${bottomFadeId})`} />
        </svg>
      </div>
    );
  }

  const isHype = mood === 'brilliant_rook' || mood === 'brilliant';
  const isRookSac = mood === 'brilliant_rook';
  const isBlunder = mood === 'blunder';
  const isMistake = mood === 'mistake';
  const isInaccuracy = mood === 'inaccuracy';
  const isGreat = mood === 'great';
  const isBook = mood === 'book';
  const isCheckmate = mood === 'checkmate';

  // Gözbebeği pozisyonu ve boyutu (mimiklere göre)
  const pupilOffsetX = isInaccuracy ? 3.2 : isBook ? 1.5 : 0;
  const pupilOffsetY = isRookSac || mood === 'brilliant' ? -1.2 : isMistake ? 1.4 : 0;
  const irisRadius = isBlunder ? 5.2 : isHype ? 7.0 : 6.4;
  const pupilRadius = isBlunder ? 1.85 : isHype ? 3.5 : 3.0;

  // Kaş transformları
  const leftBrowTransform = isRookSac
    ? 'translate(0, -11) rotate(-6 162 140)'
    : mood === 'brilliant'
      ? 'translate(0, -8) rotate(-4 162 140)'
      : isGreat || isCheckmate
        ? 'translate(0, -5) rotate(-2 162 140)'
        : isInaccuracy
          ? 'translate(0, -7) rotate(-8 162 140)'
          : isMistake
            ? 'translate(0, 2) rotate(-11 162 140)'
            : isBlunder
              ? 'translate(0, -5) rotate(-14 162 140)'
              : isBook
                ? 'translate(0, -1) rotate(2 162 140)'
                : undefined;

  const rightBrowTransform = isRookSac
    ? 'translate(0, -11) rotate(6 238 140)'
    : mood === 'brilliant'
      ? 'translate(0, -8) rotate(4 238 140)'
      : isGreat || isCheckmate
        ? 'translate(0, -5) rotate(2 238 140)'
        : isInaccuracy
          ? 'translate(0, 3) rotate(-6 238 140)'
          : isMistake
            ? 'translate(0, 2) rotate(11 238 140)'
            : isBlunder
              ? 'translate(0, -5) rotate(14 238 140)'
              : isBook
                ? 'translate(0, -4) rotate(5 238 140)'
                : undefined;

  // Gözlük hafif eğimi (blunder şoku veya rook hype)
  const glassesTransform = isBlunder
    ? 'rotate(-2.2 200 165) translate(0, 1.5)'
    : isRookSac
      ? 'translate(0, -1.5)'
      : undefined;

  // Ağız açıkken çene/sakal hafifçe aşağı iner
  const beardTransform = isRookSac
    ? 'translate(0, 6)'
    : mood === 'brilliant' || isBlunder
      ? 'translate(0, 3.5)'
      : undefined;

  const mustacheTransform = isRookSac
    ? 'translate(0, -2.5)'
    : isBlunder
      ? 'translate(0, -1.5)'
      : undefined;

  return (
    <div
      className={`gotham-avatar-wrap mood-${mood}${className ? ` ${className}` : ''}`}
      style={{ width: size, height: size }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 400 400"
        width={size}
        height={size}
        role="img"
        aria-label={ariaLabel}
        className="gotham-avatar-svg"
      >
        <title>{ariaLabel}</title>
        <defs>
          <linearGradient id={browLeftGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#755D54" />
            <stop offset="70%" stopColor="#7F665D" />
            <stop offset="100%" stopColor="#B89485" stopOpacity="0.3" />
          </linearGradient>
          <linearGradient id={browRightGradId} x1="100%" y1="0%" x2="0%" y2="0%">
            <stop offset="0%" stopColor="#755D54" />
            <stop offset="70%" stopColor="#7F665D" />
            <stop offset="100%" stopColor="#B89485" stopOpacity="0.3" />
          </linearGradient>

          <radialGradient id={auraGradId} cx="50%" cy="46%" r="54%">
            <stop offset="0%" stopColor={palette.glow} stopOpacity={isHype || isCheckmate ? '0.45' : '0.22'} />
            <stop offset="70%" stopColor={palette.glow} stopOpacity="0.06" />
            <stop offset="100%" stopColor={palette.base} stopOpacity="0" />
          </radialGradient>

          <clipPath id={hairClipId}>
            <path
              d="M 114 152
                 C 113 122, 118 86, 126 55
                 C 129 44, 134 42, 141 42
                 C 141 31, 144 23, 155 20
                 C 169 16, 183 13, 196 9
                 C 201 7, 206 8, 212 11
                 C 227 15, 245 16, 256 25
                 C 266 33, 270 46, 272 64
                 C 278 92, 286 122, 286 152 Z"
            />
          </clipPath>

          <clipPath id={faceClipId}>
            <path
              d="M 124 152
                 C 125 120, 134 86, 147 71
                 C 155 66, 245 66, 253 71
                 C 266 86, 275 120, 276 152
                 C 275 188, 269 224, 260 250
                 C 254 260, 246 266, 238 271
                 C 225 280, 212 287, 200 288
                 C 188 287, 175 280, 162 271
                 C 154 266, 146 260, 140 250
                 C 131 224, 125 188, 124 152 Z"
            />
          </clipPath>
        </defs>

        {/* Arka Plan + Ruh Hali Aurası */}
        <rect width="400" height="400" fill={palette.base} />
        <rect width="400" height="400" fill={`url(#${auraGradId})`} />

        {/* Hype / Parlak / Şah Mat Arka Kıvılcımları */}
        {(isHype || isCheckmate) && (
          <g className="gotham-bg-sparks" aria-hidden="true">
            <path
              d="M 54 64 L 60 80 L 76 86 L 60 92 L 54 108 L 48 92 L 32 86 L 48 80 Z"
              fill={isRookSac ? '#F0A420' : '#40E0D0'}
              opacity="0.88"
            />
            <path
              d="M 346 58 L 351 71 L 364 76 L 351 81 L 346 94 L 341 81 L 328 76 L 341 71 Z"
              fill={isCheckmate ? '#F0A420' : '#5BE7DF'}
              opacity="0.9"
            />
            <circle cx="72" cy="146" r="5" fill="#F0A420" opacity="0.7" />
            <circle cx="332" cy="136" r="4.5" fill="#5BE7DF" opacity="0.75" />
          </g>
        )}

        {/* Kapüşonlu (Sabit Gövde) */}
        <g id={`${uid}-hoodie`}>
          <path
            d="M 10 400 C 30 364, 62 338, 108 320 L 292 320 C 338 338, 370 364, 390 400 Z"
            fill="#A61113"
          />
          <path
            d="M 16 400 C 36 367, 67 343, 110 326 L 290 326 C 333 343, 364 367, 384 400 Z"
            fill="#7D0809"
          />
          <path
            d="M 148 271
               C 122 275, 107 286, 103 298
               C 82 305, 72 320, 75 335
               C 96 364, 144 385, 200 398
               C 256 385, 304 364, 325 335
               C 328 320, 318 305, 297 298
               C 293 286, 278 275, 252 271 Z"
            fill="#AA1214"
          />
          <path
            d="M 148 275
               C 124 279, 111 289, 107 301
               C 87 308, 78 321, 80 335
               C 101 363, 146 383, 200 396
               C 254 383, 299 363, 320 335
               C 322 321, 313 308, 293 301
               C 289 289, 276 279, 252 275 Z"
            fill="#920B0C"
          />
        </g>

        {/* Boyun */}
        <g id={`${uid}-neck`}>
          <path
            d="M 148 258 L 252 258 L 253 303 L 200 360 L 147 303 Z"
            fill="#F0B391"
          />
          <path
            d="M 148 258
               L 252 258
               L 252 273
               C 238 293, 218 308, 200 308
               C 182 308, 162 293, 148 273 Z"
            fill="#E38973"
          />
        </g>

        {/* Kapüşon İpleri */}
        <g id={`${uid}-drawstrings`}>
          <path
            d="M 159 359 C 159 354, 168 354, 168 359 L 168 400 L 159 400 Z"
            fill="#420405"
          />
          <path
            d="M 239 359 C 239 354, 248 354, 248 359 L 248 400 L 239 400 Z"
            fill="#420405"
          />
        </g>

        {/* Baş Grubu (Mimiğe göre yumuşak baş hareketi) */}
        <g className="gotham-head-group">
          {/* Saç */}
          <g id={`${uid}-hair`}>
            <path
              d="M 114 152
                 C 113 122, 118 86, 126 55
                 C 129 44, 134 42, 141 42
                 C 141 31, 144 23, 155 20
                 C 169 16, 183 13, 196 9
                 C 201 7, 206 8, 212 11
                 C 227 15, 245 16, 256 25
                 C 266 33, 270 46, 272 64
                 C 278 92, 286 122, 286 152 Z"
              fill="#463E3C"
            />
            <path
              d="M 117 152
                 C 117 124, 122 89, 130 58
                 C 132 48, 137 46, 144 45
                 C 144 35, 147 27, 157 24
                 C 171 20, 184 16, 197 12
                 C 202 10, 206 11, 212 14
                 C 226 18, 244 19, 254 28
                 C 263 36, 267 48, 269 66
                 C 275 94, 282 124, 282 152 Z"
              fill="#372F2D"
            />
            <g clipPath={`url(#${hairClipId})`}>
              <path
                d="M 232 14
                   C 226 24, 216 29, 209 36
                   C 204 41, 205 49, 210 55
                   C 213 59, 211 65, 206 69
                   L 220 70
                   C 225 63, 226 55, 223 49
                   C 221 44, 228 41, 238 38
                   C 249 35, 257 30, 261 23
                   L 246 13 Z"
                fill="#504542"
              />
            </g>
          </g>

          {/* Kulaklar */}
          <g id={`${uid}-ears`}>
            <path
              d="M 122 156 C 109 152, 106 164, 110 184 C 114 202, 120 220, 127 221 C 130 221, 131 216, 130 209 Z"
              fill="#E9B092"
            />
            <path
              d="M 119 166 C 113 166, 112 180, 117 194 C 119 201, 122 206, 125 206"
              fill="none"
              stroke="#CE8B6D"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M 278 156 C 291 152, 294 164, 290 184 C 286 202, 280 220, 273 221 C 270 221, 269 216, 270 209 Z"
              fill="#E9B092"
            />
            <path
              d="M 281 166 C 287 166, 288 180, 283 194 C 281 201, 278 206, 275 206"
              fill="none"
              stroke="#CE8B6D"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </g>

          {/* Yüz */}
          <g id={`${uid}-face`}>
            <path
              d="M 124 152
                 C 125 120, 134 86, 147 71
                 C 155 66, 245 66, 253 71
                 C 266 86, 275 120, 276 152
                 C 275 188, 269 224, 260 250
                 C 254 260, 246 266, 238 271
                 C 225 280, 212 287, 200 288
                 C 188 287, 175 280, 162 271
                 C 154 266, 146 260, 140 250
                 C 131 224, 125 188, 124 152 Z"
              fill="#FCE0CE"
            />
            <g clipPath={`url(#${faceClipId})`}>
              <path
                d="M 124 152
                   C 125 188, 131 224, 140 250
                   C 146 260, 154 266, 162 271
                   C 175 280, 188 287, 200 288
                   C 212 287, 225 280, 238 271
                   C 246 266, 254 260, 260 250
                   C 269 224, 275 188, 276 152"
                fill="none"
                stroke="#A6908A"
                strokeWidth="5.5"
                opacity="0.55"
              />
              <ellipse cx="163" cy="161" rx="26" ry="16" fill="#F6BE9F" opacity="0.6" />
              <ellipse cx="237" cy="161" rx="26" ry="16" fill="#F6BE9F" opacity="0.6" />
              {/* Heyecanlı/blunder yanak kızarması */}
              {(isRookSac || isBlunder) && (
                <>
                  <ellipse cx="152" cy="196" rx="18" ry="9" fill="#E87D6B" opacity="0.28" />
                  <ellipse cx="248" cy="196" rx="18" ry="9" fill="#E87D6B" opacity="0.28" />
                </>
              )}
              <path
                d="M 157 206 C 163 190, 237 190, 243 206 C 234 202, 166 202, 157 206 Z"
                fill="#F4C2A9"
                opacity="0.55"
              />
              {/* Alın kırışıklıkları (hata / blunder / aşırı şaşkınlık) */}
              {(isBlunder || isMistake) && (
                <g stroke="#DDA488" strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.7">
                  <path d="M 170 112 Q 200 107 230 112" />
                  <path d="M 178 122 Q 200 118 222 122" />
                </g>
              )}
            </g>
          </g>

          {/* Kaşlar (Mimiklere göre kalkar/çatılır) */}
          <g id={`${uid}-eyebrows`} className="gotham-eyebrows">
            <path
              d="M 136 144 C 147 134, 166 131, 188 139 C 190 142, 188 145, 184 145 C 166 140, 150 141, 138 147 Z"
              fill={`url(#${browLeftGradId})`}
              transform={leftBrowTransform}
              className="gotham-feature-transition"
            />
            <path
              d="M 264 144 C 253 134, 234 131, 212 139 C 210 142, 212 145, 216 145 C 234 140, 250 141, 262 147 Z"
              fill={`url(#${browRightGradId})`}
              transform={rightBrowTransform}
              className="gotham-feature-transition"
            />
          </g>

          {/* Gözler (Doğal kırpma + şaşkınlık/kısılma/parıltı) */}
          <g id={`${uid}-eyes`} className="gotham-eyes">
            {/* Üst göz kapağı çizgileri */}
            <path
              d={isHype || isBlunder ? 'M 146 147 Q 163 140 180 147' : 'M 148 150 Q 163 144 179 150'}
              fill="none"
              stroke="#E0A184"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d={isHype || isBlunder ? 'M 220 147 Q 237 140 254 147' : 'M 221 150 Q 237 144 252 150'}
              fill="none"
              stroke="#E0A184"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {/* Sol Göz */}
            <g className="gotham-eye-blink">
              <path
                d={
                  isHype || isBlunder
                    ? 'M 145 159 C 153 147, 174 147, 182 159 C 175 170, 154 170, 145 159 Z'
                    : isMistake
                      ? 'M 147 160 C 154 154, 173 154, 181 160 C 174 164, 155 164, 147 160 Z'
                      : 'M 147 160 C 154 152, 173 152, 181 160 C 174 166, 155 166, 147 160 Z'
                }
                fill="#FFFFFF"
              />
              <circle
                cx={164 + pupilOffsetX}
                cy={159 + pupilOffsetY}
                r={irisRadius}
                fill={isRookSac ? '#1BB5AE' : '#3E9DC4'}
              />
              <circle
                cx={164 + pupilOffsetX}
                cy={159 + pupilOffsetY}
                r={pupilRadius}
                fill="#1A2932"
              />
              {isHype ? (
                <path
                  d={`M ${168 + pupilOffsetX} ${153 + pupilOffsetY} L ${169.2 + pupilOffsetX} ${156.2 + pupilOffsetY} L ${172.4 + pupilOffsetX} ${157.4 + pupilOffsetY} L ${169.2 + pupilOffsetX} ${158.6 + pupilOffsetY} L ${168 + pupilOffsetX} ${161.8 + pupilOffsetY} L ${166.8 + pupilOffsetX} ${158.6 + pupilOffsetY} L ${163.6 + pupilOffsetX} ${157.4 + pupilOffsetY} L ${166.8 + pupilOffsetX} ${156.2 + pupilOffsetY} Z`}
                  fill="#FFFFFF"
                />
              ) : (
                <circle
                  cx={168 + pupilOffsetX * 0.6}
                  cy={157 + pupilOffsetY * 0.5}
                  r="2.2"
                  fill="#FFFFFF"
                />
              )}
              <path
                d={
                  isHype || isBlunder
                    ? 'M 145 159 C 153 147, 174 147, 182 159'
                    : 'M 147 160 C 154 152, 173 152, 181 160'
                }
                fill="none"
                stroke="#452F27"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>

            {/* Sağ Göz */}
            <g className="gotham-eye-blink">
              <path
                d={
                  isHype || isBlunder
                    ? 'M 218 159 C 226 147, 247 147, 255 159 C 246 170, 225 170, 218 159 Z'
                    : isMistake
                      ? 'M 219 160 C 227 154, 246 154, 253 160 C 245 164, 226 164, 219 160 Z'
                      : 'M 219 160 C 227 152, 246 152, 253 160 C 245 166, 226 166, 219 160 Z'
                }
                fill="#FFFFFF"
              />
              <circle
                cx={236 + pupilOffsetX}
                cy={159 + pupilOffsetY}
                r={irisRadius}
                fill={isRookSac ? '#1BB5AE' : '#3E9DC4'}
              />
              <circle
                cx={236 + pupilOffsetX}
                cy={159 + pupilOffsetY}
                r={pupilRadius}
                fill="#1A2932"
              />
              {isHype ? (
                <path
                  d={`M ${240 + pupilOffsetX} ${153 + pupilOffsetY} L ${241.2 + pupilOffsetX} ${156.2 + pupilOffsetY} L ${244.4 + pupilOffsetX} ${157.4 + pupilOffsetY} L ${241.2 + pupilOffsetX} ${158.6 + pupilOffsetY} L ${240 + pupilOffsetX} ${161.8 + pupilOffsetY} L ${238.8 + pupilOffsetX} ${158.6 + pupilOffsetY} L ${235.6 + pupilOffsetX} ${157.4 + pupilOffsetY} L ${238.8 + pupilOffsetX} ${156.2 + pupilOffsetY} Z`}
                  fill="#FFFFFF"
                />
              ) : (
                <circle
                  cx={240 + pupilOffsetX * 0.6}
                  cy={157 + pupilOffsetY * 0.5}
                  r="2.2"
                  fill="#FFFFFF"
                />
              )}
              <path
                d={
                  isHype || isBlunder
                    ? 'M 218 159 C 226 147, 247 147, 255 159'
                    : 'M 219 160 C 227 152, 246 152, 253 160'
                }
                fill="none"
                stroke="#452F27"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </g>
          </g>

          {/* Burun */}
          <g id={`${uid}-nose`}>
            <path
              d="M 181 193
                 C 181 188, 187 187, 191 189
                 C 194 186, 206 186, 209 189
                 C 213 187, 219 188, 219 193
                 C 219 199, 213 200, 208 199
                 C 205 203, 195 203, 192 199
                 C 187 200, 181 199, 181 193 Z"
              fill="#F2B696"
            />
            <path
              d="M 193 183 C 193 191, 207 191, 207 183 L 204 162 L 196 162 Z"
              fill="#FDE6D7"
              opacity="0.7"
            />
          </g>

          {/* Ağız (11 Ruh Haline Özel İfade) */}
          <g id={`${uid}-mouth`}>
            {isRookSac ? (
              /* THE ROOOOK!! — Geniş açık haykırış / büyük coşku */
              <>
                <path
                  d="M 168 219 C 180 214, 220 214, 232 219 C 234 242, 220 253, 200 253 C 180 253, 166 242, 168 219 Z"
                  fill="#681B1E"
                  stroke="#E5987E"
                  strokeWidth="3.2"
                />
                <path
                  d="M 174 220 Q 200 218 226 220 L 224 227 Q 200 229 176 227 Z"
                  fill="#FFFFFF"
                />
                <ellipse cx="200" cy="245" rx="16" ry="6.5" fill="#C9585A" />
              </>
            ) : mood === 'brilliant' ? (
              /* Parlak Hamle — Hayranlıkla açık "Vay be!" gülümsemesi */
              <>
                <path
                  d="M 171 220 C 182 215, 218 215, 229 220 C 228 240, 216 248, 200 248 C 184 248, 172 240, 171 220 Z"
                  fill="#7A2628"
                  stroke="#EB9E84"
                  strokeWidth="2.8"
                />
                <path
                  d="M 176 221 Q 200 220 224 221 L 222 228 Q 200 230 178 228 Z"
                  fill="#FFFFFF"
                />
                <ellipse cx="200" cy="242" rx="13" ry="4.8" fill="#CF6464" />
              </>
            ) : isBlunder ? (
              /* Büyük Hata — Dehşet / şok içinde açık ters ağız */
              <>
                <path
                  d="M 172 238 C 175 221, 187 217, 200 217 C 213 217, 225 221, 228 238 C 222 245, 211 243, 200 243 C 189 243, 178 245, 172 238 Z"
                  fill="#6E2022"
                  stroke="#E5987E"
                  strokeWidth="2.8"
                />
                <path
                  d="M 179 223 Q 200 220 221 223 L 219 228 Q 200 226 181 228 Z"
                  fill="#FFFFFF"
                />
              </>
            ) : isMistake ? (
              /* Hata — Endişeli gergin yüz buruşturma */
              <>
                <path
                  d="M 174 233 Q 200 220 226 233 Q 200 230 174 233 Z"
                  fill="#8C3836"
                  stroke="#DF9278"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
              </>
            ) : isInaccuracy ? (
              /* Küçük Hata — Çapraz şüpheci "hmm" dudak bükmesi */
              <>
                <path
                  d="M 174 231 Q 196 229 225 222"
                  fill="none"
                  stroke="#B86B56"
                  strokeWidth="4.2"
                  strokeLinecap="round"
                />
                <path
                  d="M 192 235 Q 203 236 212 233"
                  fill="none"
                  stroke="#E8A58C"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </>
            ) : isBook ? (
              /* Açılış Teorisi — Sakin kendinden emin yarım gülümseme */
              <>
                <path
                  d="M 174 224 Q 200 234 226 222"
                  fill="none"
                  stroke="#C97C63"
                  strokeWidth="4.2"
                  strokeLinecap="round"
                />
                <path
                  d="M 183 226 Q 200 231 217 225"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              </>
            ) : mood === 'good' ? (
              /* İyi Hamle — Sıcak dengeli tebessüm */
              <>
                <path
                  d="M 171 222 C 182 219, 218 219, 229 222 C 223 233, 212 238, 200 238 C 188 238, 177 233, 171 222 Z"
                  fill="#F0AA8F"
                />
                <path
                  d="M 176 222 Q 200 223 224 222 C 219 230, 210 232, 200 232 C 190 232, 181 230, 176 222 Z"
                  fill="#FFFFFF"
                />
              </>
            ) : (
              /* Welcome / Great / Best / Checkmate — Orijinal GothamChess geniş mutlu gülümseme */
              <>
                <path
                  d="M 167 221
                     C 178 216, 222 216, 233 221
                     C 226 236, 214 242, 200 242
                     C 186 242, 174 236, 167 221 Z"
                  fill="#F0AA8F"
                />
                <path
                  d="M 172 221
                     Q 200 222 228 221
                     C 222 232, 211 235, 200 235
                     C 189 235, 178 232, 172 221 Z"
                  fill="#FFFFFF"
                />
                <path
                  d="M 185 237 Q 200 240 215 237 Q 200 239 185 237 Z"
                  fill="#F9C5B0"
                />
              </>
            )}
          </g>

          {/* Bıyık ve Sakal (Orijinal SVG, çene hareketiyle uyumlu) */}
          <g id={`${uid}-mustache-and-beard`}>
            <path
              d="M 160 219
                 C 159 208, 175 202, 194 203
                 C 198 203, 199 205, 200 207
                 C 201 205, 202 203, 206 203
                 C 225 202, 241 208, 240 219
                 C 240 222, 238 222, 235 220
                 C 224 215, 212 213, 205 214
                 C 202 214, 201 212, 200 210
                 C 199 212, 198 214, 195 214
                 C 188 213, 176 215, 165 220
                 C 162 222, 160 222, 160 219 Z"
              fill="#4D403D"
              transform={mustacheTransform}
              className="gotham-feature-transition"
            />
            <path
              d="M 159 230
                 L 160 268
                 C 164 277, 184 292, 200 293
                 C 216 292, 236 277, 240 268
                 L 241 230
                 C 235 234, 233 250, 224 259
                 C 219 264, 213 265, 208 265
                 L 208 248
                 L 192 248
                 L 192 265
                 C 187 265, 181 264, 176 259
                 C 167 250, 165 234, 159 230 Z"
              fill="#594B48"
              transform={beardTransform}
              className="gotham-feature-transition"
            />
          </g>

          {/* Ter Damlası (Hata / Büyük Hata) */}
          {(isBlunder || isMistake) && (
            <g className="gotham-sweat-drop" aria-hidden="true">
              <path
                d="M 262 104 C 262 104, 272 118, 272 125 A 10 10 0 1 1 252 125 C 252 118, 262 104, 262 104 Z"
                fill="#64C8F2"
                stroke="#3A98C4"
                strokeWidth="2"
              />
              <circle cx="259" cy="124" r="2.6" fill="#FFFFFF" opacity="0.85" />
            </g>
          )}

          {/* İkonik Beyaz Çerçeveli Gözlük */}
          <g
            id={`${uid}-glasses`}
            transform={glassesTransform}
            className="gotham-glasses gotham-feature-transition"
          >
            <path
              d="M 137 192 Q 162 197 187 190"
              fill="none"
              stroke="#E0A185"
              strokeWidth="3"
              strokeLinecap="round"
              opacity="0.45"
            />
            <path
              d="M 213 190 Q 238 197 263 192"
              fill="none"
              stroke="#E0A185"
              strokeWidth="3"
              strokeLinecap="round"
              opacity="0.45"
            />
            <path d="M 114 150 L 129 146 L 129 158 L 114 157 Z" fill="#CACACA" />
            <path d="M 286 150 L 271 146 L 271 158 L 286 157 Z" fill="#CACACA" />

            <path
              d="M 136 155 C 136 149, 144 147, 160 147 C 178 147, 189 150, 189 160 C 189 175, 180 185, 161 185 C 143 185, 136 177, 136 155 Z"
              fill="#FFFFFF"
              opacity={isHype ? '0.16' : '0.09'}
            />
            <path
              d="M 264 155 C 264 149, 256 147, 240 147 C 222 147, 211 150, 211 160 C 211 175, 220 185, 239 185 C 257 185, 264 177, 264 155 Z"
              fill="#FFFFFF"
              opacity={isHype ? '0.16' : '0.09'}
            />

            {/* Gözlük Camı Işık Parlaması (Parlak / En İyi / Harika / Kitap) */}
            {(isHype || isGreat || mood === 'best' || isBook || isCheckmate) && (
              <g opacity={isHype ? '0.52' : '0.28'} aria-hidden="true">
                <path d="M 146 150 L 157 150 L 143 177 L 138 171 Z" fill="#FFFFFF" />
                <path d="M 222 150 L 233 150 L 219 177 L 214 171 Z" fill="#FFFFFF" />
              </g>
            )}

            <path
              fillRule="evenodd"
              fill="#F5F5F5"
              d="
                M 129 145
                C 146 141, 174 141, 189 146
                C 192 148, 193 151, 195 151
                L 205 151
                C 207 151, 208 148, 211 146
                C 226 141, 254 141, 271 145
                C 272 162, 268 180, 261 186
                C 255 191, 248 192, 239 192
                C 217 192, 207 181, 205 164
                C 204 160, 196 160, 195 164
                C 193 181, 183 192, 161 192
                C 152 192, 145 191, 139 186
                C 132 180, 128 162, 129 145 Z

                M 136 155
                C 136 149, 144 147, 160 147
                C 178 147, 189 150, 189 160
                C 189 175, 180 185, 161 185
                C 143 185, 136 177, 136 155 Z

                M 264 155
                C 264 149, 256 147, 240 147
                C 222 147, 211 150, 211 160
                C 211 175, 220 185, 239 185
                C 257 185, 264 177, 264 155 Z
              "
            />
          </g>
        </g>
      </svg>
    </div>
  );
}
