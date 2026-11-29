import type { PieceColor } from '../types/chess';

const ONLINE_SESSION_KEY = 'chess_online_session_v1';

export interface OnlineSessionState {
  mode: 'online';
  roomCode: string;
  playerColor: PieceColor;
  pgn: string;
  resignedBy: PieceColor | null;
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function loadOnlineSession(
  storage: Pick<Storage, 'getItem'> | null = getStorage()
): OnlineSessionState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(ONLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OnlineSessionState> | null;
    if (
      !parsed ||
      parsed.mode !== 'online' ||
      typeof parsed.roomCode !== 'string' ||
      !/^[A-Z0-9]{5}$/.test(parsed.roomCode) ||
      (parsed.playerColor !== 'w' && parsed.playerColor !== 'b') ||
      typeof parsed.pgn !== 'string'
    ) {
      return null;
    }

    const resignedBy =
      parsed.resignedBy === 'w' || parsed.resignedBy === 'b'
        ? parsed.resignedBy
        : null;

    return {
      mode: 'online',
      roomCode: parsed.roomCode,
      playerColor: parsed.playerColor,
      pgn: parsed.pgn,
      resignedBy,
    };
  } catch {
    return null;
  }
}

export function saveOnlineSession(
  state: OnlineSessionState,
  storage: Pick<Storage, 'setItem'> | null = getStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(ONLINE_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Depolama kotası veya gizli mod hatalarında sessizce devam et
  }
}

export function clearOnlineSession(
  storage: Pick<Storage, 'removeItem'> | null = getStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(ONLINE_SESSION_KEY);
  } catch {
    // ignore
  }
}
