# Guion de Demo — Los 8 Criterios Funcionales en Orden

Duración estimada: **5 a 7 minutos**.
Objetivo: demostrar el funcionamiento al **100%** del Clon de Google Drive siguiendo en orden exacto los **8 criterios funcionales del enunciado** (y cubriendo los criterios técnicos de Docker, LocalStack S3 y cola SQS de la rúbrica).

---

## Preparación previa a la demo (antes de presentar)

1. Levantar los contenedores y comprobar salud:
   ```bash
   docker compose up -d --build
   docker compose ps
   curl http://localhost:3001/health
   ```
   *(Muestra brevemente que `frontend`, `backend`, `worker`, `postgres` y `localstack` están corriendo en Docker — criterio de contenerización de la rúbrica).*
2. Tener listas **3 ventanas** apuntando a `http://localhost:5173`:
   - Ventana 1 (normal): para **`alice`** (dueña).
   - Ventana 2 (incógnito): para **`bob`** (lector).
   - Ventana 3 (segundo perfil/navegador): para **`carol`** (editora).
3. Tener preparada una carpeta local con archivos de prueba:
   - Imagen (`.png`, `.jpg` o `.webp`, y opcionalmente `.raw`)
   - Audio (`.mp3` o `.wav`)
   - Video pequeño (`.mp4`) + un video pesado (>100 MB) para cancelar la subida
   - Documentos (`.pdf` —idealmente con tilde o `ñ` en el nombre—, `.docx`, `.pptx`)

---

## Recorrido en orden por los 8 criterios funcionales

### 1. Subir archivos de distintos tipos (imágenes, audio, video, documentos)
- **Qué hacer (en sesión de `alice`):**
  1. En **Mi unidad**, hacer clic en **`↑ Subir archivos`**.
  2. Seleccionar al menos 3 tipos distintos (por ejemplo: una imagen `.png`/`.webp`, un audio `.mp3`, un video `.mp4` y documentos `.pdf`/`.docx`/`.pptx`).
  3. Mostrar el panel flotante **Subidas** abajo a la derecha pasando por **`En cola`** → **`Guardando en S3`** → **`Listo`**.
  4. Mostrar que la grilla renderiza miniaturas para las imágenes e íconos diferenciados para audio, video y documentos, y abrir una imagen para mostrar la vista previa.
- **Qué mencionar:** el API recibe el archivo en disco compartido, registra la fila en PostgreSQL y encola el trabajo en **SQS** (`202 Accepted`); el **worker** lo sube por stream al bucket **S3 en LocalStack**.

---

### 2. Acción Drag & Drop hacia el bucket
- **Qué hacer (en sesión de `alice`):**
  1. Arrastrar un documento (por ejemplo `.pdf` o `.docx`) directamente desde el explorador de archivos sobre el panel de **Mi unidad**.
  2. Mostrar el overlay azul: *«Suelta los archivos para subirlos a «Mi unidad»»*.
  3. Soltar el archivo y esperar a que aparezca **`Listo`**.
  4. En la terminal, confirmar que los archivos están almacenados realmente en el bucket S3 de LocalStack:
     ```bash
     docker compose exec localstack awslocal s3 ls s3://clon-drive --recursive
     ```
- **Qué mencionar:** cada objeto queda guardado en S3 bajo `users/<ownerId>/<fileId>`, desacoplado del servidor HTTP gracias a la cola SQS.

---

### 3. Crear directorios (carpetas)
- **Qué hacer (en sesión de `alice`):**
  1. Hacer clic en **`+ Nueva carpeta`**, escribir `Proyecto Taller` y presionar **Crear**.
  2. Abrir `Proyecto Taller` y crear adentro una subcarpeta `Entregables`.
  3. Entrar a `Entregables`, mostrar la barra de navegación (breadcrumb **`Mi unidad › Proyecto Taller › Entregables`**) y el botón **`← Volver`**.
  4. Subir (o arrastrar) un archivo dentro de `Entregables` para que quede contenido en la jerarquía.
- **Qué mencionar:** las carpetas soportan anidamiento arbitrario con `parent_id` en PostgreSQL y navegación con ruta recursiva.

---

### 4. Soportar multiusuario
- **Qué hacer:**
  1. Mostrar que `alice` ya tiene su cuenta activa y sus archivos en **Mi unidad**.
  2. Pasar a la **Ventana 2**, ir a **Crear cuenta**, registrar a **`bob`** y entrar. Mostrar que su **Mi unidad** está completamente vacía y aislada.
  3. Pasar a la **Ventana 3**, registrar a **`carol`** y entrar. Mostrar su unidad propia e independiente.
- **Qué mencionar:** cada usuario se autentica con JWT y contraseña cifrada con `bcryptjs`; ningún usuario puede acceder a archivos de otro sin un permiso explícito.

---

### 5. Cancelar la carga de un archivo en curso
- **Qué hacer (en sesión de `alice`):**
  1. Arrastrar o seleccionar el archivo pesado (>100 MB) para que la transferencia HTTP o el estado en cola sea visible durante unos segundos.
  2. En el panel flotante **Subidas**, presionar **`Cancelar`** mientras está enviándose (o en **`En cola`**).
  3. Mostrar que cambia a **`Cancelado`**, no aparece en la carpeta al recargar y tampoco se sube al bucket S3.
- **Qué mencionar:** si se cancela durante el envío HTTP se aborta la petición (`AbortController`) y `multer` borra el temporal; si ya estaba en cola (`pending`), `POST /files/:id/cancel` lo marca `cancelled` y el worker lo descarta al leer SQS.

---

### 6. Descarga de archivos individuales
- **Qué hacer (en sesión de `alice`):**
  1. En un archivo individual (por ejemplo el `.pdf` con tilde/`ñ`), abrir el menú **`⋯`** y hacer clic en **`Descargar`** (también se puede mostrar desde el botón **Descargar** dentro de la vista previa).
  2. Mostrar que el navegador descarga el archivo con su nombre original exacto (incluyendo tildes/`ñ`) y contenido íntegro.
- **Qué mencionar:** la API hace streaming directo desde S3 (`GET /files/:id/download`) enviando el encabezado `Content-Disposition` en formato RFC 5987 (`filename*=UTF-8''...`).

---

### 7. Permisos de solo lectura y de edición en archivos y directorios
- **Qué hacer:**
  1. En la sesión de `alice`, compartir un archivo individual (o la carpeta `Proyecto Taller`) asignando a **`bob`** el rol **`Lector`** y a **`carol`** el rol **`Editor`**.
  2. **Probar rol `Lector` (Ventana 2 - `bob`):**
     - Ir a **Compartido conmigo**. Mostrar el badge **`Lector`**.
     - Entrar a `Proyecto Taller` → `Entregables` (herencia de permisos en subcarpetas y archivos).
     - Abrir el menú **`⋯`** del archivo: solo permite **Vista previa** / **Descargar** (no aparecen **Renombrar**, **Compartir** ni **Eliminar**). Descargar el archivo para demostrar acceso de lectura.
  3. **Probar rol `Editor` (Ventana 3 - `carol`):**
     - Ir a **Compartido conmigo**. Mostrar el badge **`Editor`**.
     - Entrar a `Proyecto Taller` → `Entregables`, abrir **`⋯`** → **`Renombrar`**, cambiar el nombre del archivo y guardar.
     - Opcionalmente, eliminar uno de los archivos de prueba con **`⋯`** → **`Eliminar`** para demostrar ambos permisos de edición exigidos por el enunciado (renombrar y eliminar).
     - Mostrar en la sesión de `alice` que el cambio se refleja inmediatamente al recargar.
- **Qué mencionar:** el backend valida cada operación (`PATCH`, `DELETE`, `GET`) mediante una consulta recursiva (CTE) sobre la carpeta y sus ancestras; si el usuario no tiene permiso, la API responde `403` y el frontend muestra la alerta **sin cerrar la sesión** (el frontend solo cierra sesión ante un `401`).

---

### 8. Compartir archivos de forma interna por nombre único de usuario
- **Qué hacer (en sesión de `alice`):**
  1. Abrir **`⋯`** → **`Compartir`** en un archivo o carpeta.
  2. Mostrar que el formulario pide únicamente el **Nombre de usuario** (sin generar URLs públicas ni enlaces externos).
  3. Probar brevemente qué ocurre al ingresar un usuario que no existe (la API responde `404` y se muestra el error en el diálogo sin perder la sesión).
  4. Mostrar la lista **Personas con acceso** donde figuran `bob` y `carol`: cambiar el rol de `bob` o presionar **`Quitar`** para revocar su acceso en vivo.
  5. Refrescar en la ventana de `bob` y confirmar que el recurso desaparece de **Compartido conmigo**.

---

## Cierre opcional (pulido de sesión 401)
Si el evaluador pregunta por expiración o invalidez de sesión:
1. Mostrar que un error `403` o `404` mantiene al usuario autenticado.
2. Invalidar el token en `Local Storage` desde DevTools y hacer cualquier acción: la API responde **`401`**, el frontend borra el token, desmonta Drive y vuelve al login con el aviso **«Tu sesión expiró. Inicia sesión de nuevo.»**.
