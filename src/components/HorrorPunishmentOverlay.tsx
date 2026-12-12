import { createPortal } from 'react-dom';
import { GothamCoachAvatar } from './GothamCoachAvatar';

export type HorrorOverlayBanner = 'none' | 'great' | 'failure' | 'connection_error';

interface HorrorPunishmentOverlayProps {
  punishmentActive: boolean;
  banner: HorrorOverlayBanner;
  solvedCount: number;
  totalPuzzles: number;
}

/**
 * Hayır denildiğinde devreye giren siyah-beyaz yüksek kontrastlı korku atmosferi,
 * her bulmaca sonrası ürkütücü "GREAT" ekranı, başarısızlıkta "YOU ARE FAILURE"
 * ve ardından sayfayı yenilemeyi gerektiren gerçekçi site bağlantı hatası ekranı.
 */
export function HorrorPunishmentOverlay({
  punishmentActive,
  banner,
  solvedCount,
  totalPuzzles,
}: HorrorPunishmentOverlayProps) {
  if (typeof document === 'undefined') return null;
  if (!punishmentActive && banner === 'none') return null;

  return createPortal(
    <>
      {/* Siyah-beyaz yüksek kontrastlı CRT/Statik korku katmanı */}
      {punishmentActive && banner !== 'connection_error' && (
        <div className="horror-static-vignette" aria-hidden="true" />
      )}

      {/* Bulmaca çözüldü: Ürkütücü GREAT */}
      {banner === 'great' && (
        <div
          className="horror-stamp-overlay is-great"
          role="alert"
          aria-live="assertive"
        >
          <div className="horror-stamp-card">
            <GothamCoachAvatar mood="rage_lightning" size={118} />
            <div className="horror-stamp-word" data-text="GREAT">
              GREAT
            </div>
            <div className="horror-stamp-sub">
              {solvedCount} / {totalPuzzles}
            </div>
          </div>
        </div>
      )}

      {/* Bulmaca başarısız: Ürkütücü YOU ARE FAILURE */}
      {banner === 'failure' && (
        <div
          className="horror-stamp-overlay is-failure"
          role="alert"
          aria-live="assertive"
        >
          <div className="horror-stamp-card">
            <GothamCoachAvatar mood="rage_lightning" size={142} />
            <div className="horror-stamp-word horror-stamp-word--failure" data-text="YOU ARE FAILURE">
              YOU ARE FAILURE
            </div>
            <div className="horror-stamp-sub">BAĞLANTI KESİLİYOR...</div>
          </div>
        </div>
      )}

      {/* Site Bağlantı Hatası — Düzelmesi için sayfa yenileme (Refresh) gerekir */}
      {banner === 'connection_error' && (
        <div
          className="site-conn-error-screen"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="conn-err-title"
        >
          <div className="site-conn-error-box">
            <svg
              className="site-conn-error-icon"
              viewBox="0 0 48 48"
              width="48"
              height="48"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M10 10h28v28H10z" />
              <path d="M18 20h.01M30 20h.01" strokeWidth="4" />
              <path d="M18 31c2-2.5 10-2.5 12 0" />
            </svg>
            <h1 id="conn-err-title" className="site-conn-error-title">
              Bu siteye ulaşılamıyor
            </h1>
            <p className="site-conn-error-desc">
              <strong>{typeof window !== 'undefined' ? window.location.host || 'localhost' : 'chess'}</strong>{' '}
              bağlanmayı reddetti.
            </p>
            <p className="site-conn-error-hint">
              Aşağıdakileri deneyin:
            </p>
            <ul className="site-conn-error-list">
              <li>Bağlantıyı kontrol edin</li>
              <li>Proxy ve güvenlik duvarını kontrol edin</li>
              <li>Sayfayı yenileyin (F5)</li>
            </ul>
            <div className="site-conn-error-code">ERR_CONNECTION_REFUSED</div>
            <div className="site-conn-error-actions">
              <button
                type="button"
                className="site-conn-reload-btn"
                onClick={() => window.location.reload()}
              >
                Yeniden Yükle
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
