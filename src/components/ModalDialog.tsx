import { useEffect, useId, useRef, type ReactNode } from 'react';
import { closeDialogSmoothly } from '../core/dialogTransition';
import { CloseIcon } from './Icons';

interface ModalDialogProps {
  open: boolean;
  title: string;
  size?: 'sm' | 'md' | 'lg';
  onClose: () => void;
  children: ReactNode;
}

/**
 * Modern Web Guidance uyumlu yerel <dialog> bileşeni:
 * - showModal() ile üst katman, odak yönetimi ve Esc desteği
 * - closedby="any" + Safari için pointerdown/pointerup dış tıklama yedeği
 * - @starting-style + transition-behavior: allow-discrete + Firefox/Safari çıkış yedeği
 */
export function ModalDialog({
  open,
  title,
  size = 'md',
  onClose,
  children,
}: ModalDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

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

  // Esc / yerel cancel olaylarında çıkış animasyonunu çalıştır
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const onCancel = (e: Event) => {
      e.preventDefault();
      void closeDialogSmoothly(dialog);
    };

    dialog.addEventListener('cancel', onCancel);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
    };
  }, []);

  // Safari / closedby desteğinin olmadığı tarayıcılar için light-dismiss yedeği
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && dialog.open) {
        void closeDialogSmoothly(dialog);
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.removeAttribute('data-closing');
      dialog.returnValue = '';
    }
    onCloseRef.current();
  };

  return (
    <dialog
      ref={dialogRef}
      className={`modal-dialog modal-${size}`}
      aria-labelledby={titleId}
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="modal-header">
        <h1 id={titleId} className="dialog-title">
          {title}
        </h1>
        <button
          type="button"
          className="icon-btn modal-close-btn"
          aria-label="Close"
          onClick={() => {
            if (dialogRef.current) {
              void closeDialogSmoothly(dialogRef.current);
            }
          }}
        >
          <CloseIcon size={15} />
        </button>
      </div>
      <div className="modal-content">{children}</div>
    </dialog>
  );
}
