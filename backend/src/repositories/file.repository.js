import { pool } from '../db.js';

export async function findFileById(id) {
  const { rows } = await pool.query(
    'SELECT id, name, folder_id, owner_id, s3_key, mime, size, status, created_at FROM files WHERE id = $1',
    [id]
  );
  return rows[0] ?? null;
}

export async function createFile({ name, folderId, ownerId, mime, size }) {
  const { rows } = await pool.query(
    'INSERT INTO files (name, folder_id, owner_id, mime, size) VALUES ($1, $2, $3, $4, $5) RETURNING id, status',
    [name, folderId, ownerId, mime, size]
  );
  return rows[0];
}

export async function markFileFailed(id) {
  await pool.query("UPDATE files SET status = 'failed' WHERE id = $1", [id]);
}

export async function cancelFileIfPending(id) {
  const { rowCount } = await pool.query(
    "UPDATE files SET status = 'cancelled' WHERE id = $1 AND status = 'pending'",
    [id]
  );
  return rowCount > 0;
}

export async function renameFile(id, name) {
  const { rows } = await pool.query(
    'UPDATE files SET name = $2 WHERE id = $1 RETURNING id, name, folder_id, mime, size, status, created_at',
    [id, name]
  );
  return rows[0] ?? null;
}

// Borra los shares del archivo y la fila en una transacción atómica; devuelve la s3_key
export async function deleteFileRecord(fileId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      "DELETE FROM shares WHERE resource_type = 'file' AND resource_id = $1",
      [fileId]
    );
    const { rows } = await client.query(
      'DELETE FROM files WHERE id = $1 RETURNING s3_key',
      [fileId]
    );
    await client.query('COMMIT');
    return rows[0]?.s3_key ?? null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}