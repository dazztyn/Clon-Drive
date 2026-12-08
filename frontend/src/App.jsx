import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, getToken, setToken, setUnauthorizedHandler } from './api.js';
import AuthForm from './AuthForm.jsx';
import Drive from './Drive.jsx';
import ItemIcon from './components/ItemIcon.jsx';
import { clearPreviewCache } from './components/preview.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [sessionError, setSessionError] = useState('');
  const [notice, setNotice] = useState(''); // aviso para el login (por ejemplo, sesión expirada)

  const fetchSession = useCallback(() => {
    api
      .get('/auth/me')
      .then(({ data }) => {
        setUser(data.user);
        setSessionError('');
      })
      .catch((err) => {
        // Solo un 401 cierra la sesión (el interceptor ya limpió el token y disparó onUnauthorized).
        // Otros errores (red o 5xx) mantienen el token y permiten reintentar sin cerrar la sesión.
        if (err.response?.status !== 401 && getToken()) {
          setSessionError(errorMessage(err));
        }
      })
      .finally(() => setLoading(false));
  }, []);

  function retrySession() {
    if (!getToken()) return;
    setLoading(true);
    setSessionError('');
    fetchSession();
  }

  // Cuando cualquier petición responde 401 a mitad de sesión (o al validar /auth/me),
  // se vuelve al login con un aviso. Al desmontarse Drive, sus subidas y consultas en curso
  // se detienen solas (ver useUploads).
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearPreviewCache();
      setSessionError('');
      setUser(null);
      setNotice('Tu sesión expiró. Inicia sesión de nuevo.');
    });
    if (getToken()) fetchSession();
    return () => setUnauthorizedHandler(null);
  }, [fetchSession]);

  function handleAuth({ token, user }) {
    setToken(token);
    setSessionError('');
    setNotice('');
    setUser(user);
  }

  function logout() {
    setToken(null);
    clearPreviewCache(); // las imágenes vistas no quedan disponibles para el siguiente usuario
    setSessionError('');
    setUser(null);
  }

  if (loading) return <p className="muted center">Cargando…</p>;
  if (!user && sessionError && getToken()) {
    return (
      <main className="auth">
        <div className="card">
          <h1>Clon Drive</h1>
          <h2>No se pudo verificar la sesión</h2>
          <p className="error" role="alert">{sessionError}</p>
          <div className="row">
            <button type="button" className="primary" onClick={retrySession}>Reintentar</button>
            <button type="button" onClick={logout}>Cerrar sesión</button>
          </div>
        </div>
      </main>
    );
  }
  if (!user) return <AuthForm onAuth={handleAuth} notice={notice} />;

  return (
    <div className="layout">
      <header className="topbar">
        <div className="brand">
          <ItemIcon kind="folder" size="sm" />
          <span>Clon Drive</span>
        </div>
        <div className="row">
          <span className="avatar" aria-hidden="true">{user.username[0].toUpperCase()}</span>
          <span className="username">{user.username}</span>
          <button type="button" onClick={logout}>Cerrar sesión</button>
        </div>
      </header>
      <main className="content">
        <Drive />
      </main>
    </div>
  );
}
