import { Router } from 'express';
import { requireAuth } from './auth.js';
import { requireFolderAccess } from './services/permission.service.js';
import { deleteObjectsWithRetry } from './services/storage.service.js';
import {
  findRootContents,
  findFolderContents,
  findBreadcrumbPath,
  createFolder,
  renameFolder,
  deleteFolderSubtree,
} from './repositories/folder.repository.js';
import { parseResourceName } from './validators.js';

export const foldersRouter = Router();
foldersRouter.use(requireAuth);

foldersRouter.get('/root/contents', async (req, res) => {
  const contents = await findRootContents(req.user.id);
  res.json({ folder: null, path: [], role: 'owner', ...contents });
});

foldersRouter.get('/:id/contents', async (req, res) => {
  const { folder, role } = await requireFolderAccess(req.params.id, req.user.id, 'read');
  const [path, contents] = await Promise.all([
    findBreadcrumbPath(folder.id, req.user.id, role === 'owner'),
    findFolderContents(folder.id),
  ]);
  res.json({
    folder: { id: folder.id, name: folder.name },
    path,
    role,
    ...contents,
  });
});

foldersRouter.post('/', async (req, res) => {
  const { name, parentId = null } = req.body ?? {};
  const cleanName = parseResourceName(name, 'El nombre de la carpeta');

  let resolvedParentId = null;
  if (parentId !== null) {
    const { folder: parent } = await requireFolderAccess(parentId, req.user.id, 'owner');
    resolvedParentId = parent.id;
  }

  const folder = await createFolder({
    name: cleanName,
    parentId: resolvedParentId,
    ownerId: req.user.id,
  });
  res.status(201).json({ folder });
});

foldersRouter.patch('/:id', async (req, res) => {
  const cleanName = parseResourceName(req.body?.name, 'El nombre de la carpeta');
  const { folder } = await requireFolderAccess(req.params.id, req.user.id, 'edit');
  const updated = await renameFolder(folder.id, cleanName);
  res.json({ folder: updated });
});

foldersRouter.delete('/:id', async (req, res) => {
  const { folder } = await requireFolderAccess(req.params.id, req.user.id, 'edit');
  const s3keys = await deleteFolderSubtree(folder.id);
  await deleteObjectsWithRetry(s3keys);
  res.status(204).end();
});