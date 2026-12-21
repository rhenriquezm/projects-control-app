---
description: "Revisa el diff actual (correctitud, seguridad y pruebas) y delega a seguridad si toca autenticación o cifrado"
argument-hint: "[alcance opcional: archivo, commit o tema]"
---

Revisa los cambios actuales del repositorio. Alcance adicional: $ARGUMENTS

1. Obtén el cambio con `git status`, `git diff` y `git diff --staged`.
2. Delega la revisión al agente `code-reviewer` (correctitud, casos borde, convenciones de `.claude/rules/`, pruebas faltantes).
3. Si el diff toca autenticación, sesión, cifrado, CSP, cabeceras, SQL, workflows o dependencias, delega además una pasada al agente `seguridad`.
4. Resume en español: hallazgos por prioridad (bloqueante / importante / menor), qué está bien y qué no se pudo verificar.

No modifiques archivos, no hagas commit ni push. Los detalles de vulnerabilidades sin corregir se reportan solo aquí, nunca en archivos versionados (repo público).
