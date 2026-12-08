import { findFolderById } from '../repositories/folder.repository.js';
import { findFileById } from '../repositories/file.repository.js';
import {
  findFolderSharedRole,
  findFileSharedRole,
} from '../repositories/share.repository.js';
import { badRequest, forbidden, notFound } from '../errors.js';

// Límite superior de INT (32 bits con signo) en PostgreSQL para evitar errores 500 con IDs gigantes
const MAX_PG_INT = 2_147_483_647;

const ROLE_LEVEL = Object.freeze({
  read: 1,
  edit: 2,
  owner: 3,
});

export function parseId(value) {
  if (!/^\d+$/.test(String(value))) return null;
  const id = Number(value);
  return id > 0 && id <= MAX_PG_INT ? id : null;
}

function hasMinRole(role, minRole) {
  return Boolean(role) && ROLE_LEVEL[role] >= ROLE_LEVEL[minRole];
}

function forbiddenMessage(role, minRole, resourceLabel) {
  if (!role) return `No tienes acceso a ${resourceLabel}`;
  if (minRole === 'owner') return `Solo el dueño puede realizar esta acción sobre ${resourceLabel}`;
  return `No tienes permisos de edición sobre ${resourceLabel}`;
}

export async function requireFolderAccess(rawId, userId, minRole) {
  const id = parseId(rawId);
  if (!id) throw notFound('Carpeta no encontrada');

  const folder = await findFolderById(id);
  if (!folder) throw notFound('Carpeta no encontrada');

  // Cortocircuito: si es el dueño, ahorramos la consulta recursiva de shares
  const role =
    folder.owner_id === userId
      ? 'owner'
      : await findFolderSharedRole(folder.id, userId);

  if (!hasMinRole(role, minRole)) {
    throw forbidden(forbiddenMessage(role, minRole, 'esta carpeta'));
  }

  return { folder, role };
}

export async function requireFileAccess(rawId, userId, minRole) {
  const id = parseId(rawId);
  if (!id) throw notFound('Archivo no encontrado');

  const file = await findFileById(id);
  if (!file) throw notFound('Archivo no encontrado');

  // Cortocircuito: si es el dueño, ahorramos la consulta recursiva de shares
  const role =
    file.owner_id === userId
      ? 'owner'
      : await findFileSharedRole(file.id, file.folder_id, userId);

  if (!hasMinRole(role, minRole)) {
    throw forbidden(forbiddenMessage(role, minRole, 'este archivo'));
  }

  return { file, role };
}

// Patrón Strategy (OCP): permite validar permisos polimórficos ('file' o 'folder') sin cadenas de if/else
const RESOURCE_ACCESS_STRATEGY = {
  folder: requireFolderAccess,
  file: requireFileAccess,
};

export async function requireResourceAccess(resourceType, rawId, userId, minRole) {
  const resolver = RESOURCE_ACCESS_STRATEGY[resourceType];
  if (!resolver) {
    throw badRequest('El tipo de recurso debe ser "file" o "folder"');
  }
  return resolver(rawId, userId, minRole);
}