import { createPortal } from 'react-dom';
import { EvilCoachAvatar } from './EvilCoachAvatar';

export type HorrorOverlayBanner = 'none' | 'great' | 'failure' | 'connection_error';

interface HorrorPunishmentOverlayProps {
  punishmentActive: boolean;
  banner: HorrorOverlayBanner;
  solvedCount: number;
  totalPuzzles: number;
}

/**
 * High-contrast monochrome punishment overlay triggered when declining a takeback,
 * showing eerie GREAT / YOU ARE FAILURE stamps and a simulated disconnect screen.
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
      {/* Monochrome CRT vignette */}
      {punishmentActive && banner !== 'connection_error' && (
        <div className="horror-static-vignette" aria-hidden="true" />
      )}

      {/* Puzzle solved stamp */}
      {banner === 'great' && (
        <div
          className="horror-stamp-overlay is-great"
          role="alert"
          aria-live="assertive"
        >
          <div className="horror-stamp-card">
            <EvilCoachAvatar mood="rage_lightning" size={118} />
            <div className="horror-stamp-word" data-text="GREAT">
              GREAT
            </div>
            <div className="horror-stamp-sub">
              {solvedCount} / {totalPuzzles}
            </div>
          </div>
        </div>
      )}

      {/* Puzzle failed stamp */}
      {banner === 'failure' && (
        <div
          className="horror-stamp-overlay is-failure"
          role="alert"
          aria-live="assertive"
        >
          <div className="horror-stamp-card">
            <EvilCoachAvatar mood="rage_lightning" size={142} />
            <div className="horror-stamp-word horror-stamp-word--failure" data-text="YOU ARE FAILURE">
              YOU ARE FAILURE
            </div>
            <div className="horror-stamp-sub">CONNECTION TERMINATED...</div>
          </div>
        </div>
      )}

      {/* Simulated disconnect screen — reload to reset */}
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
              This site can&apos;t be reached
            </h1>
            <p className="site-conn-error-desc">
              <strong>{typeof window !== 'undefined' ? window.location.host || 'localhost' : 'brichess'}</strong>{' '}
              refused to connect.
            </p>
            <p className="site-conn-error-hint">
              Try the following:
            </p>
            <ul className="site-conn-error-list">
              <li>Checking the connection</li>
              <li>Checking the proxy and the firewall</li>
              <li>Reloading the page (F5)</li>
            </ul>
            <div className="site-conn-error-code">ERR_CONNECTION_REFUSED</div>
            <div className="site-conn-error-actions">
              <button
                type="button"
                className="site-conn-reload-btn"
                onClick={() => window.location.reload()}
              >
                Reload
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
