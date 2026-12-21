# Configuración de despliegue de este proyecto

Fuente: `README.md` y `.github/workflows/`. Si cambian, actualiza este archivo.

## Destino
- Producción: `saldev.cl/proyectos`, cPanel + Passenger, Node 24.
- Application root: `~/projects-control-app`; startup file: `app.js`; URL de la app: `saldev.cl/proyectos`.

## Secrets del entorno `production` (GitHub, Settings, Environments)
| Secret | Uso |
|---|---|
| `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD` | Acceso FTP (conviene una cuenta limitada a la carpeta de la app) |
| `FTP_PORT` | Opcional (21 por defecto) |
| `FTP_PROTOCOL` | `ftps` por defecto; `ftp` solo si el hosting no soporta FTPS |
| `FTP_DIR` | Carpeta de la app relativa al home de la cuenta FTP, con barra final (ej. `projects-control-app/`) |

## Variables de entorno en el servidor (`.env` o Setup Node.js App; nunca en el repo)
`BASE_PATH=/proyectos`, `COOKIE_SECURE=true`, `SESSION_SECRET` y `ENCRYPTION_KEY` (secretos nuevos), `STORAGE=mysql` y credenciales `DB_*` (ver `.env.example`).

## Primer despliegue
1. Subir/clonar el repo en `~/projects-control-app` y configurar la app en Setup Node.js App.
2. Crear el `.env` / variables de entorno del servidor.
3. Ejecutar el workflow manualmente (Actions, Deploy, Run workflow).
4. Crear el usuario: `npm run create-user` (terminal) o, sin terminal, definir `ADMIN_USER` y `ADMIN_PASSWORD` (mín. 10 caracteres) y reiniciar; la app crea el usuario si no existe ninguno. Después **borrar esas dos variables**.
5. "Run NPM Install" y Restart.
6. Respaldar `.env` y datos.

## Qué hace `deploy.yml`
- Dispara tras `CI` exitoso en `main`, o a mano (`workflow_dispatch`); entorno `production`; `concurrency: deploy-production`.
- Escribe `tmp/restart.txt` (Passenger reinicia al cambiar) y sube por FTP con `SamKirkland/FTP-Deploy-Action`.
- `exclude`: `.git*`, `.github/**`, `.claude/**`, `docs/**`, `tests/**`, `.env`, `data/**`, `node_modules/**`.
