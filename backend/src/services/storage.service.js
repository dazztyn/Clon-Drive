import {
  GetObjectCommand,
  DeleteObjectCommand,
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

export async function deleteObject(key) {
  if (!key) return;
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

export async function deleteObjects(keys) {
  // Filtramos nulos (ej. archivos en estado pending/failed que aún no tienen s3_key) y duplicados
  const uniqueKeys = [...new Set(keys.filter(Boolean))];
  if (uniqueKeys.length === 0) return;

  for (let i = 0; i < uniqueKeys.length; i += S3_DELETE_BATCH_LIMIT) {
    const batch = uniqueKeys.slice(i, i + S3_DELETE_BATCH_LIMIT);
    await s3.send(
      new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: true,
        },
      })
    );
  }
}