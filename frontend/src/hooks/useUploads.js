import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api.js';

export const STATUS_LABEL = {
  pending: 'En cola',
  uploading: 'Guardando en S3',
  ready: 'Listo',
  failed: 'Error al guardar',
  cancelled: 'Cancelado',
};
const FINAL = ['ready', 'failed', 'cancelled', 'error'];
const POLL_MS = 1000;
// Fallas seguidas de red o del servidor (5xx) que se toleran antes de rendirse
const MAX_POLL_FAILURES = 5;
// Estos códigos no se arreglan reintentando: 401 = sesión expirada (el interceptor ya cerró sesión),
// 403 = perdiste acceso, 404 = el archivo fue eliminado mientras estaba en cola
const STOP_POLLING = [401, 403, 404];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Cada subida pasa por: sending (HTTP con progreso) → pending → uploading → ready/failed,
// o termina en cancelled/error. onChange se llama cuando hay que recargar la carpeta.
export function useUploads(onChange) {
  const [uploads, setUploads] = useState([]);
  const nextKey = useRef(0);
  // Si el componente se desmonta (por ejemplo al cerrar sesión), las subidas y consultas en curso
  // tienen que parar. "alive" lo revisa el polling y "controllers" permite abortar los envíos HTTP.
  const alive = useRef(true);
  const controllers = useRef(new Map());

  useEffect(() => {
    alive.current = true; // StrictMode monta, desmonta y vuelve a montar en desarrollo
    const pending = controllers.current;
    return () => {
      alive.current = false;
      for (const controller of pending.values()) controller.abort();
      pending.clear();
    };
  }, []);

  const update = (key, patch) => {
    if (!alive.current) return;
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  };

  async function poll(key, id) {
    let failures = 0;
    while (alive.current) {
      await sleep(POLL_MS);
      if (!alive.current) return;
      try {
        const { data } = await api.get(`/files/${id}`);
        failures = 0;
        update(key, { status: data.file.status });
        if (FINAL.includes(data.file.status)) return onChange();
      } catch (err) {
        if (!alive.current) return;
        // Un corte de red momentáneo no debería marcar la subida como fallida: se reintenta
        if (STOP_POLLING.includes(err.response?.status) || ++failures >= MAX_POLL_FAILURES) {
          return update(key, { status: 'error', error: errorMessage(err) });
        }
      }
    }
  }

  async function send(file, folderId, key, controller) {
    const form = new FormData();
    form.append('file', file);
    try {
      const { data } = await api.post('/files', form, {
        params: folderId ? { folderId } : undefined,
        signal: controller.signal,
        onUploadProgress: (e) => update(key, { progress: e.total ? e.loaded / e.total : 0 }),
      });
      controllers.current.delete(key); // la transferencia terminó: ya no hay nada que abortar
      update(key, { fileId: data.id, status: data.status, progress: 1 });
      onChange();
      await poll(key, data.id);
    } catch (err) {
      controllers.current.delete(key);
      if (err.code === 'ERR_CANCELED') update(key, { status: 'cancelled' });
      else update(key, { status: 'error', error: errorMessage(err) });
    }
  }

  function start(files, folderId) {
    for (const file of files) {
      const key = nextKey.current++;
      const controller = new AbortController();
      controllers.current.set(key, controller);
      setUploads((list) => [...list, { key, name: file.name, progress: 0, status: 'sending', controller }]);
      send(file, folderId, key, controller);
    }
  }

  async function cancel(upload) {
    if (upload.status === 'sending') return upload.controller.abort();
    try {
      await api.post(`/files/${upload.fileId}/cancel`);
      update(upload.key, { status: 'cancelled' });
      onChange();
    } catch (err) {
      // 409: el worker ya lo tomó; el polling mostrará cómo termina
      update(upload.key, { error: errorMessage(err) });
    }
  }

  const clearFinished = () => setUploads((list) => list.filter((u) => !FINAL.includes(u.status)));

  return { uploads, start, cancel, clearFinished, isFinal: (u) => FINAL.includes(u.status) };
}
