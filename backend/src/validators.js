import { badRequest } from './errors.js';

const VALID_ROLES = new Set(['read', 'edit']);

export function parseResourceName(rawName, label = 'El nombre') {
  const clean = typeof rawName === 'string' ? rawName.trim() : '';
  if (!clean || clean.length > 255) {
    throw badRequest(`${label} debe tener entre 1 y 255 caracteres`);
  }
  return clean;
}

export function parseShareRole(rawRole) {
  if (!VALID_ROLES.has(rawRole)) {
    throw badRequest('El rol debe ser "read" o "edit"');
  }
  return rawRole;
}

export function parseUsername(rawUsername) {
  const clean = typeof rawUsername === 'string' ? rawUsername.trim() : '';
  if (!clean) throw badRequest('Debes indicar un nombre de usuario');
  return clean;
}