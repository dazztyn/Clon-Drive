// Roles que devuelve la API: 'owner' (dueño), 'edit' (editor) o 'read' (lector)
export const ROLE_LABEL = { owner: 'Dueño', edit: 'Editor', read: 'Lector' };

export const canEdit = (role) => role === 'owner' || role === 'edit';
