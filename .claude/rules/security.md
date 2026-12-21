# Seguridad

El **repositorio es PÚBLICO** y la app guarda credenciales cifradas de otros sistemas.

## Reglas
- Sin secretos en el repo, tests, logs ni mensajes de error. `.env`, `data/*`, `node_modules/` y el `.sql` generado por `scripts/migrate-json-to-mysql.js` nunca se versionan ni se suben.
- Ningún detalle de vulnerabilidades sin corregir en commits, PR, issues ni archivos versionados: `docs/revision-seguridad.md` es privado (ignorado por git) y no se copia a archivos versionados. Los hallazgos se reportan solo en la respuesta.
- Si un secreto llegó al historial, indicar rotarlo de inmediato.
- No relajar CSP, cookies ni cabeceras.
- Nuevas dependencias: justificar y correr `npm audit`. Acciones de GitHub, idealmente fijadas por SHA; `permissions:` mínimos.
- Auditorías a fondo: agente `seguridad`.

## Controles existentes (conservarlos)
- Login con bcrypt (12 rondas, hash falso para igualar tiempos), rate limit por IP en memoria (8 intentos / 15 min).
- Cookie `sid` firmada con HMAC (`SESSION_SECRET`), `httpOnly`, `SameSite=Strict`, `Secure`, 12 h, con huella derivada del hash de contraseña para invalidar sesiones al cambiarla.
- CSRF: las escrituras exigen `X-Requested-With: projects-app`.
- Credenciales con AES-256-GCM (`ENCRYPTION_KEY`, scrypt), descifradas solo bajo demanda.
- CSP `default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'`, más `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control: no-store`. **No se toca la CSP**: sin imágenes `data:`, scripts ni fuentes externos (íconos como trazos SVG o CSS).
- SQL parametrizado en `lib/store-mysql.js`; errores genéricos al cliente.
- CI con `npm audit --omit=dev --audit-level=high`.

## Despliegue
El `exclude` del deploy FTP debe mantener fuera `.env`, `data/**`, `docs/**`, `.claude/**` (y, recomendado, `CLAUDE*.md` y `.mcp.json`). No editar `ci.yml`/`deploy.yml` sin que se pida.
