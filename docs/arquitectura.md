# Arquitectura de projects-control-app

Panel privado (una sola persona usuaria) para llevar proyectos: URLs, accesos cifrados, ramas de GitHub, tareas, documentos y avance. Los diagramas son imágenes en `docs/img/`; su fuente [Mermaid](https://mermaid.js.org/) está en los `.mmd` de esa carpeta. Para regenerarlos: `npx -p @mermaid-js/mermaid-cli mmdc -i docs/img/<nombre>.mmd -o docs/img/<nombre>.png -s 2 -b white` (requiere Node reciente; no es parte de las dependencias del proyecto).

> Este documento describe el diseño. No incluye secretos ni hallazgos de seguridad pendientes.

## 1. Vista general

![Vista general de la arquitectura](img/vista-general.png)

| Capa | Archivos | Responsabilidad |
|---|---|---|
| Frontend | `public/index.html`, `js/*.js`, `style.css` | SPA sin bundler, con módulos ES nativos (`<script type="module" src="js/main.js">`): plantillas de texto, funciones `render`/`detail`/`dashboard`/`modal`, íconos SVG propios, tema claro/oscuro. Módulos: `state`, `util`, `icons`, `net`, `ui`, `nav`, `views`, `forms`, `actions`, `events`, `main` |
| Servidor | `app.js` | Rutas Express (async con el wrapper `ah`), sesión, CSRF, rate limit de login, CSP y cabeceras |
| Datos | `lib/store.js` → `store-json.js` / `store-mysql.js` | Misma interfaz async en ambos; se elige con `STORAGE` |
| Migraciones | `lib/db.js`, `migrations/*.sql` | Se aplican solas al arrancar, protegidas por `GET_LOCK` |
| Cifrado | `lib/crypto.js` | AES-256-GCM con clave derivada (scrypt) de `ENCRYPTION_KEY` |
| Archivos | `lib/uploads.js` | Validación, escritura atómica y borrado de adjuntos |
| GitHub | `lib/github.js` | Ramas, PR abiertos, último commit y CI de un repositorio (consulta en vivo, caché de 60 s) |
| Respaldo y avisos | `lib/backup.js`, `lib/alerts.js` | Exportación cifrada con passphrase; avisos calculados al consultar (respaldo atrasado, accesos sin rotar, vencimientos, SSL) |
| Red | `lib/netcheck.js` | Comprobación manual de URL (código HTTP, tiempo, vencimiento del SSL) con controles anti-SSRF |
| Segundo factor | `lib/totp.js` | TOTP (RFC 6238) y códigos de recuperación, sin dependencias |
| Plantillas | `lib/templates.js` | Tareas, ramas y vencimientos iniciales por tipo de proyecto |
| Scripts | `scripts/create-user.js`, `scripts/migrate-json-to-mysql.js`, `scripts/clean-uploads.js`, `scripts/verify-backup.js`, `scripts/restore-backup.js`, `scripts/reset-totp.js` | Alta de usuario; paso de `db.json` a MySQL; limpieza de adjuntos huérfanos; verificar y restaurar respaldos; desactivar el segundo factor desde el servidor |

## 2. Peticiones y sesión

![Flujo de login y peticiones](img/sesion.png)

- **Sesión sin estado:** la cookie `sid` contiene usuario, huella derivada del hash de contraseña (y del estado del segundo factor) y expiración (12 h), firmada con HMAC (`SESSION_SECRET`). Cambiar la contraseña, o activar o desactivar el segundo factor, invalida las cookies anteriores (mientras el segundo factor está desactivado, la huella es la de siempre).
- **Segundo factor opcional (TOTP):** con él activo, `POST /api/login` acepta la contraseña pero no abre sesión: devuelve un pase firmado de 5 minutos (con un prefijo de firma distinto al de la cookie) que `POST /api/login/totp` canjea por la sesión al presentar un código de la app o uno de recuperación. Un código ya usado no se acepta de nuevo, hay bloqueo por usuario tras 5 fallos seguidos (persistente: vale entre procesos) y los códigos de recuperación, de un solo uso, se guardan solo como hash.
- **Bloqueo por inactividad:** el navegador cierra la sesión de verdad tras 15 minutos sin actividad (ajustable con `localStorage['pca-idle-min']`).
- **CSRF:** todo método distinto de `GET` bajo `/api` exige la cabecera `X-Requested-With: projects-app`.
- **Secretos bajo demanda:** los listados nunca traen contraseñas; `GET …/credentials/:cid/secret` las descifra solo cuando el usuario pulsa «Ver» o «Copiar».
- **Errores:** el cliente recibe mensajes genéricos; el detalle va al log del servidor.

## 3. API

Todas las rutas cuelgan de `BASE_PATH` (en producción `/proyectos`) y, salvo el login, exigen sesión.

| Método | Ruta | Descripción |
|---|---|---|
| POST | `/api/login`, `/api/logout` | Entrar y salir |
| POST | `/api/login/totp` | Segundo paso del login (pase + código) |
| GET | `/api/me`, `/api/meta` | Usuario actual (y si tiene segundo factor); listas de estados, tipos y plantillas |
| POST | `/api/totp/setup`, `/api/totp/enable`, `/api/totp/disable` | Administrar el segundo factor (piden la contraseña y/o un código) |
| POST | `/api/password` | Cambiar contraseña (exige la actual) |
| GET / POST | `/api/projects` | Listar (con tareas, ramas, credenciales y archivos anidados) / crear |
| PUT / DELETE | `/api/projects/:pid` | Editar / eliminar (borra también sus archivos del disco) |
| POST / PUT / DELETE | `/api/projects/:pid/tasks[/:iid]` | Tareas (estados `todo`, `doing`, `done`; subtareas de un nivel, fecha límite y prioridad) |
| POST / PUT / DELETE | `/api/projects/:pid/branches[/:iid]` | Ramas |
| POST | `/api/projects/:pid/tasks/:iid/move` | Reordenar tareas (solo dentro del mismo nivel) |
| POST / PUT / DELETE | `/api/projects/:pid/reminders[/:iid]` | Vencimientos (dominio, SSL, hosting, licencia, otro; máx. 50) |
| POST / PUT / DELETE | `/api/projects/:pid/credentials[/:cid]` | Accesos; contraseña cifrada al guardar |
| GET | `/api/projects/:pid/credentials/:cid/secret` | Descifra la contraseña bajo demanda |
| POST | `/api/projects/:pid/credentials/:cid/rotated` | Marca la credencial como rotada hoy |
| GET | `/api/projects/:pid/activity?limit=` | Bitácora del proyecto (sin secretos; se conservan 500 eventos por proyecto y 200 globales) |
| POST | `/api/projects/:pid/credentials/import` | Importa filas de un CSV (todo o nada, máx. 200; el CSV se lee en el navegador) |
| POST | `/api/projects/:pid/sync-branches` | Sincroniza ramas desde GitHub |
| GET | `/api/projects/:pid/github` | PR abiertos, último commit y CI del repositorio |
| POST | `/api/projects/:pid/check` | Comprueba la URL guardada de producción o staging (nunca una URL enviada por el cliente) |
| POST | `/api/backup` | Exporta un respaldo cifrado (exige contraseña de la cuenta y una passphrase) |
| GET | `/api/alerts` | Avisos: respaldo atrasado, accesos sin rotar, vencimientos y certificados por vencer |
| POST | `/api/projects/:pid/files?name=` | Sube un archivo (cuerpo crudo, máx. 10 MB) |
| GET / DELETE | `/api/projects/:pid/files/:fid` | Descarga (como adjunto) / elimina |

Las operaciones sobre tareas, ramas y credenciales son **individuales**: nunca se reemplaza la lista completa, así no se pisan cambios entre procesos.

## 4. Base de datos

### Diagrama entidad-relación (MySQL)

![Diagrama entidad-relación de MySQL](img/base-de-datos.png)

- `users` no se relaciona con `projects`: la app es de una sola persona y todos los proyectos le pertenecen.
- Todas las claves foráneas usan `ON DELETE CASCADE`. Las filas de `project_files` se borran en cascada, pero los archivos en disco los elimina el código de `app.js`.
- `schema_migrations(version, applied_at)` registra las migraciones aplicadas.
- Los ids son 16 caracteres hexadecimales generados por la app, y el mismo formato sirve en JSON y en MySQL.

### Migraciones

| Archivo | Contenido |
|---|---|
| `001_init.sql` | `users`, `projects`, `tasks`, `branches`, `credentials` |
| `002_task_files.sql` | Adjuntos por tarea (reemplazado por la 003) |
| `003_project_files.sql` | Retira `task_files` y crea `project_files` |
| `004_activity_credentials.sql` | `activity_log` y, en `credentials`, `rotated_at`, `reveal_count`, `last_revealed_at` (ALTER idempotente) |
| `005_reminders.sql` | `reminders` (vencimientos por proyecto) |
| `006_tasks_extended.sql` | En `tasks`: `parent_id` (subtareas, con borrado en cascada), `due_date`, `priority` |
| `007_client_tags.sql` | En `projects`: `client` y `tags` (arreglo JSON) |
| `008_url_checks.sql` | `url_checks` (último resultado de cada comprobación de URL) |
| `009_totp.sql` | En `users`: secreto TOTP cifrado, estado, último paso usado, contador de fallos, bloqueo y hashes de recuperación |

Reglas: solo se agregan archivos nuevos y numerados; nunca se edita uno ya aplicado. Los `ALTER` se escriben de forma idempotente (se comprueba en `information_schema` antes de agregar la columna), porque MySQL no tiene `ADD COLUMN IF NOT EXISTS` y el script de migración desde JSON repite las migraciones. Se aplican al arrancar con un bloqueo `GET_LOCK` para que varios procesos de Passenger no choquen.

### Equivalente en modo JSON (`data/db.json`)

![Estructura equivalente en modo JSON](img/json.png)

Los hijos van **embebidos** en cada proyecto. La escritura es atómica (archivo temporal + rename) y cada acceso comprueba la firma del archivo (inodo, tamaño, mtime y ctime) para releerlo si otro proceso lo cambió.

## 5. Archivos adjuntos

![Flujo de archivos adjuntos](img/archivos.png)

- Se guardan fuera de `public/`, en `data/uploads` (o en `UPLOAD_DIR`), y nunca se sirven como estáticos.
- En disco el nombre es aleatorio; el nombre original es solo un dato y se limpia (sin rutas ni caracteres de control).
- Lista blanca: pdf, txt, md, csv, json, documentos y planillas de Office/ODF, png, jpg, gif, webp, zip. Se rechazan html, svg, js y similares.
- Incluye `data/uploads` en los respaldos, junto con `.env`.

## 6. Seguridad (controles de diseño)

- Login con bcrypt (12 rondas), rate limit por IP en memoria (8 intentos / 15 min).
- Cookie `httpOnly`, `SameSite=Strict`, `Secure`, firmada con HMAC.
- CSP `default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`, más `nosniff`, `X-Frame-Options`, `Referrer-Policy` y `Cache-Control: no-store`. No hay scripts, fuentes ni imágenes `data:` externos.
- SQL siempre parametrizado; los nombres de tabla y columna salen de listas fijas.
- Todo dato dinámico del frontend pasa por `esc()` o `textContent`; los enlaces externos llevan `rel="noopener noreferrer"`.
- Comprobación de URL: solo http/https sobre las URL ya guardadas, puertos 80/443/8080/8443, sin credenciales en la URL; se rechaza cualquier destino que resuelva a una dirección privada, local, de enlace local o de metadatos; la conexión se ancla a la dirección validada, las redirecciones se revalidan en cada salto, hay tiempo máximo y la respuesta solo expone código, tiempo y tipo de error.
- Respaldo: se cifra todo el archivo con una passphrase (AES-256-GCM, clave derivada con scrypt) y se exige la contraseña de la cuenta; no incluye usuarios ni adjuntos, y las contraseñas guardadas siguen cifradas con `ENCRYPTION_KEY`.
- La bitácora solo guarda etiquetas y nombres de campos, nunca valores ni secretos.
- Las notas se muestran con un Markdown propio que escapa todo primero y solo emite etiquetas fijas (sin HTML, imágenes ni enlaces que no sean http, https o mailto).
- Sin `ENCRYPTION_KEY` no se pueden recuperar las contraseñas guardadas: respáldala fuera del repositorio.

## 7. Despliegue

![Flujo de despliegue](img/despliegue.png)

- Rama única: `main`. Un push despliega a producción si el CI pasa.
- El deploy excluye `.env`, `data/**`, `docs/**`, `.claude/**` y `node_modules/**`.
- No se sube `node_modules`: si cambia `package.json`, hay que pulsar «Run NPM Install» en Setup Node.js App de cPanel.
- Hosting compartido: puede haber varios procesos, así que no se depende de estado compartido en memoria. El rate limit de login es por proceso.
- Las variables de entorno viven en el `.env` del servidor o en Setup Node.js App; nunca en el repositorio.

## 8. Variables de entorno

| Variable | Uso |
|---|---|
| `PORT`, `BASE_PATH` | Puerto y ruta de publicación (`/proyectos`) |
| `STORAGE` | `json` (por defecto) o `mysql` |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Solo con `STORAGE=mysql` |
| `SESSION_SECRET`, `ENCRYPTION_KEY` | Firma de sesión y cifrado de contraseñas guardadas |
| `COOKIE_SECURE` | `false` solo en local sin HTTPS |
| `DATA_DIR`, `UPLOAD_DIR` | Carpeta de datos y de adjuntos (opcionales) |
| `GITHUB_TOKEN` | Opcional, para repositorios privados y para subir el límite de 60 consultas por hora |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Crean el primer usuario si no hay ninguno; bórralas después |

## 9. Pruebas

`npm test` ejecuta `tests/store-json.js`, `tests/ui-static.js`, `tests/smoke.js` (JSON y, con `TEST_DB_*`, MySQL), `tests/migrate.js`, `tests/clean-uploads.js`, `tests/backup.js`, `tests/markdown.js`, `tests/github.js`, `tests/netcheck.js`, `tests/totp.js` y `tests/csv.js`. Las pruebas usan directorios temporales y secretos generados; nunca tocan `data/` ni el `.env` reales.
