import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api.js';
import { ROLE_LABEL } from '../types/roles.js';


export default function ShareDialog({ resource, onClose }) {
  const dialog = useRef(null);
  const [shares, setShares] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState('read');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get('/shares', { params: { resourceType: resource.type, resourceId: resource.id } })
      .then(({ data }) => active && setShares(data.shares))
      .catch((err) => active && setError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [resource.type, resource.id, reloadKey]);

  // POST /shares también sirve para cambiar el rol de alguien que ya tiene acceso
  async function share(targetUsername, targetRole) {
    setError('');
    setBusy(true);
    try {
      await api.post('/shares', {
        resourceType: resource.type,
        resourceId: resource.id,
        username: targetUsername,
        role: targetRole,
      });
      setReloadKey((k) => k + 1);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (await share(username.trim(), role)) setUsername('');
  }

  async function removeShare(s) {
    setError('');
    setBusy(true);
    try {
      await api.delete(`/shares/${s.id}`);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} aria-labelledby="share-title">
      <h2 id="share-title">Compartir «{resource.name}»</h2>
      {resource.type === 'folder' && (
        <p className="muted">Quien agregues tendrá el mismo acceso a todo lo que hay dentro de la carpeta.</p>
      )}

      <form className="row" onSubmit={submit}>
        <input
          aria-label="Nombre de usuario"
          placeholder="Nombre de usuario"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          required
        />
        <select aria-label="Rol" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="read">{ROLE_LABEL.read}</option>
          <option value="edit">{ROLE_LABEL.edit}</option>
        </select>
        <button type="submit" disabled={busy || !username.trim()}>Compartir</button>
      </form>
      <p className="muted hint">Lector: ver y descargar. Editor: además renombrar y eliminar.</p>

      {error && <p className="error" role="alert">{error}</p>}

      <h3>Personas con acceso</h3>
      {shares === null && !error && <p className="muted">Cargando…</p>}
      {shares?.length === 0 && <p className="muted">Todavía no lo compartes con nadie.</p>}
      {shares?.length > 0 && (
        <ul className="shares">
          {shares.map((s) => (
            <li key={s.id}>
              <span className="name">{s.username}</span>
              <select
                aria-label={`Rol de ${s.username}`}
                value={s.role}
                disabled={busy}
                onChange={(e) => share(s.username, e.target.value)}
              >
                <option value="read">{ROLE_LABEL.read}</option>
                <option value="edit">{ROLE_LABEL.edit}</option>
              </select>
              <button type="button" disabled={busy} onClick={() => removeShare(s)}>Quitar</button>
            </li>
          ))}
        </ul>
      )}

      <div className="row end">
        <button type="button" onClick={() => dialog.current.close()}>Listo</button>
      </div>
    </dialog>
  );
}
