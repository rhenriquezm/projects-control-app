---
description: "Checklist previo a subir a main (tests, audit, migraciones, dependencias, variables de entorno)"
---

Prepara el checklist antes de subir a `main` (un push a `main` despliega a producción). Revisa el diff con `git status` y `git diff` y responde cada punto con OK / PENDIENTE / N/A:

1. `/test`: `node --check` y `npm test` en verde.
2. `npm audit --omit=dev --audit-level=high` sin hallazgos altos.
3. ¿Cambió `package.json` o `package-lock.json`? Si sí: recordar **"Run NPM Install"** en cPanel (Setup Node.js App).
4. ¿Hay archivos nuevos en `migrations/`? Si sí: confirmar que son nuevos y numerados (ninguna migración aplicada editada), avisar que se aplican solas al arrancar y sugerir respaldo de la base antes.
5. ¿Variables de entorno nuevas? Listarlas para que el usuario las defina en el servidor.
6. Secretos: ningún `.env`, `data/`, `node_modules/` ni `.sql` generado en el cambio (`git status`); sin credenciales en el diff.
7. Seguridad: si toca autenticación, cifrado, CSP o workflows, pasada con el agente `seguridad`.
8. Workflows: ¿se tocó `.github/workflows/`? No debe, salvo petición explícita.
9. Mensaje de commit propuesto en español (`feat:`, `fix:`, `add:`) y lista de archivos **por nombre** a agregar.

Cierra con: «¿Subo este cambio a `main`? (dispara CI y, si pasa, despliega a producción)». No hagas commit ni push sin un sí explícito.
