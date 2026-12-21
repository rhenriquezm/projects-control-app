---
description: "Corre node --check en todos los .js y npm test, y resume el resultado"
---

Verifica que nada esté roto:

1. Sintaxis: ejecuta `node --check` sobre todos los `.js` versionados, por ejemplo:
   `for f in $(git ls-files '*.js'); do node --check "$f" || echo "FALLO: $f"; done`
2. Pruebas: ejecuta `npm test`.
3. Resume en español: qué pasó y qué falló (con la salida relevante de lo que falló), y qué no se probó (por ejemplo, MySQL si no hay `TEST_DB_*`; ver `.claude/rules/testing.md`).

No modifiques archivos para "arreglar" tests sin que se pida.
