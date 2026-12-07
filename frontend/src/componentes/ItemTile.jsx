import { useEffect, useRef, useState } from 'react';
import { ROLE_LABEL, canEdit as roleCanEdit } from '../types/roles.js';
import ItemIcon from './ItemIcon.jsx';

export default function ItemTile({ kind, item, role, details, onOpen, onDownload, onRename, onDelete, onShare }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [busy, setBusy] = useState(false);
  const tileRef = useRef(null);
  const moreRef = useRef(null);
  const isOwner = role === 'owner';
  const canEdit = roleCanEdit(role);
  const ready = kind === 'folder' || item.status === 'ready';

  useEffect(() => {
    if (!menuOpen) return;
    tileRef.current.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    const onPointerDown = (e) => {
      if (!tileRef.current.contains(e.target)) setMenuOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      moreRef.current?.focus();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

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

  const options = [
    kind === 'folder' && { label: 'Abrir', action: onOpen },
    kind === 'file' && { label: 'Descargar', action: onDownload, disabled: !ready },
    canEdit && { label: 'Renombrar', action: startEditing },
    isOwner && { label: 'Compartir', action: onShare },
    canEdit && { label: 'Eliminar', action: onDelete, danger: true },
  ].filter(Boolean);

  function choose(option) {
    setMenuOpen(false);
    option.action();
  }

  const className = ['tile', menuOpen && 'menu-open', !ready && 'not-ready'].filter(Boolean).join(' ');

  return (
    <li ref={tileRef} className={className}>
      {editing ? (
        <div className="tile-main">
          <ItemIcon kind={kind} item={item} />
          <form className="tile-rename" onSubmit={submitRename}>
            <input
              aria-label={`Nuevo nombre para ${item.name}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
              maxLength={255}
              autoFocus
            />
            <div className="row">
              <button type="submit" disabled={busy || !name.trim()}>Guardar</button>
              <button type="button" onClick={() => setEditing(false)}>Cancelar</button>
            </div>
          </form>
        </div>
      ) : (
        <button
          type="button"
          className="tile-main"
          onClick={kind === 'folder' ? onOpen : () => setMenuOpen((open) => !open)}
          title={item.name}
        >
          <ItemIcon kind={kind} item={item} />
          <span className="tile-name">{item.name}</span>
          {details && <span className="tile-details">{details}</span>}
        </button>
      )}

      {!isOwner && <span className="tile-badge">{ROLE_LABEL[role]}</span>}

      {!editing && (
        <button
          ref={moreRef}
          type="button"
          className="tile-more"
          aria-label={`Opciones de ${item.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          ⋯
        </button>
      )}

      {menuOpen && (
        <ul className="tile-menu" role="menu" aria-label={`Opciones de ${item.name}`}>
          {options.map((o) => (
            <li key={o.label} role="none" className={o.danger ? 'separated' : undefined}>
              <button
                type="button"
                role="menuitem"
                className={o.danger ? 'danger' : undefined}
                disabled={o.disabled}
                title={o.disabled ? 'El archivo todavía no está listo' : undefined}
                onClick={() => choose(o)}
              >
                {o.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}