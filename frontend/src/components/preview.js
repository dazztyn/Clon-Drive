import { useEffect, useState } from 'react';
import { fetchFileBlob } from '../api.js';

const PREVIEW_MIME = /^image\/(png|jpe?g|webp|gif|bmp|avif|svg\+xml)$/i;
const PREVIEW_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;

export const MAX_THUMB_SIZE = 15 * 1024 ** 2;

export const canPreview = (file) =>
  file.status === 'ready' && (PREVIEW_MIME.test(file.mime ?? '') || PREVIEW_EXT.test(file.name));

const cache = new Map(); 

function loadImageUrl(file) {
  let entry = cache.get(file.id);
  if (!entry) {
    entry = { url: null };
    entry.promise = fetchFileBlob(file.id).then((blob) => {
      const typed = blob.type.startsWith('image/') || !file.mime ? blob : new Blob([blob], { type: file.mime });
      entry.url = URL.createObjectURL(typed);
      return entry.url;
    });
    entry.promise.catch(() => cache.delete(file.id)); 
    cache.set(file.id, entry);
  }
  return entry.promise;
}
export function clearPreviewCache() {
  for (const entry of cache.values()) if (entry.url) URL.revokeObjectURL(entry.url);
  cache.clear();
}

export function useImageUrl(file) {
  const [url, setUrl] = useState(() => cache.get(file.id)?.url ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (url) return;
    let active = true;
    loadImageUrl(file)
      .then((u) => active && setUrl(u))
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
    };
  }, [file, url]);

  return { url, failed, markFailed: () => setFailed(true) };
}
