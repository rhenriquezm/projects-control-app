---
name: deploy
description: "Pasos para desplegar este proyecto a producción (CI en GitHub Actions, subida por FTP y puesta en marcha en cPanel/Passenger). Úsalo cuando el usuario pida desplegar, subir a producción, preparar el servidor o diagnosticar un despliegue."
---

# Despliegue a producción

Detalles de configuración (secrets, rutas, variables): `deploy-config.md` en esta misma carpeta. Reglas de git: `.claude/rules/git-deploy.md`.

## Flujo normal (cambios de código)
1. Antes de subir: `/deploy-check`.
2. Con un **sí explícito del usuario**, commit (archivos por nombre, mensaje en español `feat:`/`fix:`/`add:`) y push a `main`.
3. Se dispara `ci.yml` (`npm ci`, `npm audit`, `npm test` con `mysql:8`). Si falla, no hay deploy: corregir y repetir.
4. Con el CI en verde, `deploy.yml` sube por FTP/FTPS solo lo que cambió y actualiza `tmp/restart.txt` para que Passenger reinicie la app.
5. Verificar en producción (login y una pantalla clave). Revisar la ejecución con `gh run list` / `gh run view`.

## Pasos manuales según el cambio
- `package.json` cambió: pulsar **"Run NPM Install"** en cPanel, Setup Node.js App (el deploy no sube `node_modules`).
- Migraciones nuevas en `migrations/`: se aplican solas al arrancar; conviene respaldar la base antes.
- Variables de entorno nuevas: definirlas en el servidor (`.env` del servidor o Setup Node.js App) antes de desplegar.

## Primer despliegue / servidor nuevo
Ver `deploy-config.md` (sección «Primer despliegue»).

## Reglas
- Nunca subir ni borrar `.env` ni `data/` del servidor (el `exclude` del deploy los protege). No editar `deploy.yml` sin que se pida.
- Nunca hacer push a `main` sin confirmación explícita.
- Respaldar `.env` y datos: sin `ENCRYPTION_KEY` no se recuperan las claves guardadas.
