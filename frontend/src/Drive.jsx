import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, downloadFile } from './api.js';
import { useUploads, STATUS_LABEL } from './hooks/useUploads.js';
import { ROLE_LABEL } from './types/roles.js';
import ItemTile from './componentes/ItemTile.jsx';
import ItemIcon from './componentes/ItemIcon.jsx';
import ShareDialog from './componentes/ShareDialog.jsx';
import NewFolderDialog from './componentes/NewFolderDialog.jsx';
 
const formatSize = (bytes) =>
  bytes == null ? '' : bytes < 1024 ** 2 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
 
const VIEWS = { mine: 'Mi unidad', shared: 'Compartido conmigo' };
const endpoint = (kind, id) => `/${kind === 'folder' ? 'folders' : 'files'}/${id}`;
 
export default function Drive() {
  const [view, setView] = useState('mine'); // 'mine' | 'shared'
  const [folderId, setFolderId] = useState(null); // null = raíz de la vista
  const [sharedRootId, setSharedRootId] = useState(null); // carpeta por la que se entró desde "Compartido conmigo"
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sharing, setSharing] = useState(null); // { type, id, name } del recurso que se está compartiendo
  const fileInput = useRef(null);
  const reload = () => setReloadKey((k) => k + 1);
  const { uploads, start, cancel, clearFinished, isFinal } = useUploads(reload);
 
  useEffect(() => {
    let active = true;
    const url = folderId
      ? `/folders/${folderId}/contents`
      : view === 'mine'
        ? '/folders/root/contents'
        : '/shares/with-me';
    api
      .get(url)
      .then(({ data }) => active && setData(data))
      .catch((err) => active && setError(errorMessage(err)));
    return () => {
      active = false;
    };
  }, [view, folderId, reloadKey]);
 
  // Rol del usuario en la carpeta actual. Si la API no manda "role",
  // en "Mi unidad" se asume dueño y en "Compartido conmigo" lector (lo más restrictivo).
  const role = data?.role ?? (view === 'mine' ? 'owner' : 'read');
  const canUpload = role === 'owner';
 
  function changeView(next) {
    setView(next);
    setFolderId(null);
    setSharedRootId(null);
    setData(null);
    setError('');
  }
 
  function open(id) {
    // Al entrar a una carpeta desde la raíz de "Compartido conmigo", se recuerda cuál fue
    // para que la ruta no muestre carpetas del dueño a las que no tengo acceso.
    if (view === 'shared' && folderId === null) setSharedRootId(id);
    setFolderId(id);
    setData(null);
    setError('');
  }
 
  // Devuelve true si salió bien, para que el ícono cierre el modo edición
  async function rename(kind, item, name) {
    setError('');
    try {
      await api.patch(endpoint(kind, item.id), { name });
      reload();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    }
  }
 
  async function remove(kind, item) {
    const question =
      kind === 'folder'
        ? `¿Eliminar la carpeta «${item.name}» y todo lo que contiene? No se puede deshacer.`
        : `¿Eliminar «${item.name}»? No se puede deshacer.`;
    if (!window.confirm(question)) return;
    setError('');
    try {
      await api.delete(endpoint(kind, item.id));
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
 
  async function download(item) {
    setError('');
    try {
      await downloadFile(item.id, item.name);
    } catch (err) {
      setError(errorMessage(err));
    }
  }
 
  function onDragOver(e) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault(); // sin esto el navegador abre el archivo en vez de soltarlo aquí
    if (canUpload) setDragging(true);
  }
 
  function onDragLeave(e) {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  }
 
  function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    if (!e.dataTransfer.files.length) return;
    if (!canUpload) return setError('Solo el dueño puede subir archivos en esta carpeta');
    start(e.dataTransfer.files, folderId);
  }
 
  function onPick(e) {
    start(e.target.files, folderId);
    e.target.value = ''; // permite volver a elegir el mismo archivo
  }
 
  // En "Compartido conmigo" la ruta empieza en la carpeta compartida, no en la raíz del dueño
  let path = data?.path ?? [];
  if (view === 'shared' && sharedRootId !== null) {
    const from = path.findIndex((p) => p.id === sharedRootId);
    if (from > 0) path = path.slice(from);
  }
  const current = path.at(-1) ?? null; // carpeta en la que estoy (null en la raíz)
  const parent = path.at(-2) ?? null; // a dónde lleva "Volver" (null = raíz de la vista)
  const atSharedRoot = view === 'shared' && folderId === null;
  const hasFolders = data?.folders.length > 0;
  const hasFiles = data?.files.length > 0;
  const isEmpty = data && !hasFolders && !hasFiles;
 
  // Texto pequeño bajo el nombre de cada ícono
  const folderDetails = (f) => (atSharedRoot && f.owner ? `de ${f.owner}` : '');
  const fileDetails = (f) =>
    [
      atSharedRoot && f.owner ? `de ${f.owner}` : '',
      formatSize(f.size),
      f.status && f.status !== 'ready' ? STATUS_LABEL[f.status] : '',
    ]
      .filter(Boolean)
      .join(' · ');
 
  return (
    <>
      <section
        className="panel"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {dragging && (
          <div className="drop-overlay">Suelta los archivos para subirlos a «{current?.name ?? VIEWS[view]}»</div>
        )}
 
        {/* Parte de arriba del contenedor: pestañas a la izquierda, acciones a la derecha */}
        <div className="panel-top">
          <nav className="tabs" aria-label="Secciones">
            {Object.entries(VIEWS).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={view === key ? 'tab active' : 'tab'}
                aria-current={view === key ? 'page' : undefined}
                onClick={() => changeView(key)}
              >
                {label}
              </button>
            ))}
          </nav>
 
          {canUpload && (
            <div className="panel-actions">
              <button type="button" onClick={() => setNewFolderOpen(true)}>+ Nueva carpeta</button>
              <button type="button" className="primary" onClick={() => fileInput.current.click()}>
                ↑ Subir archivos
              </button>
              <input ref={fileInput} type="file" multiple hidden onChange={onPick} />
            </div>
          )}
        </div>
 
        {folderId === null ? (
          <>
            {/* El título ya lo muestran las pestañas: aquí queda solo para lectores de pantalla */}
            <h1 className="sr-only">{VIEWS[view]}</h1>
            {atSharedRoot && <p className="muted">Carpetas y archivos que otras personas compartieron contigo.</p>}
          </>
        ) : (
          <header className="folder-heading">
            <button
              type="button"
              className="back"
              onClick={() => open(parent?.id ?? null)}
              aria-label={`Volver a ${parent?.name ?? VIEWS[view]}`}
            >
              <span aria-hidden="true">←</span> Volver
            </button>
            <div className="folder-heading-text">
              <h1 className="folder-title">
                <ItemIcon kind="folder" size="sm" />
                <span>{current?.name ?? 'Cargando…'}</span>
              </h1>
              <nav aria-label="Ruta" className="breadcrumb">
                <button type="button" className="link" onClick={() => open(null)}>{VIEWS[view]}</button>
                {path.slice(0, -1).map((f) => (
                  <span key={f.id} className="crumb">
                    <span aria-hidden="true">›</span>
                    <button type="button" className="link" onClick={() => open(f.id)}>{f.name}</button>
                  </span>
                ))}
                {current && (
                  <span className="crumb">
                    <span aria-hidden="true">›</span>
                    <span aria-current="page">{current.name}</span>
                  </span>
                )}
              </nav>
              {data && !canUpload && <p className="role-note">Compartida contigo · {ROLE_LABEL[role]}</p>}
            </div>
          </header>
        )}
 
        {error && (
          <div className="alert" role="alert">
            <span>{error}</span>
            <button type="button" className="alert-close" aria-label="Cerrar aviso" onClick={() => setError('')}>
              ×
            </button>
          </div>
        )}
 
        {!data && !error && <p className="muted">Cargando…</p>}
 
        {isEmpty && (
          <div className="empty">
            <ItemIcon kind="folder" />
            <p><strong>{atSharedRoot ? 'Nadie ha compartido nada contigo todavía' : 'Esta carpeta está vacía'}</strong></p>
            {canUpload && <p className="muted">Arrastra archivos aquí o usa «Subir archivos».</p>}
          </div>
        )}
 
        {hasFolders && (
          <section aria-labelledby="folders-label">
            <h2 id="folders-label" className="section-label">Carpetas</h2>
            <ul className="grid">
              {data.folders.map((f) => (
                <ItemTile
                  key={`d${f.id}`}
                  kind="folder"
                  item={f}
                  role={f.role ?? role}
                  details={folderDetails(f)}
                  onOpen={() => open(f.id)}
                  onRename={(name) => rename('folder', f, name)}
                  onDelete={() => remove('folder', f)}
                  onShare={() => setSharing({ type: 'folder', id: f.id, name: f.name })}
                />
              ))}
            </ul>
          </section>
        )}
 
        {hasFiles && (
          <section aria-labelledby="files-label">
            <h2 id="files-label" className="section-label">Archivos</h2>
            <ul className="grid">
              {data.files.map((f) => (
                <ItemTile
                  key={`f${f.id}`}
                  kind="file"
                  item={f}
                  role={f.role ?? role}
                  details={fileDetails(f)}
                  onDownload={() => download(f)}
                  onRename={(name) => rename('file', f, name)}
                  onDelete={() => remove('file', f)}
                  onShare={() => setSharing({ type: 'file', id: f.id, name: f.name })}
                />
              ))}
            </ul>
          </section>
        )}
      </section>
 
      {uploads.length > 0 && (
        <section className="uploads" aria-label="Subidas">
          <div className="row uploads-header">
            <strong>Subidas</strong>
            <button type="button" className="link" onClick={clearFinished}>Limpiar terminadas</button>
          </div>
          <ul>
            {uploads.map((u) => (
              <li key={u.key}>
                <span className="name">{u.name}</span>
                {u.status === 'sending' ? (
                  <progress value={u.progress} max={1} aria-label={`Progreso de ${u.name}`} />
                ) : (
                  <span className={u.status === 'error' || u.status === 'failed' ? 'error' : 'muted'}>
                    {u.status === 'error' ? u.error : STATUS_LABEL[u.status]}
                  </span>
                )}
                {u.status === 'sending' && <span className="muted">{Math.round(u.progress * 100)}%</span>}
                {!isFinal(u) && u.status !== 'uploading' && (
                  <button type="button" onClick={() => cancel(u)}>Cancelar</button>
                )}
                {u.error && u.status !== 'error' && <span className="error">{u.error}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
 
      {newFolderOpen && (
        <NewFolderDialog
          parentId={folderId}
          parentName={current?.name ?? VIEWS[view]}
          onCreated={reload}
          onClose={() => setNewFolderOpen(false)}
        />
      )}
      {sharing && <ShareDialog resource={sharing} onClose={() => setSharing(null)} />}
    </>
  );
}