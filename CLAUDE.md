# Clon Drive — Taller 2 Cloud Computing

Clon de Google Drive. Monorepo con `backend/` (Node + Express) y `frontend/` (React + Vite), levantado con Docker Compose.

## Requisitos del enunciado (todos obligatorios, "debe funcionar al 100%")

Funcionales:
1. Subir archivos: imágenes (.png, .jpeg, .jpg, .raw, .webp), audio, video y documentos (.docx, .pptx, .pdf, etc.).
2. Drag & drop.
3. Crear carpetas.
4. Multiusuario.
5. Cancelar una carga en curso.
6. Descargar archivos individuales (no hace falta descargar carpetas).
7. Permisos por archivo y por carpeta: **lectura** o **edición** (edición = renombrar y eliminar).
8. Compartir internamente usando el nombre de usuario único (sin URLs públicas).
9. El frontend tiene que ser React. El backend es libre, pero hay que justificarlo en la presentación.

Técnicos:
- **LocalStack** para el bucket (S3).
- Proyecto contenerizado (Docker).
- **Colas** para la carga de archivos.

Presentación (Canva/PPT): arquitectura de software, arquitectura de sistema (uso de cada servicio), visuales, alcance (qué hace y qué no), división de tareas, metodología. **No se permite Scrum**: usamos cascada.

## Rúbrica (39 pts: 13 criterios de 0 a 3)

Criterios copiados textuales de la rúbrica.

| Criterio | Dónde se cubre | Estado |
|---|---|---|
| La web permite arrastrar y soltar el documento para subirlo a un bucket | Fase 4 | ✅ |
| El archivo cargado se le puede asignar accesos (lectura o editor) | Fase 6 | ✅ |
| En la web puedo crear directorios | Fase 3 | ✅ |
| Mientras se carga el documento puedo cancelarlo a mitad de subida | Fase 4 | ✅ |
| Se implementa correctamente el sistema de compartir archivos o directorios completos de forma interna | Fase 6 | ✅ |
| La web permite subir almenos 3 tipos de archivos con extension .png, jpeg, .jpg, .raw o .webp, o audio o documentos .docx, .pptx, .pdf. | Fase 4 | ✅ |
| El proyecto fue contenerizado con Docker o Podman | Fases 0 y 1 | ✅ |
| El sistema permite el uso de multiusuarios | Fase 2 | ✅ |
| La presentacion cuenta con todas las diapositivas solicitadas en el enunciado del taller | Presentación | ⏳ |
| La arquitectura del software es coherente y esta debidamente justificada | Presentación | ⏳ |
| La arquitectura de la infraestructura es coherente y esta debidamente justificada | Presentación | ⏳ |
| Explican de forma coherente y tecnica el por qué del uso de la metodologia seleccionada por el equipo | Presentación | ⏳ |
| Explican de forma clara y coherente la división de tareas entre los integrantes. | Presentación | ⏳ |

La descarga (requisito 6 del enunciado) no tiene puntaje en la rúbrica, pero el enunciado la exige y sin ella no se puede demostrar el permiso de lectura.

## Stack

| Pieza | Elección |
|---|---|
| Frontend | React + Vite, axios (barra de progreso y `AbortController` para cancelar) |
| API | Node 24 + Express 5 |
| Worker | Mismo código del backend, otro proceso: `node src/worker.js` |
| BD | PostgreSQL con `pg` (sin ORM). El esquema va en un `.sql` que corre al iniciar el contenedor |
| Auth | JWT (`jsonwebtoken`) + `bcryptjs` |
| Archivos | S3 en LocalStack (`@aws-sdk/client-s3`) |
| Cola | SQS en LocalStack (`@aws-sdk/client-sqs`) |
| Subida al API | `multer` con `diskStorage` en un volumen compartido entre API y worker |

## Arquitectura

```
Navegador (React) ──HTTP──> API (Express) ──> Postgres
                               │  guarda el archivo temporal en el volumen compartido
                               └──> SQS (mensaje con fileId)
Worker <── SQS ── lee el temporal ──> S3 (LocalStack) ──> marca el archivo como 'ready' en Postgres
```

### Capas del backend
- **Rutas** ([auth.js](backend/src/auth.js), [folders.js](backend/src/folders.js), [files.js](backend/src/files.js), [shares.js](backend/src/shares.js)): validan la entrada con [validators.js](backend/src/validators.js), piden el permiso y responden. No escriben SQL.
- **Servicios**: [permission.service.js](backend/src/services/permission.service.js) decide quién puede hacer qué (`requireFolderAccess` / `requireFileAccess`), y [storage.service.js](backend/src/services/storage.service.js) lee y borra objetos en S3.
- **Repositorios** ([backend/src/repositories/](backend/src/repositories/)): todas las consultas SQL, separadas por tabla (`file`, `folder`, `share`).
- **Errores**: [errors.js](backend/src/errors.js) define `HttpError` (`badRequest`, `forbidden`, `notFound`, `conflict`). Las rutas lanzan el error y el manejador central de [server.js](backend/src/server.js) responde `{error}` con su status.
- **Worker** ([worker.js](backend/src/worker.js)): proceso aparte con la misma imagen. Solo habla con SQS, S3 y Postgres.

### Flujo de carga
1. El front hace `POST /files?folderId=<id>` (multipart) usando axios, con progreso y `AbortController`.
2. La API guarda el temporal, inserta `files` con `status='pending'`, envía `{fileId}` a SQS y responde `202`.
3. El worker recibe el mensaje y vuelve a leer el estado en la BD. Si es `cancelled`, borra el temporal y descarta el mensaje. Si no, lo marca `uploading`, lo sube a S3 como `users/<ownerId>/<fileId>`, lo marca `ready` y borra el temporal.
4. Cancelar tiene dos casos:
   - Durante la transferencia HTTP: el front aborta la petición y la API borra el archivo parcial.
   - Ya en cola: `POST /files/:id/cancel` solo se acepta si el estado es `pending` y lo cambia a `cancelled`.
5. Si algo falla, el estado queda en `failed`.

## Modelo de datos

```sql
users   (id, username UNIQUE, password_hash, created_at)
folders (id, name, parent_id NULL -> folders, owner_id -> users, created_at)
files   (id, name, folder_id NULL -> folders, owner_id, s3_key, mime, size,
         status: pending|uploading|ready|cancelled|failed, created_at)
shares  (id, resource_type: file|folder, resource_id, user_id -> users,
         role: read|edit, UNIQUE(resource_type, resource_id, user_id))
```
`parent_id` y `folder_id` en `NULL` significan la raíz del usuario.

`shares.resource_id` no tiene FK porque puede apuntar a `folders` o a `files`. Al eliminar un archivo o una carpeta (incluidos sus descendientes), hay que borrar sus `shares` a mano.

### Reglas de permisos
- El **dueño** puede hacer todo, incluido compartir.
- Para el resto, el permiso sale de un `share` sobre el recurso **o sobre cualquier carpeta ancestra** (CTE recursiva). Si hay varios, gana `edit` sobre `read`.
- `read` permite ver y descargar. `edit` permite además renombrar y eliminar, como define el enunciado.
- Solo el dueño puede compartir y crear contenido dentro de sus carpetas. Esto es una decisión de alcance: hay que mencionarla en la presentación.
- Al eliminar una carpeta se borran en cascada sus hijos y los objetos en S3.

### Alcance: lo que el sistema no hace
- No descarga carpetas completas (el enunciado no lo exige).
- Un invitado, aunque tenga `edit`, no puede subir archivos ni crear carpetas dentro de lo que le compartieron, y tampoco puede volver a compartirlo.
- No hay links públicos: solo se comparte por nombre de usuario.
- No se pueden mover archivos ni carpetas, y no hay papelera ni historial de versiones.
- Cada archivo puede pesar como máximo 1 GB (`MAX_FILE_SIZE`).
- Los archivos viven en LocalStack, que no persiste datos entre reinicios.

## API

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Devuelven `{token, user}` |
| GET | `/auth/me` | Usuario actual |
| GET | `/folders/root/contents`, `/folders/:id/contents` | `{folder, path, role, folders, files}` de un nivel (requiere read) |
| POST | `/folders` | `{name, parentId}` (solo el dueño de la carpeta padre) |
| PATCH / DELETE | `/folders/:id` | Renombrar / eliminar con todo su contenido (requiere edit). DELETE responde 204 |
| POST | `/files?folderId=` | Multipart (campo `file`, solo el dueño de la carpeta). Responde 202 con `{id, status}` |
| GET | `/files/:id` | `{file, role}`: estado y metadatos (el front consulta hasta que quede `ready`) |
| POST | `/files/:id/cancel` | Cancela si está `pending` (solo el dueño); si no, 409 |
| GET | `/files/:id/download` | Stream desde S3 con `Content-Disposition` en RFC 5987 (requiere read; 409 si no está `ready`) |
| PATCH / DELETE | `/files/:id` | Renombrar / eliminar (requiere edit). DELETE responde 204 |
| GET | `/shares?resourceType=&resourceId=` | Con quién está compartido un recurso (solo el dueño) |
| POST | `/shares` | `{resourceType, resourceId, username, role}` (solo el dueño). Si ya existía, cambia el rol |
| GET | `/shares/with-me` | `{folders, files}` compartidos directamente conmigo, con dueño y rol |
| DELETE | `/shares/:id` | Quitar acceso (solo el dueño). Responde 204 |

Todas las rutas salvo `/health` y `/auth/*` requieren `Authorization: Bearer <token>`.

## Plan por fases (cascada)

- [x] **0. Base**: Express con `/health`, React + Vite, Docker Compose (backend y frontend).
- [x] **1. Infra**: LocalStack 4.12 (S3 + SQS) y Postgres 17 en compose, con `healthcheck`. [infra/localstack/init.sh](infra/localstack/init.sh) crea el bucket `clon-drive` y la cola `uploads`. [db/init.sql](db/init.sql) tiene el esquema completo. El servicio `worker` ([backend/src/worker.js](backend/src/worker.js)) ya lee la cola, pero por ahora solo registra los mensajes y los borra. Los clientes están en [backend/src/db.js](backend/src/db.js) y [backend/src/aws.js](backend/src/aws.js). `GET /health` revisa la BD, el bucket y la cola, y responde 503 si alguno falla. Backend y worker esperan a que Postgres y LocalStack estén `healthy`.
- [x] **2. Auth**: [backend/src/auth.js](backend/src/auth.js) tiene `POST /auth/register` (201, o 409 si el usuario existe), `POST /auth/login` (401 si las credenciales fallan) y `GET /auth/me`, y exporta el middleware `requireAuth`, que deja `req.user = {id, username}`. El usuario tiene entre 3 y 30 caracteres `[a-zA-Z0-9_.-]` y la contraseña entre 6 y 72 (el límite de bcrypt). El JWT dura 7 días. `server.js` tiene un 404 JSON y un manejador de errores que siempre responde `{error}`. En el front, [frontend/src/api.js](frontend/src/api.js) es la instancia de axios que agrega el token guardado en `localStorage`, y [frontend/src/AuthForm.jsx](frontend/src/AuthForm.jsx) es el login y registro. Ya se eliminó la plantilla de Vite.
- [x] **3. Carpetas**: [backend/src/folders.js](backend/src/folders.js) tiene `GET /folders/root/contents`, `GET /folders/:id/contents` y `POST /folders`. El contenido viene como `{folder, path, folders, files}`: `path` es la ruta desde la raíz (sale de una CTE recursiva) y `files` excluye los `cancelled`. Un id inválido o inexistente da 404 y una carpeta sin acceso da 403 (desde la fase 6 lo decide `requireFolderAccess`). Se permiten nombres repetidos, como en Drive. En el front, [frontend/src/Drive.jsx](frontend/src/Drive.jsx) lista, crea (con [NewFolderDialog.jsx](frontend/src/components/NewFolderDialog.jsx)) y navega con breadcrumb. La carpeta actual vive en el estado de React, no en la URL, así que el botón "atrás" del navegador no navega entre carpetas.
- [x] **4. Carga con cola**: [backend/src/files.js](backend/src/files.js) tiene `POST /files?folderId=` (multipart, campo `file`), `GET /files/:id` y `POST /files/:id/cancel`. La carpeta destino va en la query para validarla antes de recibir el archivo. El mensaje a SQS es `{fileId, tmpName}`. multer escribe en el volumen `uploads` (`UPLOAD_DIR=/uploads`), compartido entre API y worker, con un límite de `MAX_FILE_SIZE` (1 GB; si se pasa, responde 413). El nombre llega en latin1 desde busboy y se convierte a UTF-8. Si el cliente aborta a mitad de la transferencia, multer borra el parcial y el manejador de errores no responde (`req.readableAborted`). [backend/src/worker.js](backend/src/worker.js) pasa el estado a `uploading` con un UPDATE atómico (solo desde `pending`/`uploading`, así que un cancelado nunca se sube), sube a S3 por stream con `ContentLength`, marca `ready` + `s3_key` o `failed`, y borra el temporal. Si la BD falla, no borra el mensaje y SQS lo reintenta. `VisibilityTimeout` es de 300 s. En el front, [frontend/src/hooks/useUploads.js](frontend/src/hooks/useUploads.js) maneja cada subida (axios con `onUploadProgress` y `AbortController`, y luego consulta `GET /files/:id` cada segundo; deja de consultar ante 401/403/404 o 5 fallos seguidos, y al desmontarse aborta los envíos en curso), y [frontend/src/Drive.jsx](frontend/src/Drive.jsx) tiene el drag & drop nativo, el botón "Subir archivos", el panel de subidas con progreso y el botón "Cancelar" (en `sending` aborta el HTTP y en `pending` llama a `/cancel`; en `uploading` ya no se puede).
- [x] **5. Descarga, renombrar y eliminar**: `GET /files/:id/download` transmite el objeto de S3 con `pipeline` (si el usuario corta la descarga no es un 500) y arma `Content-Disposition` con un nombre ASCII de respaldo más `filename*=UTF-8''...` para tildes y ñ. `PATCH` renombra archivos y carpetas. Borrar un archivo elimina sus shares y su fila en una transacción y después el objeto en S3. Borrar una carpeta recorre el subárbol con una CTE recursiva, borra en una transacción los shares de todas las carpetas y archivos de adentro y la carpeta (el `ON DELETE CASCADE` se lleva el resto), y después borra los objetos con `DeleteObjects` en lotes de 1000. Si falla la limpieza de S3 solo se registra, porque la BD ya hizo `COMMIT`. En el front, como un `<a href>` no puede mandar el token, [frontend/src/api.js](frontend/src/api.js) pide el archivo como blob y lo guarda con el nombre que trae `Content-Disposition`. [ItemTile.jsx](frontend/src/components/ItemTile.jsx) muestra el menú de cada elemento (descargar, renombrar, compartir y eliminar con confirmación), la grilla muestra miniaturas de las imágenes de hasta 15 MB, y [PreviewDialog.jsx](frontend/src/components/PreviewDialog.jsx) abre la vista previa ampliada de cualquier imagen (la caché de [preview.js](frontend/src/components/preview.js) se vacía al cerrar sesión).
- [x] **6. Permisos y compartir**: [permission.service.js](backend/src/services/permission.service.js) ordena los roles `read < edit < owner`. Si el usuario es el dueño no consulta shares; si no, [share.repository.js](backend/src/repositories/share.repository.js) busca con una CTE el rol más alto entre el share del recurso y los de todas sus carpetas ancestras. [shares.js](backend/src/shares.js) tiene las rutas de compartir: 404 si el usuario no existe y 400 si te compartes a ti mismo. `GET /shares/with-me` devuelve solo lo compartido directamente; lo de adentro se navega con `/folders/:id/contents`, que también devuelve el `role`. El breadcrumb de un invitado se corta en la carpeta compartida más alta, para no mostrar los nombres de las carpetas privadas del dueño. En el front, Drive tiene las pestañas "Mi unidad" y "Compartido conmigo", [ShareDialog.jsx](frontend/src/components/ShareDialog.jsx) lista, agrega, cambia de rol y quita accesos, y [types/roles.js](frontend/src/types/roles.js) decide qué opciones del menú se muestran (solo una ayuda visual: el backend vuelve a revisar todo).
- [ ] **7. Pulido y demo**: hecho el cierre de sesión ante un 401 (interceptor de [api.js](frontend/src/api.js) + handler en [App.jsx](frontend/src/App.jsx), que además muestra "Reintentar" si `/auth/me` falla por red o 5xx), los errores mapeados con `HttpError`, la prueba con 3 usuarios ([scripts/test-3-users.mjs](scripts/test-3-users.mjs), explicada en [docs/prueba-3-usuarios.md](docs/prueba-3-usuarios.md)) y el guion de la demo ([docs/guion-demo.md](docs/guion-demo.md)). **Falta la presentación.**

Las fases 1, 2 y el layout del frontend se pueden trabajar en paralelo. Desde la fase 3 en adelante, todo depende de la 2.

## Comandos

```bash
docker compose up -d --build   # levanta todo
docker compose down            # baja todo
docker compose logs -f backend # logs de un servicio
docker compose down -v         # baja todo y BORRA la BD (necesario si cambias db/init.sql)
curl localhost:3001/health     # {"ok":true,"db":"ok","bucket":"ok","queue":"ok"}
node scripts/test-3-users.mjs  # prueba de punta a punta con 3 usuarios contra la API (necesita Node 18+)
```
Para desarrollar sin Docker: levanta solo la infraestructura con `docker compose up -d postgres localstack`, copia `backend/.env.example` a `backend/.env` y corre `npm run dev` en `backend/` (puerto 3001) y en `frontend/` (puerto 5173).

Servicios: API en 3001, frontend en 5173, LocalStack en 4566 y Postgres en 5432 (usuario, clave y BD: `clondrive`).

## Convenciones

- Código (variables, funciones, rutas) en inglés. Textos de la UI y commits en español.
- Las variables de entorno se documentan en el `.env.example` de cada carpeta. Nunca se commitea un `.env`.
- `VITE_API_URL` es `http://localhost:3001`: la usa el navegador, no un contenedor.
- La API responde errores como `{ error: "mensaje" }` con el status correcto: 400, 401, 403, 404, 409 o 413.
- Toda ruta que toque un recurso verifica el permiso en el backend. Nunca hay que confiar en el front para eso.

## Riesgos a vigilar

- Desde marzo de 2026, las imágenes nuevas de LocalStack piden `LOCALSTACK_AUTH_TOKEN`. Usamos la community `4.12`, que está congelada y arranca sin token. **No hay que cambiarla a `latest`.**
- LocalStack community no guarda datos: si se reinicia el contenedor, se pierden los archivos de S3 pero Postgres conserva las filas. Para dejar todo limpio usa `docker compose down -v`, y no reinicies LocalStack durante la demo.
- `SQS_QUEUE_URL` usa el host `localstack:4566` (en Docker) o `localhost:4566` (fuera de Docker). La URL que devuelve LocalStack por defecto (`sqs.us-east-1.localhost.localstack.cloud`) no resuelve desde otro contenedor.
- `JWT_SECRET` está fijo en `docker-compose.yml` porque es un secreto de desarrollo. Sin esa variable, la API no arranca.
- **Antes de la demo, `docker compose down -v` y levantar de nuevo.** Si LocalStack se reinició (por ejemplo al apagar Docker Desktop), las filas `ready` antiguas apuntan a objetos que ya no existen y su descarga falla con 404.
- La descarga desde la web carga el archivo entero en la memoria del navegador antes de guardarlo (blob). Con archivos cercanos a 1 GB se nota.
- Si se elimina un archivo mientras está en `uploading`, el worker termina de subirlo y el objeto queda huérfano en S3 (no se ve en la app).
- Si el worker muere con un mensaje recibido (por ejemplo con `docker compose stop worker` durante el long poll), ese mensaje queda invisible 300 s antes de reprocesarse. No se pierden datos, pero el archivo tarda en pasar a `ready` (o en limpiarse, si estaba cancelado). Durante la demo no hay que reiniciar el worker.
- El `curl.exe` de Windows manda los nombres de archivo en la página de códigos de la consola y no en UTF-8, así que las tildes salen mal si pruebas con curl. Con el navegador funcionan bien.
- Con LocalStack caído, `/health` tarda unos 12 s en responder 503 porque el SDK reintenta.
- `init.sh` tiene que tener saltos de línea LF. Lo asegura `.gitattributes`, pero si alguien lo edita en Windows hay que revisarlo.
- En Docker Desktop para Windows, los bind mounts no propagan cambios para hot reload. Por eso hoy los contenedores se reconstruyen con `--build`.
- Los archivos grandes de video nunca se cargan en RAM: se usa `diskStorage` y se sube a S3 por stream.
