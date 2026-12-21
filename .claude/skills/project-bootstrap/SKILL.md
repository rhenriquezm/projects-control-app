---
name: project-bootstrap
description: "Adopta esta estructura de configuración de Claude Code (CLAUDE.md, .claude/ con agentes, reglas, comandos, skills y hook) en OTRO proyecto. Úsalo cuando el usuario quiera reutilizar, copiar o inicializar esta configuración en un proyecto nuevo o existente."
---

# Adoptar esta estructura en otro proyecto

Pregunta primero la ruta del proyecto destino y su stack. Luego:

1. **Copiar** al destino: `.claude/` (sin `settings.local.json`), `CLAUDE.md`, `CLAUDE.local.md.example`, `.mcp.json`. No sobrescribas archivos existentes sin avisar.
2. **Rellenar `CLAUDE.md`** con los datos reales del destino: visión, stack, arquitectura, comandos (instalar, ejecutar, probar), convenciones, producción y reglas de git/despliegue. Borra lo específico de projects-control-app. Es el único archivo que debe quedar totalmente personalizado.
3. **Ajustar `.claude/rules/`:**
   - `code-style.md`, `testing.md`, `api-conventions.md`: reescribir según el stack (cambia los `paths:` del frontmatter a las rutas del destino); borrar las reglas que no apliquen.
   - `security.md`: ¿repo público o privado? controles propios del proyecto.
   - `git-deploy.md`: ramas, quién hace commit/push, cómo se despliega y mensajes de commit.
4. **Ajustar permisos y hook:** en `.claude/settings.json` cambia los comandos de `allow` (por ejemplo `npm test` por `pytest` o `go test`) y los `deny` a las rutas sensibles del destino (`.env`, datos, llaves); en `.claude/hooks/validate-bash.sh` revisa las rutas protegidas (`data`, `node_modules`) y mantenlo ejecutable (`chmod +x`).
5. **Renombrar/adaptar agentes y comandos:** los agentes son genéricos y leen `CLAUDE.md`; quita los que no necesites (por ejemplo `ux-ui` sin frontend) y actualiza la lista en `CLAUDE.md`. Ajusta `commands/deploy-check.md` y la skill `deploy` (`deploy-config.md`) al despliegue del destino, o bórralos.
6. **Ignorar archivos personales:** agrega al `.gitignore` del destino `CLAUDE.local.md` y `.claude/settings.local.json`. Si el despliegue sube archivos, excluye `.claude/**`, `CLAUDE*.md` y `.mcp.json`.
7. **Validar:** `node -e` para parsear `settings.json` y `.mcp.json`; probar el hook con un comando bloqueado y uno permitido; comprobar que el frontmatter YAML (descripciones entre comillas dobles) es válido; abrir Claude Code y ejecutar `/agents` para ver los agentes.

Referencia completa: `.claude/README.md`. No hagas commit ni push en el destino sin confirmación del usuario.
