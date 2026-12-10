import {
  GetObjectCommand,
  DeleteObjectsCommand,
} from '@aws-sdk/client-s3';
import { s3, BUCKET } from '../aws.js';
import { notFound } from '../errors.js';

// Límite real impuesto por la API de AWS S3 para DeleteObjectsCommand
const S3_DELETE_BATCH_LIMIT = 1000;

export async function getObjectStream(key) {
  try {
    const response = await s3.send(
      new GetObjectCommand({ Bucket: BUCKET, Key: key })
    );
    return {
      stream: response.Body,
      contentLength: response.ContentLength,
      contentType: response.ContentType,
    };
  } catch (err) {
    if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
      throw notFound('El archivo no se encontró en el almacenamiento');
    }
    throw err;
  }
}

export async function deleteObjects(keys) {
  // Filtramos nulos (ej. archivos en estado pending/failed que aún no tienen s3_key) y duplicados
  const uniqueKeys = [...new Set(keys.filter(Boolean))];
  if (uniqueKeys.length === 0) return;

  for (let i = 0; i < uniqueKeys.length; i += S3_DELETE_BATCH_LIMIT) {
    const batch = uniqueKeys.slice(i, i + S3_DELETE_BATCH_LIMIT);
    const { Errors = [] } = await s3.send(
      new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
    if (Errors.length > 0) {
      const details = Errors.map(
        ({ Key, Code, Message }) => `${Key}: ${Code || 'Error'} ${Message || ''}`.trim()
      ).join('; ');
      throw new Error(`S3 no pudo eliminar algunos objetos: ${details}`);
    }
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DELETE_RETRY_DELAY_MS = 5000;
const MAX_DELETE_ATTEMPTS = 13;

async function retryUntilS3Responds(operation, description) {
  for (let attempt = 1; attempt <= MAX_DELETE_ATTEMPTS; attempt += 1) {
    try {
      await operation();
      return;
    } catch (err) {
      if (attempt === MAX_DELETE_ATTEMPTS) throw err;
      console.error(
        `No se pudo borrar ${description} en S3 (intento ${attempt}/${MAX_DELETE_ATTEMPTS}); ` +
          `nuevo intento en ${DELETE_RETRY_DELAY_MS / 1000}s:`,
        err.message
      );
      await delay(DELETE_RETRY_DELAY_MS);
    }
  }
}

export async function deleteObjectWithRetry(key) {
  if (!key) return;
  await retryUntilS3Responds(() => deleteObjects([key]), key);
}

export async function deleteObjectsWithRetry(keys) {
  const uniqueKeys = [...new Set(keys.filter(Boolean))];
  if (uniqueKeys.length === 0) return;
  await retryUntilS3Responds(
    () => deleteObjects(uniqueKeys),
    `${uniqueKeys.length} objeto(s)`
  );
}