import { useEffect, useRef } from 'react';
import { useImageUrl } from './preview.js';

const formatSize = (bytes) =>
  bytes == null ? '' : bytes < 1024 ** 2 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

function PreviewImage({ file }) {
  const { url, failed, markFailed } = useImageUrl(file);
  if (failed) return <p className="preview-msg">No se pudo cargar la vista previa.</p>;
  if (!url) return <p className="preview-msg">Cargando…</p>;
  return <img className="preview-img" src={url} alt={file.name} onError={markFailed} />;
}

export default function PreviewDialog({ files, index, onIndexChange, onDownload, onClose }) {
  const dialog = useRef(null);
  const file = files[index];
  const many = files.length > 1;

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  const go = (step) => onIndexChange((index + step + files.length) % files.length);
  const close = () => dialog.current.close();

  function onKeyDown(e) {
    if (!many) return;
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  }

  return (
    <dialog
      ref={dialog}
      className="preview"
      aria-label={`Vista previa de ${file.name}`}
      onClose={onClose}
      onKeyDown={onKeyDown}
      onClick={(e) => e.target === dialog.current && close()}
    >
      <header className="preview-header">
        <div className="preview-title">
          <strong>{file.name}</strong>
          <span className="muted">
            {' · '}
            {formatSize(file.size)}
            {many && ` · ${index + 1} de ${files.length}`}
          </span>
        </div>
        <div className="row">
          <button type="button" onClick={() => onDownload(file)}>Descargar</button>
          <button type="button" className="preview-close" aria-label="Cerrar vista previa" onClick={close}>
            ×
          </button>
        </div>
      </header>

      <div className="preview-stage">
        {many && (
          <button type="button" className="preview-nav prev" aria-label="Imagen anterior" onClick={() => go(-1)}>
            ‹
          </button>
        )}
        <PreviewImage key={file.id} file={file} />
        {many && (
          <button type="button" className="preview-nav next" aria-label="Imagen siguiente" onClick={() => go(1)}>
            ›
          </button>
        )}
      </div>
    </dialog>
  );
}
