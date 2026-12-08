import { pool } from '../db.js';

// Busca el rol más alto ('edit' gana sobre 'read') en la carpeta o cualquiera de sus ancestras
export async function findFolderSharedRole(folderId, userId) {
  const { rows } = await pool.query(
    `WITH RECURSIVE ancestors AS (
       SELECT id, parent_id FROM folders WHERE id = $1
       UNION ALL
       SELECT f.id, f.parent_id
       FROM folders f
       JOIN ancestors a ON f.id = a.parent_id
     )
     SELECT s.role
     FROM shares s
     JOIN ancestors a ON s.resource_id = a.id
     WHERE s.resource_type = 'folder' AND s.user_id = $2
     ORDER BY CASE s.role WHEN 'edit' THEN 2 ELSE 1 END DESC
     LIMIT 1`,
    [folderId, userId]
  );
  return rows[0]?.role ?? null;
}

// Busca el rol más alto considerando share directo sobre el archivo o herencia desde carpetas ancestras
export async function findFileSharedRole(fileId, folderId, userId) {
  const { rows } = await pool.query(
    `WITH RECURSIVE ancestors AS (
       SELECT id, parent_id FROM folders WHERE id = $2
       UNION ALL
       SELECT f.id, f.parent_id
       FROM folders f
       JOIN ancestors a ON f.id = a.parent_id
     )
     SELECT s.role
     FROM shares s
     WHERE s.user_id = $3
       AND (
         (s.resource_type = 'file' AND s.resource_id = $1)
         OR (s.resource_type = 'folder' AND s.resource_id IN (SELECT id FROM ancestors))
       )
     ORDER BY CASE s.role WHEN 'edit' THEN 2 ELSE 1 END DESC
     LIMIT 1`,
    [fileId, folderId, userId]
  );
  return rows[0]?.role ?? null;
}

export async function findUserByUsername(username) {
  const { rows } = await pool.query(
    'SELECT id, username FROM users WHERE username = $1',
    [username]
  );
  return rows[0] ?? null;
}

// Crea o actualiza el rol si ya existía un share para el mismo recurso y usuario
export async function upsertShare({ resourceType, resourceId, userId, role }) {
  const { rows } = await pool.query(
    `INSERT INTO shares (resource_type, resource_id, user_id, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (resource_type, resource_id, user_id)
     DO UPDATE SET role = EXCLUDED.role
     RETURNING id, role`,
    [resourceType, resourceId, userId, role]
  );
  return rows[0];
}

export async function findSharesByResource(resourceType, resourceId) {
  const { rows } = await pool.query(
    `SELECT s.id, u.username, s.role
     FROM shares s
     JOIN users u ON u.id = s.user_id
     WHERE s.resource_type = $1 AND s.resource_id = $2
     ORDER BY lower(u.username)`,
    [resourceType, resourceId]
  );
  return rows;
}

export async function findShareById(id) {
  const { rows } = await pool.query(
    'SELECT id, resource_type, resource_id, user_id, role FROM shares WHERE id = $1',
    [id]
  );
  return rows[0] ?? null;
}

export async function deleteShareById(id) {
  await pool.query('DELETE FROM shares WHERE id = $1', [id]);
}

export async function findSharedWithUser(userId) {
  const [folders, files] = await Promise.all([
    pool.query(
      `SELECT f.id, f.name, f.created_at, u.username AS owner, s.role
       FROM shares s
       JOIN folders f ON f.id = s.resource_id
       JOIN users u ON u.id = f.owner_id
       WHERE s.user_id = $1 AND s.resource_type = 'folder'
       ORDER BY lower(f.name)`,
      [userId]
    ),
    pool.query(
      `SELECT f.id, f.name, f.mime, f.size, f.status, f.created_at, u.username AS owner, s.role
       FROM shares s
       JOIN files f ON f.id = s.resource_id
       JOIN users u ON u.id = f.owner_id
       WHERE s.user_id = $1 AND s.resource_type = 'file' AND f.status <> 'cancelled'
       ORDER BY lower(f.name)`,
      [userId]
    ),
  ]);
  return { folders: folders.rows, files: files.rows };
}