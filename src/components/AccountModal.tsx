import { useMemo, useState, type FormEvent } from 'react';
import type { PieceColor, TimeCategory } from '../types/chess';
import type { BatchGameInput } from '../types/review';
import { DEFAULT_ELO, TIME_CATEGORY_LABELS } from '../core/eloRating';
import { parsePgnGame, type ParsedPgnGame } from '../core/chessRules';
import {
  getLeaderboard,
  loginUser,
  logoutUser,
  registerUser,
  updateUserProfile,
  type SavedGameRecord,
  type UserProfile,
} from '../services/userStore';
import { ModalDialog } from './ModalDialog';
import { BatchReviewPanel } from './BatchReviewPanel';
import { SideSwatchIcon } from './Icons';

interface AccountModalProps {
  open: boolean;
  user: UserProfile | null;
  onClose: () => void;
  onUserChange: (user: UserProfile | null) => void;
  onOpenChessComUser: (username: string) => void;
  onLoadSavedGame: (
    parsed: ParsedPgnGame,
    perspective: PieceColor,
    autoReview: boolean
  ) => void;
}

const CATEGORIES: ReadonlyArray<TimeCategory | 'puzzle'> = [
  'rapid',
  'blitz',
  'bullet',
  'classical',
  'puzzle',
];

function RatingSparkline({
  points,
}: {
  points: ReadonlyArray<{ rating: number; delta: number }>;
}) {
  if (points.length < 2) {
    return (
      <div className="sparkline-empty">
        Puanlı maç veya bulmaca oynadıkça ELO grafiğiniz burada oluşur.
      </div>
    );
  }

  const ratings = points.map((p) => p.rating);
  const minR = Math.min(...ratings) - 20;
  const maxR = Math.max(...ratings) + 20;
  const range = Math.max(40, maxR - minR);
  const w = 360;
  const h = 84;
  const pad = 8;

  const coords = points.map((p, idx) => {
    const x =
      pad + (idx / Math.max(1, points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.rating - minR) / range) * (h - pad * 2);
    return { x, y, rating: p.rating };
  });

  const pathD = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const areaD = `${pathD} L ${coords[coords.length - 1].x.toFixed(1)} ${h - pad} L ${coords[0].x.toFixed(1)} ${h - pad} Z`;

  return (
    <div className="sparkline-box">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="sparkline-svg"
        role="img"
        aria-label="ELO gelişim grafiği"
      >
        <path d={areaD} fill="var(--accent-soft)" />
        <path
          d={pathD}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r="2.6" fill="var(--accent)" />
        ))}
      </svg>
    </div>
  );
}

export function AccountModal({
  open,
  user,
  onClose,
  onUserChange,
  onOpenChessComUser,
  onLoadSavedGame,
}: AccountModalProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [profileTab, setProfileTab] = useState<
    'overview' | 'history' | 'batch' | 'leaderboard'
  >('overview');
  const [leaderboardCategory, setLeaderboardCategory] = useState<
    TimeCategory | 'puzzle'
  >('rapid');

  // Auth form state
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [chessComLink, setChessComLink] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit profile state
  const [editDisplayName, setEditDisplayName] = useState(
    user?.displayName ?? ''
  );
  const [editChessCom, setEditChessCom] = useState(
    user?.chessComUsername ?? ''
  );
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  const leaderboard = useMemo(
    () => (open ? getLeaderboard(leaderboardCategory) : []),
    [open, leaderboardCategory, user]
  );

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const res = await loginUser({ identifier, password });
      if (!res.ok) {
        setAuthError(res.error);
        return;
      }
      onUserChange(res.user);
      setEditDisplayName(res.user.displayName);
      setEditChessCom(res.user.chessComUsername ?? '');
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSubmitting(true);
    try {
      const res = await registerUser({
        username,
        email,
        password,
        chessComUsername: chessComLink || undefined,
      });
      if (!res.ok) {
        setAuthError(res.error);
        return;
      }
      onUserChange(res.user);
      setEditDisplayName(res.user.displayName);
      setEditChessCom(res.user.chessComUsername ?? '');
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const updated = updateUserProfile(user.id, {
      displayName: editDisplayName,
      chessComUsername: editChessCom,
    });
    if (updated) {
      onUserChange(updated);
      setProfileSavedMsg('Profil güncellendi.');
      window.setTimeout(() => setProfileSavedMsg(null), 1800);
    }
  };

  const handleLogout = () => {
    logoutUser();
    onUserChange(null);
    setProfileTab('overview');
  };

  const handleReplaySavedGame = (rec: SavedGameRecord, autoReview: boolean) => {
    const parsed = parsePgnGame(rec.pgn, rec.mode);
    if (!parsed) return;
    onLoadSavedGame(parsed, rec.playerColor, autoReview);
    onClose();
  };

  if (!user) {
    return (
      <ModalDialog
        open={open}
        title={authMode === 'login' ? 'Hesaba Giriş Yap' : 'Yeni Hesap Oluştur'}
        size="sm"
        onClose={onClose}
      >
        <div className="modal-tabs" role="tablist" aria-label="Hesap işlemleri">
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'login'}
            className="modal-tab-btn"
            onClick={() => {
              setAuthMode('login');
              setAuthError(null);
            }}
          >
            Giriş Yap
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'register'}
            className="modal-tab-btn"
            onClick={() => {
              setAuthMode('register');
              setAuthError(null);
            }}
          >
            Kayıt Ol
          </button>
        </div>

        {authMode === 'login' ? (
          <form className="modal-stack" onSubmit={handleLogin}>
            <div className="form-field">
              <label htmlFor="signin-identifier" className="form-label">
                Kullanıcı Adı veya E-posta
              </label>
              <input
                id="signin-identifier"
                name="username"
                type="text"
                className="text-input"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                autoComplete="username"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                enterKeyHint="next"
                required
                autoFocus
              />
            </div>

            <div className="form-field">
              <label htmlFor="signin-password" className="form-label">
                Parola
              </label>
              <div className="password-field">
                <input
                  id="signin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="text-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-pressed={showPassword}
                >
                  {showPassword ? 'Gizle' : 'Göster'}
                </button>
              </div>
            </div>

            {authError && (
              <div className="field-error" role="alert">
                {authError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? 'Giriş yapılıyor...' : 'Giriş Yap'}
            </button>
          </form>
        ) : (
          <form className="modal-stack" onSubmit={handleRegister}>
            <div className="form-field">
              <label htmlFor="signup-username" className="form-label">
                Kullanıcı Adı
              </label>
              <input
                id="signup-username"
                name="username"
                type="text"
                className="text-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                placeholder="ör. kerem_chess"
                minLength={3}
                maxLength={24}
                enterKeyHint="next"
                required
                autoFocus
              />
            </div>

            <div className="form-field">
              <label htmlFor="signup-email" className="form-label">
                E-posta
              </label>
              <input
                id="signup-email"
                name="email"
                type="email"
                className="text-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                spellCheck={false}
                placeholder="ornek@eposta.com"
                enterKeyHint="next"
                required
              />
            </div>

            <div className="form-field">
              <label htmlFor="signup-password" className="form-label">
                Parola (en az 6 karakter)
              </label>
              <div className="password-field">
                <input
                  id="signup-password"
                  name="new-password"
                  type={showPassword ? 'text' : 'password'}
                  className="text-input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  enterKeyHint="next"
                  required
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-pressed={showPassword}
                >
                  {showPassword ? 'Gizle' : 'Göster'}
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="signup-chesscom" className="form-label">
                Chess.com Kullanıcı Adı (isteğe bağlı)
              </label>
              <input
                id="signup-chesscom"
                name="chesscom"
                type="text"
                className="text-input"
                value={chessComLink}
                onChange={(e) => setChessComLink(e.target.value)}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="none"
                placeholder="Chess.com profilini bağla"
                enterKeyHint="done"
              />
            </div>

            {authError && (
              <div className="field-error" role="alert">
                {authError}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting
                ? 'Oluşturuluyor...'
                : `Hesap Oluştur (${DEFAULT_ELO} ELO)`}
            </button>
          </form>
        )}
      </ModalDialog>
    );
  }

  const loadLocalBatchGames = async (count: number): Promise<BatchGameInput[]> =>
    user.games
      .filter((g) => Boolean(g.pgn))
      .slice(0, count)
      .map((g) => ({
        id: g.id,
        pgn: g.pgn,
        playerColor: g.playerColor,
        playerName: user.displayName,
        opponentName: g.opponentName,
        playerElo: g.eloBefore,
        opponentElo: g.opponentElo,
        outcome: g.outcome,
        timeControlLabel: g.timeControlLabel,
        playedAt: g.playedAt,
        opening: g.opening,
        source: g.mode,
      }));

  return (
    <ModalDialog
      open={open}
      title="Oyuncu Profili & ELO"
      size="lg"
      onClose={onClose}
    >
      <div className="modal-stack">
        <div className="user-banner">
          <div
            className="user-avatar-lg"
            style={{ backgroundColor: user.avatarColor }}
            aria-hidden="true"
          >
            {user.displayName.slice(0, 2).toUpperCase()}
          </div>
          <div className="user-banner-info">
            <div className="user-banner-name">{user.displayName}</div>
            <div className="user-banner-sub">
              @{user.username} · {user.stats.wins}G / {user.stats.draws}B /{' '}
              {user.stats.losses}M
              {user.chessComUsername && (
                <>
                  {' '}
                  ·{' '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      onClose();
                      onOpenChessComUser(user.chessComUsername!);
                    }}
                  >
                    Chess.com: {user.chessComUsername}
                  </button>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={handleLogout}
          >
            Çıkış Yap
          </button>
        </div>

        <div className="modal-tabs" role="tablist" aria-label="Profil sekmeleri">
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'overview'}
            className="modal-tab-btn"
            onClick={() => setProfileTab('overview')}
          >
            ELO & İstatistik
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'history'}
            className="modal-tab-btn"
            onClick={() => setProfileTab('history')}
          >
            Maç Geçmişi ({user.games.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'batch'}
            className="modal-tab-btn"
            onClick={() => setProfileTab('batch')}
          >
            Toplu Analiz
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'leaderboard'}
            className="modal-tab-btn"
            onClick={() => setProfileTab('leaderboard')}
          >
            Sıralama
          </button>
        </div>

        {profileTab === 'overview' && (
          <div className="modal-stack">
            <div className="cc-stats-grid">
              {CATEGORIES.map((cat) => (
                <div key={cat} className="cc-stat-card">
                  <div className="cc-stat-label">
                    {TIME_CATEGORY_LABELS[cat]}
                  </div>
                  <div className="cc-stat-value">{user.ratings[cat]}</div>
                  <div className="cc-stat-sub">
                    {cat === 'puzzle'
                      ? `${user.stats.puzzlesSolved} çözüldü · seri ${user.stats.bestPuzzleStreak}`
                      : `${user.gamesByCategory[cat]} puanlı maç`}
                  </div>
                </div>
              ))}
            </div>

            <RatingSparkline points={user.ratingHistory} />

            <form className="profile-edit-form" onSubmit={handleSaveProfile}>
              <div className="profile-edit-grid">
                <div className="form-field">
                  <label htmlFor="edit-display-name" className="form-label">
                    Görünen Ad
                  </label>
                  <input
                    id="edit-display-name"
                    type="text"
                    className="text-input"
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    maxLength={32}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="edit-chesscom" className="form-label">
                    Chess.com Kullanıcı Adı
                  </label>
                  <input
                    id="edit-chesscom"
                    type="text"
                    className="text-input"
                    value={editChessCom}
                    onChange={(e) => setEditChessCom(e.target.value)}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                  />
                </div>
              </div>
              <div className="profile-edit-footer">
                <button type="submit" className="btn btn-sm btn-primary">
                  Değişiklikleri Kaydet
                </button>
                {profileSavedMsg && (
                  <span className="inline-status" role="status">
                    {profileSavedMsg}
                  </span>
                )}
              </div>
            </form>
          </div>
        )}

        {profileTab === 'history' && (
          <div className="cc-games-list">
            {user.games.length === 0 ? (
              <div className="empty-state">
                Henüz tamamlanmış maçınız yok. Online, Bot veya Yerel modda
                oynadığınız oyunlar burada arşivlenir.
              </div>
            ) : (
              user.games.map((g) => (
                <div key={g.id} className="cc-game-row">
                  <span
                    className={`outcome-bar ${g.outcome}`}
                    aria-label={g.outcome}
                  />
                  <div className="cc-game-info">
                    <div className="cc-game-players">
                      <span className="cc-player-inline is-me">
                        <SideSwatchIcon color={g.playerColor} size={12} />
                        <span>{user.displayName}</span>
                      </span>
                      <span className="muted">vs</span>
                      <span>
                        {g.opponentName}
                        {g.opponentElo ? (
                          <span className="muted"> ({g.opponentElo})</span>
                        ) : null}
                      </span>
                      {g.eloDelta !== undefined && (
                        <span
                          className={`elo-delta ${
                            g.eloDelta > 0
                              ? 'pos'
                              : g.eloDelta < 0
                                ? 'neg'
                                : 'flat'
                          }`}
                        >
                          {g.eloDelta >= 0 ? `+${g.eloDelta}` : g.eloDelta}
                        </span>
                      )}
                    </div>
                    <div className="cc-game-meta">
                      <span className="tag-pill">{g.timeControlLabel}</span>
                      <span>{g.movesCount} hamle</span>
                      {g.opening && <span className="muted">· {g.opening}</span>}
                    </div>
                  </div>
                  <div className="cc-game-actions">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!g.pgn}
                      onClick={() => handleReplaySavedGame(g, false)}
                    >
                      Aç
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={!g.pgn}
                      onClick={() => handleReplaySavedGame(g, true)}
                    >
                      Analiz
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {profileTab === 'batch' && (
          <BatchReviewPanel
            playerName={user.displayName}
            availableGamesCount={user.games.filter((g) => Boolean(g.pgn)).length}
            loadGames={loadLocalBatchGames}
            onOpenSingleReview={(parsed, perspective) => {
              onLoadSavedGame(parsed, perspective, true);
              onClose();
            }}
          />
        )}

        {profileTab === 'leaderboard' && (
          <div className="modal-stack">
            <div className="cc-filter-group" role="group" aria-label="Sıralama kategorisi">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`chip-btn${leaderboardCategory === cat ? ' active' : ''}`}
                  aria-pressed={leaderboardCategory === cat}
                  onClick={() => setLeaderboardCategory(cat)}
                >
                  {TIME_CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
            <table className="leaderboard-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Oyuncu</th>
                  <th>ELO</th>
                  <th>G / B / M</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((entry, idx) => (
                  <tr
                    key={entry.id}
                    className={entry.id === user.id ? 'is-current' : undefined}
                  >
                    <td className="mono">{idx + 1}</td>
                    <td>
                      <span className="lb-player">
                        <span
                          className="lb-dot"
                          style={{ backgroundColor: entry.avatarColor }}
                          aria-hidden="true"
                        />
                        {entry.displayName}{' '}
                        <span className="muted">@{entry.username}</span>
                      </span>
                    </td>
                    <td className="mono strong">{entry.rating}</td>
                    <td className="mono muted">
                      {entry.wins}/{entry.draws}/{entry.losses}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
