import fs from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Router } from 'express';
import multer from 'multer';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import { sqs, QUEUE_URL } from './aws.js';
import { requireAuth } from './auth.js';
import { badRequest, conflict } from './errors.js';
import { requireFolderAccess, requireFileAccess } from './services/permission.service.js';
import { getObjectStream, deleteObject } from './services/storage.service.js';
import {
  createFile,
  markFileFailed,
  cancelFileIfPending,
  renameFile,
  deleteFileRecord,
} from './repositories/file.repository.js';
import { parseResourceName } from './validators.js';

// Disco (volumen compartido con el worker), nunca RAM: los videos pueden pesar GB
const upload = multer({
  dest: process.env.UPLOAD_DIR,
  limits: { fileSize: Number(process.env.MAX_FILE_SIZE) || 1024 ** 3, files: 1 },
});

// Arma el header Content-Disposition cumpliendo RFC 5987 para soportar tildes, ñ y espacios
function buildContentDisposition(filename) {
  const fallbackAscii = filename
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_');
  const encodedUtf8 = encodeURIComponent(filename).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${fallbackAscii}"; filename*=UTF-8''${encodedUtf8}`;
}

export const filesRouter = Router();
filesRouter.use(requireAuth);

// La carpeta destino va en la query (?folderId=) para validarla antes de recibir el archivo
async function checkTargetFolder(req, res, next) {
  req.folderId = null;
  if (req.query.folderId) {
    const { folder } = await requireFolderAccess(req.query.folderId, req.user.id, 'owner');
    req.folderId = folder.id;
  }
  next();
}

filesRouter.post('/', checkTargetFolder, upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Falta el archivo (campo "file")');
  // busboy entrega el nombre en latin1; el navegador lo manda en UTF-8
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  let fileId = null;
  try {
    const created = await createFile({
      name,
      folderId: req.folderId,
      ownerId: req.user.id,
      mime: req.file.mimetype,
      size: req.file.size,
    });
    fileId = created.id;
    await sqs.send(
      new SendMessageCommand({
        QueueUrl: QUEUE_URL,
        MessageBody: JSON.stringify({ fileId, tmpName: req.file.filename }),
      })
    );
    res.status(202).json(created);
  } catch (err) {
    if (fileId) await markFileFailed(fileId);
    await fs.rm(req.file.path, { force: true });
    throw err;
  }
});

filesRouter.get('/:id', async (req, res) => {
  const { file, role } = await requireFileAccess(req.params.id, req.user.id, 'read');
  // Nunca exponemos claves internas de S3 ni owner_id al cliente
  const { owner_id, s3_key, ...publicFile } = file;
  res.json({ file: publicFile, role });
});

filesRouter.get('/:id/download', async (req, res) => {
  const { file } = await requireFileAccess(req.params.id, req.user.id, 'read');
  if (file.status !== 'ready' || !file.s3_key) {
    throw conflict('El archivo aún no está disponible para descarga');
  }

  const { stream, contentLength } = await getObjectStream(file.s3_key);
  res.setHeader('Content-Type', file.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', buildContentDisposition(file.name));
  const length = contentLength ?? file.size;
  if (length != null) res.setHeader('Content-Length', String(length));

  try {
    await pipeline(stream, res);
  } catch (err) {
    // Si el usuario cierra la pestaña o cancela la descarga a mitad, no es un fallo 500
    if (err.code === 'ERR_STREAM_PREMATURE_CLOSE' || res.destroyed) return;
    if (!res.headersSent) throw err;
    console.error(`Error transmitiendo descarga del archivo ${file.id}:`, err.message);
    res.destroy(err);
  }
});

filesRouter.post('/:id/cancel', async (req, res) => {
  const { file } = await requireFileAccess(req.params.id, req.user.id, 'owner');
  const cancelled = await cancelFileIfPending(file.id);
  if (!cancelled) {
    throw conflict('El archivo ya no está en cola y no se puede cancelar');
  }
  res.json({ id: file.id, status: 'cancelled' });
});

filesRouter.patch('/:id', async (req, res) => {
  const cleanName = parseResourceName(req.body?.name, 'El nombre del archivo');
  const { file } = await requireFileAccess(req.params.id, req.user.id, 'edit');
  const updated = await renameFile(file.id, cleanName);
  res.json({ file: updated });
});

filesRouter.delete('/:id', async (req, res) => {
  const { file } = await requireFileAccess(req.params.id, req.user.id, 'edit');
  const s3Key = await deleteFileRecord(file.id);
  try {
    await deleteObject(s3Key);
  } catch (err) {
    console.error(`Error limpiando objeto S3 (${s3Key}):`, err.message);
  }
  res.status(204).end();
});