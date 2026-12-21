# CLAUDE.md — projects-control-app

> Este archivo se carga al inicio de cada sesión. Aquí vive TODO lo específico del proyecto; los agentes, comandos y skills de `.claude/` son genéricos y leen este archivo. Para reutilizar la estructura en otro proyecto, ver `.claude/README.md`.
> Responde siempre en español.

## Visión
Panel privado (Node + Express, una sola persona usuaria) para llevar proyectos: URLs, accesos cifrados (SSH, FTP, servidores, BD), ramas de GitHub y avance. Guarda **credenciales cifradas de otros sistemas**: un fallo aquí es sensible. El repositorio de GitHub es **PÚBLICO**.

## Stack
- Backend: Node 24 (producción) + Express 4, `mysql2`, `bcryptjs`, `dotenv`.
- Frontend: SPA sin build en `public/` (`index.html`, módulos ES en `js/*.js` cargados con `<script type="module">`, `style.css`). Sin bundler ni dependencias de frontend.
- Datos: MySQL 8 (`STORAGE=mysql`, producción) o `data/db.json` (`STORAGE=json`, por defecto/local).
- Producción: `saldev.cl/proyectos` en cPanel + Passenger (hosting compartido, sin Docker ni procesos propios, límite de conexiones MySQL, posible multiproceso).

## Arquitectura
- `app.js`: servidor Express. Rutas async con el wrapper `ah`, sesión por cookie firmada **sin estado**, CSRF por cabecera, rate limit de login **en memoria**, CSP.
- Persistencia detrás de `lib/store.js` (elige por `STORAGE`):
  - `lib/store-json.js`: archivo `data/db.json`, escritura atómica, detección de cambios entre procesos por firma de archivo.
  - `lib/store-mysql.js`: MySQL 8 con `mysql2`, pool de 5, transacciones con `SELECT … FOR UPDATE`.
  - `lib/db.js`: pool y migraciones automáticas protegidas por `GET_LOCK`; `migrations/*.sql` numeradas.
  - Ambos stores exponen la **misma interfaz async**.
- `lib/crypto.js` (AES-256-GCM con `ENCRYPTION_KEY`, scrypt), `lib/github.js` (ramas de GitHub).
- API: devuelve proyectos con tareas, ramas y credenciales anidadas.
- `public/`: SPA con plantillas de texto y funciones `render/detail/dashboard/modal`; `style.css` con variables CSS y tema claro/oscuro automático.
- `scripts/create-user.js`, `scripts/migrate-json-to-mysql.js` (el `.sql` generado contiene hashes y secretos cifrados: nunca se versiona).
- Documentos: `docs/plan-migracion-mysql.md`; `docs/revision-seguridad.md` es privado e ignorado por git.

## Sistema visual (UX/UI)
Estilo saldev.cl: Inter + JetBrains Mono, acento violeta → cian, tarjetas, badges, botones `.sm`/`.primary`/`.danger`, íconos SVG propios (objeto `IC`, helper `ico()`), toasts, modal y `confirmDialog` propios. Tema claro y oscuro. Detalle de restricciones en `.claude/rules/security.md` (CSP) y `.claude/rules/code-style.md`.

## Comandos
```
npm install
cp .env.example .env          # completa SESSION_SECRET y ENCRYPTION_KEY; COOKIE_SECURE=false en local
npm run create-user           # crea tu usuario
npm start                     # http://localhost:3000/proyectos/
npm test                      # store-json, ui-static, smoke (json y, con TEST_DB_*, mysql), migrate
node --check <archivo.js>     # sintaxis de cada .js
npm audit --omit=dev --audit-level=high
```
CI (`.github/workflows/ci.yml`): `npm ci`, `npm audit --omit=dev --audit-level=high`, `npm test` con un servicio `mysql:8`. Deploy (`deploy.yml`): FTP a producción tras CI verde en `main`.

## Convenciones
Detalladas en `.claude/rules/` (se cargan según los archivos tocados):
- `code-style.md`: JS plano, sin dependencias nuevas, estilo existente.
- `testing.md`: cómo probar, ambos storages, datos reales intocables.
- `api-conventions.md`: rutas con `auth`, validación, SQL parametrizado, CSRF, migraciones.
- `security.md`: repo público, secretos, CSP, cifrado, controles existentes.
- `git-deploy.md`: solo `main`, push = despliegue a producción, commits.

## Equipo de agentes (`.claude/agents/`)
- `arquitecto`: decisiones y planes por fases (solo lectura). Úsalo antes de cambios grandes (esquema, capa de datos, sesión, despliegue).
- `ingeniero`: implementa cambios de código, tests y migraciones.
- `seguridad`: auditoría de seguridad (solo lectura).
- `ux-ui`: interfaz, accesibilidad, responsive (verifica con capturas reales).
- `code-reviewer`: revisión de diffs (solo lectura).

## Reglas de git y despliegue (resumen)
- Rama única: `main`. Un push a `main` corre el CI y, si pasa, **despliega a producción por FTP**.
- **Nunca hacer commit ni push sin un sí explícito del usuario.** Al terminar un cambio, preguntar: «¿Subo este cambio a `main`? (dispara CI y, si pasa, despliega a producción)».
- Detalle y checklist: `.claude/rules/git-deploy.md`, `/deploy-check` y la skill `deploy`.

## Restricciones de producción (cPanel)
- Multiproceso posible (Passenger): no depender de estado en memoria compartido entre procesos; sin tareas en segundo plano garantizadas.
- FTP es el único canal de deploy; no se sube `node_modules`: si cambia `package.json`, pulsar "Run NPM Install" en Setup Node.js App.
- Variables de entorno: `.env` del servidor o Setup Node.js App; nunca en el repo. Las migraciones se aplican solas al arrancar.
- Respaldar `.env` y datos: sin `ENCRYPTION_KEY` no se recuperan las claves guardadas.

## Preferencias personales
Ver `CLAUDE.local.md` (no versionado; plantilla en `CLAUDE.local.md.example`).
