# Prueba completa con 3 usuarios y archivos de cada tipo

Esta guía cubre la verificación integral de **Clon Drive** con 3 usuarios (`alice`, `bob`, `carol`) y todos los tipos de archivo requeridos en el enunciado del taller (imágenes `.png`, `.jpg`, `.jpeg`, `.webp`, `.raw`, audio `.mp3`/`.wav`, video `.mp4`, y documentos `.pdf`, `.docx`, `.pptx`).

---

## 1. Requisitos previos

Levantar todo el stack contenerizado desde la raíz del proyecto:

```bash
docker compose up -d --build
```

Verificar que los 5 servicios (`postgres`, `localstack`, `backend`, `worker`, `frontend`) están arriba y que `/health` responde todo en `ok`:

```bash
docker compose ps
curl http://localhost:3001/health
```

Respuesta esperada:

```json
{"ok":true,"db":"ok","bucket":"ok","queue":"ok"}
```

---

## 2. Prueba automatizada E2E (`scripts/test-3-users.mjs`)

El script [scripts/test-3-users.mjs](../scripts/test-3-users.mjs) ejecuta automáticamente todo el flujo contra la API usando Node (v18+):

```bash
node scripts/test-3-users.mjs
```

> Si la API corre en otro puerto o host, puedes pasar `API_URL=http://localhost:3001 node scripts/test-3-users.mjs`.

### Qué valida el script

1. **Healthcheck**: PostgreSQL, bucket S3 (`clon-drive`) y cola SQS (`uploads`) operativos.
2. **3 usuarios + auth**: registra 3 usuarios únicos (`alice_*`, `bob_*`, `carol_*`), valida `409` en registro duplicado, `401` en login inválido, `200` en `/auth/me` y `401` con token inválido.
3. **Carpetas y breadcrumb**: crea `Proyecto Demo` y la subcarpeta `Multimedia`, verificando la ruta en `path`.
4. **Archivos de cada tipo vía cola SQS + worker -> S3**: sube `.png`, `.jpg`, `.jpeg`, `.webp`, `.raw`, `.mp3`, `.wav`, `.mp4`, `.pdf` (con `ñ` y tilde), `.docx` y `.pptx`; espera la transición `pending` → `ready`.
5. **Descarga individual**: descarga cada archivo y valida coincidencia byte a byte y header `Content-Disposition` en RFC 5987 (`filename*=UTF-8''...`).
6. **Cancelación en cola**: sube archivos y ejecuta `POST /files/:id/cancel` verificando que un archivo cancelado en `pending` desaparece del listado (o recibe `409` si el worker ya lo tomó).
7. **Aislamiento multiusuario y permisos (`Lector` vs `Editor`)**:
   - Comprueba que `bob` y `carol` parten con raíz vacía y reciben `403` sobre recursos no compartidos de `alice`.
   - Comparte un archivo individual (`contrato.pdf`) con `bob` (`read`) y `carol` (`edit`): `bob` descarga (`200`) pero recibe `403` al renombrar/eliminar/compartir; `carol` renombra (`200`).
   - Comparte carpetas con herencia: `bob` (`read` en `Multimedia`) accede a la subcarpeta y descarga archivos descendientes (`200`) sin ver carpetas privadas superiores en el breadcrumb, y recibe `403` al editar; `carol` (`edit` en `Proyecto Demo`) hereda edición sobre `Multimedia` y sus archivos (renombra subcarpeta y elimina archivo).
   - Valida errores al compartir (`404` usuario inexistente, `400` compartir consigo mismo) y revocación (`DELETE /shares/:id` devuelve `403` posterior para `bob`).
8. **Sesión y 401**: confirma que errores `403`/`404` no invalidan el token (`GET /auth/me` sigue en `200`), mientras que un token manipulado devuelve `401`.

---

## 3. Verificación manual en el navegador + LocalStack S3

Complementa la prueba E2E verificando el comportamiento visual y del bucket:

1. **Preparar archivos de prueba** (uno de cada tipo: `.png`/`.jpg`/`.webp`/`.raw`, `.mp3`/`.wav`, `.mp4`, `.pdf`/`.docx`/`.pptx`, más un archivo pesado de video para probar la cancelación).
2. **Abrir 3 sesiones independientes** en `http://localhost:5173` (ventana normal, ventana incógnito y otro navegador o perfil):
   - Usuario 1 (`alice`): crea cuenta desde **Crear cuenta** → **Registrarme**.
   - Usuario 2 (`bob`): crea cuenta.
   - Usuario 3 (`carol`): crea cuenta.
3. **Subida + Drag & Drop + Cola + Bucket (`alice`)**:
   - Arrastra una imagen, un audio, un video y un documento al panel de **Mi unidad**.
   - Observa en el panel **Subidas** los estados `En cola` → `Guardando en S3` → `Listo`.
   - Confirma en S3 que los objetos existen dentro del bucket `clon-drive`:
     ```bash
     docker compose exec localstack awslocal s3 ls s3://clon-drive --recursive
     ```
4. **Cancelación (`alice`)**:
   - Sube un archivo grande y presiona **Cancelar** mientras está subiendo o en estado `En cola`. Verifica que no aparece en la carpeta ni en S3.
5. **Compartir y roles (`alice` → `bob` y `carol`)**:
   - Crea una carpeta `Equipo`, sube un archivo dentro, abre `⋯` → **Compartir** y agrega a `bob` como **Lector** y a `carol` como **Editor**.
   - En la sesión de `bob` → pestaña **Compartido conmigo**: verifica la etiqueta **Lector**, abre `Equipo`, abre vista previa o **Descargar**, y comprueba que en `⋯` NO aparecen **Renombrar**, **Compartir** ni **Eliminar**.
   - En la sesión de `carol` → pestaña **Compartido conmigo**: verifica la etiqueta **Editor**, renombra el archivo dentro de `Equipo` y comprueba que el cambio se refleja para `alice` y `bob`.
6. **Cierre de sesión solo ante `401`**:
   - Provoca un error distinto a `401` (por ejemplo, compartir con un usuario inexistente → `404`, o intentar acción sin permiso → `403`): la aplicación muestra la alerta roja pero **mantiene la sesión abierta**.
   - En DevTools (`Application` → `Local Storage`), modifica el valor de `token` por un texto inválido y realiza cualquier acción (por ejemplo, cambiar de pestaña o recargar): la API responde `401`, el frontend limpia el token, redirige al login y muestra el aviso **«Tu sesión expiró. Inicia sesión de nuevo.»**.
