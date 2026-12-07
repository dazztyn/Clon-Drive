import { Router } from 'express';
import { requireAuth } from './auth.js';
import { badRequest, notFound } from './errors.js';
import { parseId, requireResourceAccess } from './services/permission.service.js';
import {
  findUserByUsername,
  upsertShare,
  findSharesByResource,
  findShareById,
  deleteShareById,
  findSharedWithUser,
} from './repositories/share.repository.js';
import { parseShareRole, parseUsername } from './validators.js';

export const sharesRouter = Router();
sharesRouter.use(requireAuth);

sharesRouter.get('/with-me', async (req, res) => {
  const shared = await findSharedWithUser(req.user.id);
  res.json(shared);
});

sharesRouter.get('/', async (req, res) => {
  const { resourceType, resourceId } = req.query;
  const access = await requireResourceAccess(resourceType, resourceId, req.user.id, 'owner');
  const targetId = (access.folder ?? access.file).id;
  const shares = await findSharesByResource(resourceType, targetId);
  res.json({ shares });
});

sharesRouter.post('/', async (req, res) => {
  const { resourceType, resourceId, username, role } = req.body ?? {};
  const cleanRole = parseShareRole(role);
  const cleanUsername = parseUsername(username);

  const access = await requireResourceAccess(resourceType, resourceId, req.user.id, 'owner');
  const targetId = (access.folder ?? access.file).id;

  const targetUser = await findUserByUsername(cleanUsername);
  if (!targetUser) throw notFound('Usuario no encontrado');
  if (targetUser.id === req.user.id) {
    throw badRequest('No puedes compartir un recurso contigo mismo');
  }

  const saved = await upsertShare({
    resourceType,
    resourceId: targetId,
    userId: targetUser.id,
    role: cleanRole,
  });
  res.status(201).json({
    share: { id: saved.id, username: targetUser.username, role: saved.role },
  });
});

sharesRouter.delete('/:id', async (req, res) => {
  const id = parseId(req.params.id);
  if (!id) throw notFound('Permiso no encontrado');

  const share = await findShareById(id);
  if (!share) throw notFound('Permiso no encontrado');

  // Solo el dueño del archivo o carpeta puede revocar el acceso
  await requireResourceAccess(share.resource_type, share.resource_id, req.user.id, 'owner');
  await deleteShareById(share.id);
  res.status(204).end();
});