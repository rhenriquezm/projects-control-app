---
paths:
  - "tests/**"
  - "lib/**"
  - "app.js"
  - "scripts/**"
  - "migrations/**"
---

# Pruebas

## Cómo correrlas
- `npm test` ejecuta, en orden: `tests/store-json.js`, `tests/ui-static.js`, `tests/smoke.js` (json y, si hay `TEST_DB_*`, también mysql) y `tests/migrate.js`.
- `node --check` sobre cada `.js` modificado (`app.js`, `lib/*.js`, `public/js/*.js`, `scripts/*.js`, `tests/*.js`).
- `tests/ui-static.js` detecta literales con `${` sin interpolar y botones sin `type` en `public/`.

## Qué agregar
- Lógica nueva en `lib/` o rutas nuevas: casos en `tests/` (store en `store-json.js`, rutas en `smoke.js`).
- Todo cambio de datos debe funcionar y probarse en **ambos** almacenamientos (json y mysql) con la misma interfaz.

## Contra MySQL
Si puedes, prueba también con una instancia desechable (docker o `mysqld` con datadir temporal), con credenciales de prueba por variables `TEST_DB_*`. Elimina solo lo que tú creaste. Si no pudiste probar algo, dilo en el reporte.

## Datos reales intocables
- Nunca modifiques `data/db.json` ni el `.env` del usuario.
- Para ejecutar la app en pruebas usa un `DATA_DIR` temporal, secretos de prueba por variables de entorno y un puerto libre.
- Detén solo los procesos que tú iniciaste.
