import { useEffect, useRef } from 'react';
import type { PieceColor, PromotionPiece } from '../types/chess';
import { closeDialogSmoothly } from '../core/dialogTransition';
import { PieceIcon } from './PieceIcon';

interface PromotionDialogProps {
  open: boolean;
  color: PieceColor;
  onSelect: (piece: PromotionPiece) => void;
  onCancel: () => void;
}

const PROMOTION_OPTIONS: { piece: PromotionPiece; label: string }[] = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
];

export function PromotionDialog({
  open,
  color,
  onSelect,
  onCancel,
}: PromotionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.removeAttribute('data-closing');
      dialog.showModal();
    } else if (!open && dialog.open) {
      void closeDialogSmoothly(dialog);
    }
  }, [open]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const val = dialog.returnValue as PromotionPiece | '';
    dialog.returnValue = '';

    if (val === 'q' || val === 'r' || val === 'b' || val === 'n') {
      onSelect(val);
    } else {
      onCancel();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="promotion-dialog-title"
      onClose={handleClose}
    >
      <div className="dialog-body">
        <h1 id="promotion-dialog-title" className="dialog-title">
          Choose Promotion Piece
        </h1>
        <form method="dialog" className="promo-grid">
          {PROMOTION_OPTIONS.map((opt, idx) => (
            <button
              key={opt.piece}
              type="submit"
              value={opt.piece}
              className="promo-option"
              autoFocus={idx === 0}
            >
              <span className="promo-piece-box">
                <PieceIcon type={opt.piece} color={color} />
              </span>
              <span>{opt.label}</span>
            </button>
          ))}
        </form>
        <form method="dialog">
          <button type="submit" value="" className="btn" style={{ width: '100%' }}>
            Cancel
          </button>
        </form>
      </div>
    </dialog>
  );
}
