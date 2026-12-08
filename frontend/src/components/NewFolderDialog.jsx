import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api.js';

export default function NewFolderDialog({ parentId, parentName, onCreated, onClose }) {
  const dialog = useRef(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.post('/folders', { name: name.trim(), parentId });
      onCreated();
      dialog.current.close();
    } catch (err) {

      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="dialog dialog-sm" onClose={onClose} aria-labelledby="new-folder-title">
      <h2 id="new-folder-title">Nueva carpeta</h2>
      <p className="muted">Se creará en «{parentName}».</p>
      <form className="dialog-form" onSubmit={submit}>
        <input
          aria-label="Nombre de la carpeta"
          placeholder="Nombre de la carpeta"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={255}
          required
        />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row end">
          <button type="button" onClick={() => dialog.current.close()}>Cancelar</button>
          <button type="submit" disabled={busy || !name.trim()}>Crear</button>
        </div>
      </form>
    </dialog>
  );
}
