import { useEffect, useState } from 'react';
import { api, getToken, setToken, setUnauthorizedHandler } from './api.js';
import AuthForm from './AuthForm.jsx';
import Drive from './Drive.jsx';
import ItemIcon from './components/ItemIcon.jsx';
import { clearPreviewCache } from './components/preview.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [notice, setNotice] = useState(''); // aviso para el login (por ejemplo, sesión expirada)

  // Si hay un token guardado, se valida contra la API antes de mostrar la app.
  // Si responde 401, el interceptor de api.js ya borra el token.
  useEffect(() => {
    if (!getToken()) return;
    api
      .get('/auth/me')
      .then(({ data }) => setUser(data.user))
      .catch(() => {}) // 401: el interceptor ya limpió el token; otro error: se muestra el login
      .finally(() => setLoading(false));
  }, []);

  // Cuando cualquier petición responde 401 a mitad de sesión, se vuelve al login con un aviso.
  // Al desmontarse Drive, sus subidas y consultas en curso se detienen solas (ver useUploads).
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearPreviewCache();
      setUser(null);
      setNotice('Tu sesión expiró. Inicia sesión de nuevo.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  function handleAuth({ token, user }) {
    setToken(token);
    setNotice('');
    setUser(user);
  }

  function logout() {
    setToken(null);
    clearPreviewCache(); // las imágenes vistas no quedan disponibles para el siguiente usuario
    setUser(null);
  }

  if (loading) return <p className="muted center">Cargando…</p>;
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
