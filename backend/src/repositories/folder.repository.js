import { pool } from '../db.js';

export async function findFolderById(id) {
  const { rows } = await pool.query(
    'SELECT id, name, parent_id, owner_id, created_at FROM folders WHERE id = $1',
    [id]
  );
  return rows[0] ?? null;
}

export async function findRootContents(userId) {
  const [folders, files] = await Promise.all([
    pool.query(
      'SELECT id, name, created_at FROM folders WHERE owner_id = $1 AND parent_id IS NULL ORDER BY lower(name)',
      [userId]
    ),
    pool.query(
      `SELECT id, name, mime, size, status, created_at
       FROM files
       WHERE owner_id = $1 AND folder_id IS NULL AND status <> 'cancelled'
       ORDER BY lower(name)`,
      [userId]
    ),
  ]);
  return { folders: folders.rows, files: files.rows };
}

export async function findFolderContents(folderId) {
  const [folders, files] = await Promise.all([
    pool.query(
      'SELECT id, name, created_at FROM folders WHERE parent_id = $1 ORDER BY lower(name)',
      [folderId]
    ),
    pool.query(
      `SELECT id, name, mime, size, status, created_at
       FROM files
       WHERE folder_id = $1 AND status <> 'cancelled'
       ORDER BY lower(name)`,
      [folderId]
    ),
  ]);
  return { folders: folders.rows, files: files.rows };
}

// Recorrido ASCENDENTE del árbol para el breadcrumb.
// Si es el dueño, llega hasta su raíz. Si es invitado, se corta en la carpeta ancestra
// más alta a la que tenga share (para no filtrar nombres de carpetas privadas del dueño).
export async function findBreadcrumbPath(folderId, userId, isOwner) {
  if (isOwner) {
    const { rows } = await pool.query(
      `WITH RECURSIVE path AS (
         SELECT id, name, parent_id, 0 AS depth FROM folders WHERE id = $1
         UNION ALL
         SELECT f.id, f.name, f.parent_id, p.depth + 1
         FROM folders f
         JOIN path p ON f.id = p.parent_id
       )
       SELECT id, name FROM path ORDER BY depth DESC`,
      [folderId]
    );
    return rows;
  }

  const { rows } = await pool.query(
    `WITH RECURSIVE path AS (
       SELECT id, name, parent_id, 0 AS depth FROM folders WHERE id = $1
       UNION ALL
       SELECT f.id, f.name, f.parent_id, p.depth + 1
       FROM folders f
       JOIN path p ON f.id = p.parent_id
     ),
     highest_share AS (
       SELECT MAX(p.depth) AS max_depth
       FROM path p
       JOIN shares s ON s.resource_type = 'folder' AND s.resource_id = p.id
       WHERE s.user_id = $2
     )
     SELECT p.id, p.name
     FROM path p, highest_share hs
     WHERE p.depth <= hs.max_depth
     ORDER BY p.depth DESC`,
    [folderId, userId]
  );
  return rows;
}

export async function createFolder({ name, parentId, ownerId }) {
  const { rows } = await pool.query(
    'INSERT INTO folders (name, parent_id, owner_id) VALUES ($1, $2, $3) RETURNING id, name, parent_id, created_at',
    [name, parentId, ownerId]
  );
  return rows[0];
}

export async function renameFolder(id, name) {
  const { rows } = await pool.query(
    'UPDATE folders SET name = $2 WHERE id = $1 RETURNING id, name, parent_id, created_at',
    [id, name]
  );
  return rows[0] ?? null;
}

// Recorrido DESCENDENTE del subárbol + transacción atómica.
// Borra shares de subcarpetas/archivos y la carpeta (Postgres hace CASCADE al resto).
// Devuelve las s3_key para borrarlas de S3 después de confirmar el COMMIT.
export async function deleteFolderSubtree(folderId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Buscar todas las carpetas del subárbol (incluyendo la carpeta objetivo)
    const { rows: folderRows } = await client.query(
      `WITH RECURSIVE subtree AS (
         SELECT id FROM folders WHERE id = $1
         UNION ALL
         SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id
       )
       SELECT id FROM subtree`,
      [folderId]
    );
    const folderIds = folderRows.map((r) => r.id);

    // 2. Buscar todos los archivos que viven dentro de esas carpetas
    const { rows: fileRows } = await client.query(
      'SELECT id, s3_key FROM files WHERE folder_id = ANY($1::int[])',
      [folderIds]
    );
    const fileIds = fileRows.map((r) => r.id);
    const s3Keys = fileRows.map((r) => r.s3_key).filter(Boolean);

    // 3. Limpiar shares manualmente (shares.resource_id no tiene FK)
    await client.query(
      `DELETE FROM shares
       WHERE (resource_type = 'folder' AND resource_id = ANY($1::int[]))
          OR (resource_type = 'file' AND resource_id = ANY($2::int[]))`,
      [folderIds, fileIds]
    );

    // 4. Eliminar la carpeta raíz del subárbol (ON DELETE CASCADE borra hijas y archivos)
    await client.query('DELETE FROM folders WHERE id = $1', [folderId]);

    await client.query('COMMIT');
    return s3Keys;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}