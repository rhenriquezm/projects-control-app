# Control de proyectos

Panel privado (Node + Express) para llevar proyectos: URLs, accesos (SSH, FTP, servidores, BD), ramas de GitHub y avance.

- Login con bcrypt, cookie firmada httpOnly/SameSite=Strict, límite de intentos.
- Contraseñas guardadas **cifradas** (AES-256-GCM) con `ENCRYPTION_KEY`; solo se descifran al pulsar "Ver"/"Copiar".
- Datos en `data/db.json` (sin base de datos externa).

## Local
```
npm install
cp .env.example .env      # completa SESSION_SECRET y ENCRYPTION_KEY; COOKIE_SECURE=false en local
npm run create-user       # crea tu usuario
npm start                 # http://localhost:3000/proyectos/
```

## CI/CD (GitHub Actions)
- `ci.yml`: en cada PR y push a main corre `npm ci`, `npm audit` y `npm test` (Node 24).
- `deploy.yml`: si el CI pasa en main, sube el código por **FTP/FTPS** (solo lo que cambió; **no** sube `node_modules`). Reinicia Passenger actualizando `tmp/restart.txt`. El `.env` y `data/` del servidor nunca se suben ni se borran.
- Secrets del entorno `production` (Settings → Environments): `FTP_HOST`, `FTP_USER`, `FTP_PASSWORD`, `FTP_PORT` (opcional), `FTP_PROTOCOL` (`ftps` por defecto; usa `ftp` solo si tu hosting no soporta FTPS), `FTP_DIR` (carpeta de la app relativa al home de la cuenta FTP, con barra final, ej. `projects-control-app/`). Conviene una cuenta FTP limitada a esa carpeta.

## Deploy en cPanel (saldev.cl/proyectos)
1. Sube/clona el repo en `~/projects-control-app` (Application root), startup file `app.js`, URL `saldev.cl/proyectos`.
2. Crea `.env` en el servidor (BASE_PATH=/proyectos, COOKIE_SECURE=true, secretos nuevos).
3. Primer deploy: ejecuta el workflow (Actions → Deploy → Run workflow). Luego crea tu usuario: con `npm run create-user` (terminal), o sin terminal definiendo `ADMIN_USER` y `ADMIN_PASSWORD` (mín. 10 caracteres) en las variables de entorno y reiniciando; la app crea el usuario si no existe ninguno. Después borra esas dos variables. Cada vez que cambie `package.json`, pulsa "Run NPM Install" en Setup Node.js App; el resto de deploys solo necesitan el reinicio automático.
4. Restart. **Respalda `.env` y `data/db.json`**: sin ENCRYPTION_KEY no se recuperan las claves.
