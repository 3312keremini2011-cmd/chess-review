import { useEffect, useState } from 'react';
import type { PieceColor } from '../types/chess';
import { SITE_WATERMARK } from '../config/site';
import type { EgoReceiptData } from '../utils/roastEngine';
import {
  renderEgoReceiptCanvas,
  type RenderedReceipt,
} from '../utils/receiptCanvas';
import { ModalDialog } from './ModalDialog';
import { CheckIcon, CopyIcon, SideSwatchIcon } from './Icons';

interface ReceiptShareModalProps {
  open: boolean;
  receiptData: EgoReceiptData | null;
  /** Optional White / Black switcher for Single Game Autopsy */
  sideSwitcher?: {
    side: PieceColor;
    whiteName: string;
    blackName: string;
    onSelectSide: (side: PieceColor) => void;
  } | null;
  onClose: () => void;
}

export function ReceiptShareModal({
  open,
  receiptData,
  sideSwitcher,
  onClose,
}: ReceiptShareModalProps) {
  const [rendered, setRendered] = useState<RenderedReceipt | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [copiedRoast, setCopiedRoast] = useState(false);

  useEffect(() => {
    if (!open || !receiptData) {
      setRendered(null);
      setRenderError(null);
      setShareStatus(null);
      return;
    }

    let cancelled = false;
    setRendering(true);
    setRenderError(null);
    setShareStatus(null);

    renderEgoReceiptCanvas(receiptData)
      .then((res) => {
        if (!cancelled) {
          setRendered(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Could not generate the 9:16 receipt image.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRendering(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, receiptData]);

  const supportsFileShare = (() => {
    if (!rendered || typeof navigator === 'undefined') return false;
    if (typeof navigator.share !== 'function') return false;
    try {
      if (typeof navigator.canShare === 'function') {
        return navigator.canShare({ files: [rendered.file] });
      }
      return true;
    } catch {
      return false;
    }
  })();

  const handleNativeShare = async () => {
    if (!rendered || !receiptData) return;
    setShareStatus(null);
    try {
      await navigator.share({
        files: [rendered.file],
        title: 'My Chess Ego Receipt',
        text: `${receiptData.larpTitle} — ${receiptData.roastLines[0]} (${SITE_WATERMARK})`,
      });
      setShareStatus('Shared successfully!');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setShareStatus(
        'Direct share unavailable here — long-press the image above to save for Instagram Stories.'
      );
    }
  };

  const handleCopyRoast = async () => {
    if (!receiptData) return;
    const text = [
      `Chess Ego Receipt (${receiptData.playerName})`,
      `Diagnosis: ${receiptData.larpTitle}`,
      receiptData.roastLines[0],
      receiptData.roastLines[1] ?? '',
      `Accuracy: ${receiptData.accuracyPct}% | Blunders: ${receiptData.blunders} | Est. Elo: ${receiptData.estimatedElo} | LARP Index: ${receiptData.larpIndexPct}%`,
      SITE_WATERMARK,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopiedRoast(true);
      window.setTimeout(() => setCopiedRoast(false), 1800);
    } catch {
      setShareStatus('Copy failed on this browser.');
    }
  };

  return (
    <ModalDialog
      open={open}
      title="Chess Ego Receipt (9:16)"
      size="md"
      onClose={onClose}
    >
      <div className="receipt-modal-body">
        {sideSwitcher && (
          <div
            className="receipt-side-switcher"
            role="group"
            aria-label="Receipt perspective"
          >
            <button
              type="button"
              className={`hub-pill-btn${sideSwitcher.side === 'w' ? ' active' : ''}`}
              aria-pressed={sideSwitcher.side === 'w'}
              onClick={() => sideSwitcher.onSelectSide('w')}
            >
              <SideSwatchIcon color="w" size={12} />
              <span>{sideSwitcher.whiteName}</span>
            </button>
            <button
              type="button"
              className={`hub-pill-btn${sideSwitcher.side === 'b' ? ' active' : ''}`}
              aria-pressed={sideSwitcher.side === 'b'}
              onClick={() => sideSwitcher.onSelectSide('b')}
            >
              <SideSwatchIcon color="b" size={12} />
              <span>{sideSwitcher.blackName}</span>
            </button>
          </div>
        )}

        <div className="receipt-preview-stage">
          {rendering ? (
            <div className="receipt-loading">Rendering 1080×1920 PNG...</div>
          ) : renderError ? (
            <div className="field-error" role="alert">
              {renderError}
            </div>
          ) : rendered ? (
            <>
              <img
                src={rendered.dataUrl}
                alt={`Chess Ego Receipt for ${receiptData?.playerName ?? 'player'}`}
                className="receipt-preview-img"
              />
              <p className="receipt-save-caption">
                Long-press image to save for Instagram Stories
              </p>
            </>
          ) : null}
        </div>

        {shareStatus && (
          <div className="inline-status" role="status" aria-live="polite">
            {shareStatus}
          </div>
        )}

        {rendered && (
          <div className="receipt-actions-stack">
            {supportsFileShare && (
              <button
                type="button"
                className="hub-cta-primary receipt-share-btn"
                onClick={() => void handleNativeShare()}
              >
                Share Ego Receipt (Stories / Apps)
              </button>
            )}

            <div className="receipt-secondary-row">
              <a
                href={rendered.dataUrl}
                download={rendered.file.name}
                className={`btn btn-with-icon receipt-download-link${
                  supportsFileShare ? '' : ' btn-primary'
                }`}
              >
                <span>Download 9:16 PNG</span>
              </a>

              <button
                type="button"
                className="btn btn-with-icon"
                onClick={() => void handleCopyRoast()}
              >
                {copiedRoast ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                <span>{copiedRoast ? 'Roast Copied' : 'Copy Roast'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
