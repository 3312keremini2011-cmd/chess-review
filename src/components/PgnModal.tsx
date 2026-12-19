import {
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  isValidFen,
  parsePgnGame,
  type ParsedPgnGame,
} from '../core/chessRules';
import { ModalDialog } from './ModalDialog';

interface PgnModalProps {
  open: boolean;
  currentPgn: string;
  currentFen: string;
  hasMoves: boolean;
  onClose: () => void;
  onImportPgn: (parsed: ParsedPgnGame, autoReview: boolean) => void;
  onImportFen: (fen: string) => void;
}

const SAMPLE_PGN = `[Event "Sample Italian Game"]
[White "White"]
[Black "Black"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Bxd2+ 8. Nbxd2 d5 9. exd5 Nxd5 10. Qb3 Nce7 11. O-O O-O 1-0`;

export function PgnModal({
  open,
  currentPgn,
  currentFen,
  hasMoves,
  onClose,
  onImportPgn,
  onImportFen,
}: PgnModalProps) {
  const pgnInputId = useId();
  const fenInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'import' | 'export'>('import');
  const [pgnText, setPgnText] = useState('');
  const [fenText, setFenText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPgnText(reader.result);
      }
    };
    reader.onerror = () => {
      setError('Could not read the PGN file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportSubmit = (autoReview: boolean) => {
    setError(null);
    const trimmed = pgnText.trim();
    if (!trimmed) {
      setError('Please paste PGN text or choose a .pgn file.');
      return;
    }

    const parsed = parsePgnGame(trimmed, 'pgn');
    if (!parsed) {
      setError(
        'Invalid PGN format. Make sure moves use standard chess notation.'
      );
      return;
    }

    onImportPgn(parsed, autoReview);
    setPgnText('');
    onClose();
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleImportSubmit(false);
  };

  const handleLoadFen = () => {
    setError(null);
    const trimmed = fenText.trim();
    if (!isValidFen(trimmed)) {
      setError('Invalid FEN position.');
      return;
    }
    onImportFen(trimmed);
    setFenText('');
    onClose();
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(`${label} copied`);
    } catch {
      setCopyFeedback('Copy failed');
    }
    window.setTimeout(() => setCopyFeedback(null), 1800);
  };

  const handleDownloadPgn = () => {
    const blob = new Blob([currentPgn], {
      type: 'application/x-chess-pgn;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brichess-game-${new Date().toISOString().slice(0, 10)}.pgn`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <ModalDialog
      open={open}
      title="PGN & FEN Tools"
      size="md"
      onClose={onClose}
    >
      <div className="modal-tabs" role="tablist" aria-label="PGN tabs">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'import'}
          className="modal-tab-btn"
          onClick={() => {
            setTab('import');
            setError(null);
          }}
        >
          Import PGN / FEN
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'export'}
          className="modal-tab-btn"
          onClick={() => {
            setTab('export');
            setError(null);
          }}
        >
          Export
        </button>
      </div>

      {tab === 'import' ? (
        <form className="modal-stack" onSubmit={handleFormSubmit} noValidate>
          <div className="pgn-upload-row">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pgn,.txt,application/x-chess-pgn,text/plain"
              className="sr-only"
              onChange={handleFileChange}
            />
            <button
              type="button"
              className="btn"
              onClick={() => fileInputRef.current?.click()}
            >
              Choose .pgn File
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setPgnText(SAMPLE_PGN);
                setError(null);
              }}
            >
              Load Sample PGN
            </button>
          </div>

          <div className="form-field">
            <label htmlFor={pgnInputId} className="form-label">
              PGN Text
            </label>
            <textarea
              id={pgnInputId}
              className="text-area mono"
              rows={7}
              value={pgnText}
              onChange={(e) => {
                setPgnText(e.target.value);
                if (error) setError(null);
              }}
              placeholder='[White "Player 1"]&#10;[Black "Player 2"]&#10;&#10;1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...'
              spellCheck={false}
            />
          </div>

          {error && (
            <div className="field-error" role="alert">
              {error}
            </div>
          )}

          <div className="modal-actions-row">
            <button
              type="submit"
              className="btn"
              disabled={!pgnText.trim()}
            >
              Load on Board
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!pgnText.trim()}
              onClick={() => handleImportSubmit(true)}
            >
              Load &amp; Run Match Autopsy
            </button>
          </div>

          <div className="modal-divider" />

          <div className="form-field">
            <label htmlFor={fenInputId} className="form-label">
              Or Load Custom FEN Position
            </label>
            <div className="inline-input-row">
              <input
                id={fenInputId}
                type="text"
                className="text-input mono"
                value={fenText}
                onChange={(e) => {
                  setFenText(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
                spellCheck={false}
                autoComplete="off"
              />
              <button
                type="button"
                className="btn"
                onClick={handleLoadFen}
                disabled={!fenText.trim()}
              >
                Load FEN
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="modal-stack">
          <div className="form-field">
            <span className="form-label">Current Game PGN</span>
            <textarea
              className="text-area mono"
              rows={7}
              readOnly
              value={currentPgn}
            />
            <div className="modal-actions-row">
              <button
                type="button"
                className="btn"
                onClick={() => handleCopy(currentPgn, 'PGN')}
              >
                Copy PGN
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadPgn}
                disabled={!hasMoves}
              >
                Download .pgn
              </button>
            </div>
          </div>

          <div className="form-field">
            <span className="form-label">Current Position FEN</span>
            <div className="inline-input-row">
              <input
                type="text"
                className="text-input mono"
                readOnly
                value={currentFen}
              />
              <button
                type="button"
                className="btn"
                onClick={() => handleCopy(currentFen, 'FEN')}
              >
                Copy
              </button>
            </div>
          </div>

          {copyFeedback && (
            <div className="inline-status" role="status" aria-live="polite">
              {copyFeedback}
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
