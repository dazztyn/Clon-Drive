import { useState } from 'react';
import { ROLE_LABEL, canEdit as roleCanEdit } from './types/roles.js';


export default function ItemRow({ kind, item, role, meta, onOpen, onDownload, onRename, onDelete, onShare }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const isOwner = role === 'owner';
  const canEdit = roleCanEdit(role);
  const icon = kind === 'folder' ? '📁' : '📄';

  function startEditing() {
    setName(item.name);
    setEditing(true);
  }

  async function submitRename(e) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean || clean === item.name) return setEditing(false);
    setBusy(true);
    const ok = await onRename(clean);
    setBusy(false);
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <li className="item-row">
        <form className="row rename" onSubmit={submitRename}>
          <span aria-hidden="true">{icon}</span>
          <input
            aria-label={`Nuevo nombre para ${item.name}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
            maxLength={255}
            autoFocus
          />
          <button type="submit" disabled={busy || !name.trim()}>Guardar</button>
          <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
        </form>
      </li>
    );
  }

  return (
    <li className="item-row">
      {kind === 'folder' ? (
        <button type="button" className="item" onClick={onOpen}>
          <span aria-hidden="true">{icon}</span> <span className="name">{item.name}</span>
        </button>
      ) : (
        <span className="item">
          <span aria-hidden="true">{icon}</span> <span className="name">{item.name}</span>
        </span>
      )}
      {meta && <span className="muted meta">{meta}</span>}
      <span className="actions">
        {!isOwner && <span className="badge">{ROLE_LABEL[role]}</span>}
        {kind === 'file' && (
          <button
            type="button"
            onClick={onDownload}
            disabled={item.status !== 'ready'}
            title={item.status !== 'ready' ? 'El archivo todavía no está listo' : undefined}
          >
            Descargar
          </button>
        )}
        {canEdit && <button type="button" onClick={startEditing}>Renombrar</button>}
        {canEdit && <button type="button" className="danger" onClick={onDelete}>Eliminar</button>}
        {isOwner && <button type="button" onClick={onShare}>Compartir</button>}
      </span>
    </li>
  );
}