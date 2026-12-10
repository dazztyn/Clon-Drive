import axios from 'axios';

const TOKEN_KEY = 'token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:3001' });

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Sesión expirada: App.jsx registra aquí qué hacer (volver al login).
// Se registra desde afuera porque api.js no conoce React ni el estado de App.
let onUnauthorized = null;
export const setUnauthorizedHandler = (handler) => {
  onUnauthorized = handler;
};

// En login y registro un 401 significa "usuario o contraseña incorrectos", no sesión vencida
const AUTH_FORMS = ['/auth/login', '/auth/register'];
const isAuthFormUrl = (url = '') => AUTH_FORMS.some((path) => url === path || url.startsWith(`${path}?`));

// Cualquier respuesta 401 con un token guardado = el token venció o el usuario ya no existe
api.interceptors.response.use(
  (response) => response,
  (err) => {
    if (err.response?.status === 401 && getToken() && !isAuthFormUrl(err.config?.url)) {
      setToken(null);
      onUnauthorized?.();
    }
    return Promise.reject(err);
  }
);

export const errorMessage = (err) => err.response?.data?.error ?? 'No se pudo conectar con el servidor';

// Lee el nombre desde Content-Disposition. Primero la forma RFC 5987 (filename*=UTF-8''...),
// que es la que trae bien las tildes, y si no la forma simple (filename="...").
function filenameFrom(header) {
  if (!header) return null;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1]);
    } catch {
      // Viene mal codificado: se intenta con la forma simple
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : null;
}

// Un <a href> o un <img src> no pueden mandar el header Authorization, así que el archivo
// se pide con axios como blob. Lo usan la descarga y la vista previa de imágenes.
async function requestFile(id) {
  try {
    return await api.get(`/files/${id}/download`, { responseType: 'blob' });
  } catch (err) {
    // Con responseType 'blob' el error {error: "..."} también llega como blob: se convierte a JSON
    // para que errorMessage() funcione igual que en el resto de la app.
    const body = err.response?.data;
    if (body instanceof Blob) {
      try {
        err.response.data = JSON.parse(await body.text());
      } catch {
        // No era JSON: errorMessage() usará su mensaje genérico
      }
    }
    throw err;
  }
}

export async function fetchFileBlob(id) {
  return (await requestFile(id)).data;
}

export async function downloadFile(id, fallbackName) {
  const res = await requestFile(id);
  const name = filenameFrom(res.headers['content-disposition']) ?? fallbackName;
  const url = URL.createObjectURL(res.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Se libera después del click para no ocupar memoria con el archivo
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
