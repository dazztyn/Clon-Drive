// Ícono dibujado solo con CSS (ver .icon-* en index.css). No usa imágenes.
// kind: 'folder' | 'file'. Para archivos, el tipo sale del mime y, si no viene, de la extensión.
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|svg|raw|heic|tiff?|avif)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|oga|m4a|flac|aac|opus|wma)$/i;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v|wmv|mpe?g)$/i;

function fileType(item) {
  const mime = item?.mime ?? '';
  const name = item?.name ?? '';
  if (mime.startsWith('image/') || IMAGE_EXT.test(name)) return 'image';
  if (mime.startsWith('audio/') || AUDIO_EXT.test(name)) return 'audio';
  if (mime.startsWith('video/') || VIDEO_EXT.test(name)) return 'video';
  return 'doc';
}

export default function ItemIcon({ kind, item, size }) {
  const type = kind === 'folder' ? 'folder' : fileType(item);
  return (
    <span className={`icon icon-${type}${size === 'sm' ? ' sm' : ''}`} aria-hidden="true">
      {/* La carpeta tiene 3 capas: pestaña (::before), fondo (este span) y frente (::after) */}
      {type === 'folder' && <span className="folder-back" />}
    </span>
  );
}
