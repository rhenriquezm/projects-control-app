# Plan: migrar de `data/db.json` a MySQL 8 en cPanel

Estado: **solo plan, nada implementado**. Basado en `app.js`, `lib/store.js`, `lib/crypto.js` y `scripts/create-user.js`.

## 1. Qué hay que migrar

| Hoy | En MySQL |
|---|---|
| `users` con `id`, `username` y `hash` bcrypt | tabla `users` |
| `projects` con campos planos | tabla `projects` |
| `projects[].tasks`, `branches` y `credentials` embebidos | 3 tablas hijas con clave foránea y `ON DELETE CASCADE` |
| Contraseñas guardadas (texto `v1:iv:tag:data`) | columna `TEXT`, sin tocar |
| Sesión en cookie firmada, sin estado | no necesita tabla |
| Intentos de login en memoria | se puede dejar así al inicio |

Decisiones que simplifican la migración:

- **Los ids se conservan.** Son 16 caracteres hexadecimales (`CHAR(16)`), así que las referencias siguen funcionando.
- **Los secretos no se re-cifran.** Se copia el texto cifrado tal cual y se mantiene el mismo `ENCRYPTION_KEY`.

## 2. Esquema

Todas las tablas con `ENGINE=InnoDB` y `utf8mb4`.

- `users(id, username UNIQUE, password_hash, created_at)`
- `projects(id, name VARCHAR(120), description TEXT, status ENUM, progress TINYINT, repo_url / prod_url / staging_url VARCHAR(500), notes MEDIUMTEXT, created_at, updated_at)`
- `tasks(id, project_id FK, text VARCHAR(300), status ENUM('todo','doing','done'), position INT)`
- `branches(id, project_id FK, name VARCHAR(200), status VARCHAR(30), note VARCHAR(500), UNIQUE(project_id, name))`
- `credentials(id, project_id FK, type, label, host, port, username, secret TEXT, notes, position)`
- `schema_migrations(version, applied_at)`

Detalles que importan:

- **Collation:** `utf8mb4_unicode_ci` en general y `utf8mb4_bin` en `branches.name`. Git distingue mayúsculas (`Main` ≠ `main`) y la collation por defecto no lo haría. `utf8mb4_unicode_ci` también existe en MariaDB, por si el servidor resulta serlo.
- **Orden:** `position` conserva el orden de tareas y credenciales.
- **`updated_at`:** hoy se actualiza al tocar cualquier hijo. Hay que hacerlo explícito en el código, porque el dashboard ("Sin cambios hace X días") depende de eso.
- **Límite de 200 tareas o ramas por proyecto:** se mantiene en el backend.

## 3. Preparación en cPanel (la hace el usuario)

1. **MySQL® Databases:** crear la base (cPanel la prefija, por ejemplo `cuenta_projectsapp`) y un usuario con contraseña fuerte. Asignarle todos los privilegios sobre esa base.
2. **Verificar la versión real.** En phpMyAdmin ejecutar `SELECT VERSION();`. Muchos cPanel ofrecen MariaDB y no MySQL 8; conviene saberlo antes de escribir el esquema.
3. **Host:** `localhost`, porque la app Node corre en el mismo servidor. No hace falta activar "Remote MySQL".
4. **Variables en el `.env` del servidor:** `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` y `DB_PASSWORD`. Se agregan como placeholders a `.env.example`. El `.env` nunca se versiona ni se sube.
5. **Setup Node.js App:** tras el deploy con la dependencia nueva, pulsar "Run NPM Install". Se usa `mysql2`, que es JS puro y no compila nada nativo.
6. **Límite de conexiones del hosting:** en hosting compartido suele ser bajo. El pool debe ser chico (`connectionLimit: 5`), porque Passenger puede levantar varios procesos.

## 4. Cambios de código

1. **Nueva capa `lib/db.js`:** pool de `mysql2/promise`, con charset `utf8mb4` y zona horaria UTC.
2. **Migraciones automáticas al arrancar:** archivos `migrations/001_init.sql` y siguientes, aplicados y registrados en `schema_migrations`. No hace falta terminal ni importar SQL a mano, y los cambios de esquema futuros siguen el mismo camino.
3. **Reescribir `lib/store.js` y las rutas de `app.js` a `async/await`.** Es el trabajo grande: hoy todo es síncrono sobre un objeto en memoria (`store.db.projects.find(...)`, 21 usos).
   - Consultas con parámetros (`?`), nunca con texto concatenado.
   - `GET /api/projects` arma el mismo JSON de hoy (tareas, ramas y credenciales anidadas) para no tocar `public/app.js`.
   - `sync-branches` va en transacción y usa `INSERT ... ON DUPLICATE KEY`.
   - Desaparece el parche de "releer el archivo si cambió": MySQL resuelve la concurrencia entre procesos.
4. **`scripts/create-user.js` y el alta por `ADMIN_USER` / `ADMIN_PASSWORD`:** pasan a escribir en la tabla `users`.
5. **Errores:** no filtrar mensajes de MySQL al cliente (se mantiene `Error interno`). Fallar al arrancar con un mensaje claro si no hay conexión.
6. **`data/`:** sigue en `.gitignore` y en el `exclude` del deploy mientras exista el archivo de respaldo.
7. **Convivencia (opcional):** una variable `STORAGE=mysql|json` permite subir el código nuevo sin activarlo, y activarlo recién en la puesta en producción.

## 5. Migración de los datos

`scripts/migrate-json-to-mysql.js`, con dos modos:

- **Modo A (con terminal o SSH):** lee `data/db.json` e inserta todo en una transacción. Es idempotente y valida los conteos al final.
- **Modo B (sin terminal):** se corre localmente sobre una copia de `db.json` y genera un `.sql` con los `INSERT`. Se importa por phpMyAdmin y luego se borra. El archivo contiene hashes bcrypt y secretos cifrados (no texto plano), pero no debe quedar en el servidor ni en el repositorio.

Verificación posterior:

- Comparar conteos de usuarios, proyectos, tareas, ramas y credenciales.
- Descifrar una credencial de prueba desde la app para confirmar que `ENCRYPTION_KEY` es compatible.

## 6. Pruebas y CI

- **`tests/smoke.js`:** hoy usa un directorio temporal; pasará a usar una base de pruebas. Se conservan los casos de tareas, estados y el de varios procesos compartiendo datos.
- **`ci.yml`:** agregar un servicio `mysql:8` con healthcheck y variables `DB_*` de prueba. `npm audit` se mantiene.
- **Prueba de migración:** un `db.json` de ejemplo con tareas antiguas (`done`) y nuevas (`status`).

## 7. Puesta en producción (con una breve parada)

Es un solo usuario, así que basta con unos minutos:

1. Descargar un respaldo de `.env` y `data/db.json` del servidor.
2. Respaldo de la cuenta desde cPanel (o al menos de los archivos de la app).
3. Crear la base y el usuario; completar los `DB_*` en el `.env` del servidor.
4. Deploy (push a `main`) y "Run NPM Install".
5. Ejecutar la migración (modo A o B) y verificar los conteos.
6. Reiniciar la app, iniciar sesión y revisar proyectos, tareas y una credencial.
7. Dejar `data/db.json` intacto como respaldo durante unas semanas, sin usarlo.

**Importante:** no usar la app entre el paso 4 y el 5, o esos cambios se perderían al migrar.

## 8. Respaldos y operación

- **Cron job en cPanel** con `mysqldump` diario, guardando en una carpeta fuera de `public_html`, con rotación de unos 14 días.
- **Backup Wizard de cPanel** como segunda copia (respaldo parcial de MySQL).
- Guardar una copia de `ENCRYPTION_KEY` aparte: sin ella los secretos de la base no se pueden descifrar.

## 9. Rollback

Como `db.json` queda intacto, volver atrás es redesplegar el commit anterior (revert), que sigue leyendo el archivo. Se perderían los cambios hechos después de la migración; por eso, los primeros días conviene hacer un `mysqldump` antes de cualquier cambio grande.

## 10. Riesgos

| Riesgo | Mitigación |
|---|---|
| El servidor es MariaDB y no MySQL 8 | Verificar con `SELECT VERSION();`; el esquema propuesto funciona en ambos |
| Regresiones en la reescritura a async | Smoke test ampliado contra MySQL |
| Límite de conexiones del hosting compartido | Pool pequeño (5) |
| Contraseña de la base mal copiada en el `.env` | Fallar al arrancar con mensaje claro |
| Cambios hechos durante la ventana de migración | No usar la app entre el deploy y la migración |

## 11. Orden sugerido de trabajo

1. Esquema, migraciones y `lib/db.js`.
2. Reescritura de `store` y rutas, con tests contra MySQL.
3. Actualizar CI y `.env.example`.
4. Script de migración (modos A y B).
5. Preparación en cPanel y migración real.
6. Cron de respaldos.

Los pasos 1 a 4 se pueden subir por separado a `main` si el código nuevo queda detrás de `STORAGE=mysql`; la producción sigue usando `db.json` hasta el paso 5.

## Antes de empezar

Ejecutar `SELECT VERSION();` en phpMyAdmin y confirmar si el servidor es MySQL 8 o MariaDB.
