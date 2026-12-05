import React, { useEffect, useState } from 'react';

const BG_STORAGE_KEY = 'sara_login_bg_v1';

interface LoginScreenProps {
  onLoginSuccess: (token: string, userId: string) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [envOverride, setEnvOverride] = useState(false);

  const [userId, setUserId] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [localWallpaper] = useState<string>(() => {
    try {
      return localStorage.getItem(BG_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [serverWallpaper, setServerWallpaper] = useState('');
  const [serverLogo, setServerLogo] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          envOverride?: boolean;
          loginWallpaper?: string;
          logoDataUrl?: string;
        }) => {
          if (!active) return;
          setConfigured(Boolean(data.configured));
          setEnvOverride(Boolean(data.envOverride));
          if (data.loginWallpaper) setServerWallpaper(data.loginWallpaper);
          if (data.logoDataUrl) setServerLogo(data.logoDataUrl);
        }
      )
      .catch(() => {
        if (!active) return;
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeWallpaper = serverWallpaper || localWallpaper;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanUser = userId.trim();
    if (!cleanUser || !password) {
      setErrorMsg('Please enter User ID and Password.');
      return;
    }
    if (!configured && password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (!configured && password.length < 4) {
      setErrorMsg('Password must be at least 4 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = configured ? '/api/auth/login' : '/api/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: cleanUser, password }),
      });
      const data = (await res.json()) as { token?: string; userId?: string; error?: string };
      if (!res.ok || !data.token) {
        setErrorMsg(data.error || 'Authentication failed.');
        return;
      }
      onLoginSuccess(data.token, data.userId || cleanUser);
    } catch {
      setErrorMsg('Unable to reach server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="login-screen"
      style={
        activeWallpaper
          ? {
              backgroundImage: `url(${activeWallpaper})`,
              backgroundPosition: 'center center',
              backgroundRepeat: 'no-repeat',
              backgroundSize: 'cover',
              backgroundColor: '#071329',
            }
          : undefined
      }
    >
      <div
        className="login-overlay"
        style={
          activeWallpaper
            ? { background: 'rgba(7, 19, 41, 0.35)', backdropFilter: 'none' }
            : undefined
        }
      />

      <div className="login-card">
        <div className="login-logo" style={{ overflow: 'hidden' }}>
          {serverLogo ? (
            <img
              src={serverLogo}
              alt="SARA Logo"
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
          ) : (
            <>
              S<span>SARA</span>
            </>
          )}
        </div>
        <h2>SARA ONLINE STORE</h2>
        <p className="sub">
          {statusLoading
            ? 'Checking portal access...'
            : configured
              ? 'Invoice & Reporting Management Portal'
              : 'First-Time Admin Credentials Setup'}
        </p>

        {errorMsg ? <div className="error-msg">{errorMsg}</div> : null}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>User ID</label>
            <input
              type="text"
              placeholder="Enter User ID"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              autoComplete="username"
              required
            />
          </div>

          <div className="form-group">
            <label>{configured ? 'Password' : 'Create Admin Password'}</label>
            <input
              type="password"
              placeholder={configured ? 'Enter Password' : 'Minimum 4 characters'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={configured ? 'current-password' : 'new-password'}
              required
            />
          </div>

          {!configured && !statusLoading ? (
            <div className="form-group">
              <label>Confirm Password</label>
              <input
                type="password"
                placeholder="Re-enter Password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </div>
          ) : null}

          <button
            type="submit"
            className="btn-login"
            disabled={submitting || statusLoading}
          >
            {submitting
              ? 'PLEASE WAIT...'
              : configured
                ? 'LOGIN TO SYSTEM'
                : 'SAVE CREDENTIALS & LOGIN'}
          </button>
        </form>

        <div className="login-hint">
          {configured
            ? envOverride
              ? 'Credentials verified via server environment.'
              : 'Live Multi-User Sync & Google Sheets Auto-Save'
            : 'Create your User ID & Password once to lock portal access.'}
        </div>
      </div>
    </div>
  );
};
