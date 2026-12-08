import { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import AuthForm from './AuthForm.jsx';
import Drive from './Drive.jsx';
import ItemIcon from './componentes/ItemIcon.jsx';
import { clearPreviewCache } from './componentes/preview.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  useEffect(() => {
    if (!getToken()) return;
    api
      .get('/auth/me')
      .then(({ data }) => setUser(data.user))
      .catch((err) => {
        if (err.response?.status === 401) setToken(null);
      })
      .finally(() => setLoading(false));
  }, []);

  function handleAuth({ token, user }) {
    setToken(token);
    setUser(user);
  }

  function logout() {
    setToken(null);
    clearPreviewCache(); 
    setUser(null);
  }

  if (loading) return <p className="muted center">Cargando…</p>;
  if (!user) return <AuthForm onAuth={handleAuth} />;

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