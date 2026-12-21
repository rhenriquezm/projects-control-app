# Git y despliegue

- **Rama única: `main`.** Sin ramas nuevas, sin `--force`, sin `git add -A` ni `git add .`: los archivos se agregan **por nombre**. Nunca `.env`, `data/` ni `node_modules/`.
- **Un push a `main` despliega a producción:** corre el CI (`npm ci`, `npm audit`, `npm test` con `mysql:8`) y, si pasa, `deploy.yml` sube por FTP/FTPS a producción (sin `node_modules`; reinicia Passenger con `tmp/restart.txt`).
- **No hagas commit ni push sin un sí explícito del usuario.** Al terminar un cambio pregunta: «¿Subo este cambio a `main`? (dispara CI y, si pasa, despliega a producción)».
- Mensajes de commit en español, estilo del historial: `feat:`, `fix:`, `add:`, **sin atribución a Claude ni a Anthropic** (sin `Co-Authored-By`).
- Antes de subir, corre `/deploy-check`.
- Si cambia `package.json`: recordar "Run NPM Install" en cPanel (Setup Node.js App). Si hay migraciones: se aplican solas al arrancar. Variables de entorno nuevas: avisar al usuario para definirlas en el servidor.
- No alterar `.github/workflows/*` ni sus `exclude` sin que se pida.
