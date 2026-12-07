
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|svg|raw|heic|tiff?)$/i;

export default function ItemIcon({ kind, item, size }) {
  const type =
    kind === 'folder'
      ? 'folder'
      : item?.mime?.startsWith('image/') || IMAGE_EXT.test(item?.name ?? '')
        ? 'image'
        : 'doc';
  return (
    <span className={`icon icon-${type}${size === 'sm' ? ' sm' : ''}`} aria-hidden="true">
      {type === 'folder' && <span className="folder-back" />}
    </span>
  );
}