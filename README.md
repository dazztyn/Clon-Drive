# Clon Drive

Clon de Google Drive para el Taller 2 de Cloud Computing. Permite subir archivos con drag & drop y cancelar la subida, crear carpetas y compartir archivos y carpetas con otros usuarios con permiso de lectura o de edición.

| Pieza | Tecnología |
|---|---|
| Frontend | React + Vite |
| API y worker | Node 24 + Express 5 |
| Base de datos | PostgreSQL 17 |
| Archivos y cola | S3 y SQS en LocalStack 4.12 |
| Contenedores | Docker Compose |

## Requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) abierto y corriendo.
- Los puertos 3001, 4566, 5173 y 5432 libres.
- Node 18 o superior, solo si quieres correr la prueba automática.

## Levantar el proyecto

1. Clona el repositorio:
   ```bash
   git clone https://github.com/dazztyn/Clon-Drive.git
   cd Clon-Drive
   ```
2. Construye y levanta todos los servicios. No hace falta crear ningún `.env`: las variables ya están en `docker-compose.yml`.
   ```bash
   docker compose up -d --build
   ```
   La primera vez tarda unos minutos porque descarga las imágenes. La API y el worker esperan a que Postgres y LocalStack estén listos antes de arrancar.
3. Revisa que todo esté bien:
   ```bash
   curl localhost:3001/health
   ```
   Debe responder `{"ok":true,"db":"ok","bucket":"ok","queue":"ok"}`. Si responde 503 o no conecta, espera unos segundos y vuelve a intentarlo.
4. Abre **http://localhost:5173**, crea una cuenta y empieza a usarla.

Para probar el multiusuario, abre una ventana de incógnito (u otro navegador) y crea una segunda cuenta.

## Servicios

| Servicio | Puerto | Para qué sirve |
|---|---|---|
| `frontend` | 5173 | La web |
| `backend` | 3001 | La API |
| `worker` | — | Lee la cola SQS y sube los archivos a S3 |
| `localstack` | 4566 | S3 (bucket `clon-drive`) y SQS (cola `uploads`) |
| `postgres` | 5432 | Base de datos (usuario, clave y BD: `clondrive`) |

## Comandos útiles

```bash
docker compose ps                          # estado de los servicios
docker compose logs -f backend worker      # ver los logs de la API y del worker
docker compose down                        # apagar todo (la BD se conserva)
docker compose down -v                     # apagar todo y BORRAR la BD
node scripts/test-3-users.mjs              # prueba de punta a punta con 3 usuarios
docker compose exec localstack awslocal s3 ls s3://clon-drive --recursive   # ver los archivos en el bucket
```

La prueba con 3 usuarios está explicada en [docs/prueba-3-usuarios.md](docs/prueba-3-usuarios.md), y el guion de la demo en [docs/guion-demo.md](docs/guion-demo.md).

## Problemas comunes

- **La descarga de un archivo antiguo falla con 404.** LocalStack no guarda datos: si se reinició (por ejemplo, al cerrar Docker Desktop), los archivos de S3 se pierden pero la base de datos los sigue listando. Corre `docker compose down -v` y `docker compose up -d --build` para empezar de cero.
- **Un puerto está ocupado.** Cierra el programa que lo usa (por ejemplo, otro Postgres local en el 5432) o cambia el puerto publicado en `docker-compose.yml`.
- **Cambiaste `db/init.sql` y no se aplicó.** El esquema solo se crea cuando la BD está vacía: corre `docker compose down -v`.
- **Cambiaste código y no se ve el cambio.** Vuelve a correr `docker compose up -d --build`.

## Desarrollar sin Docker

1. Levanta solo la infraestructura: `docker compose up -d postgres localstack`.
2. Copia `backend/.env.example` a `backend/.env`.
3. En `backend/`, corre `npm install` y `npm run dev` (API en el puerto 3001). Para el worker, en otra terminal: `node src/worker.js`.
4. En `frontend/`, corre `npm install` y `npm run dev` (web en el puerto 5173).

La arquitectura, el modelo de datos, la API y el alcance están documentados en [CLAUDE.md](CLAUDE.md).
