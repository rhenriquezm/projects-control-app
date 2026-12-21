---
description: "Genera un agente nuevo en .claude/agents a partir de la plantilla"
argument-hint: "<nombre> <rol y propósito en una frase>"
---

Crea un agente nuevo. Datos recibidos: $ARGUMENTS

1. Extrae el **nombre** (minúsculas y guiones) y el rol. Si falta alguno, pregúntalo.
2. Lee `.claude/templates/agent.md` y un agente existente similar para mantener el tono.
3. Crea `.claude/agents/<nombre>.md` con frontmatter válido: `name` igual al archivo, `description` **entre comillas dobles** (cuándo usarlo y si solo lee o también modifica), `model: inherit` y `tools:` solo si debe ser de solo lectura (`Read, Grep, Glob, Bash`).
4. El cuerpo debe incluir: rol, la línea «Lee `CLAUDE.md` y `.claude/rules/` al empezar», cómo trabaja, formato de reporte y reglas de git («No hagas commit ni push salvo que `CLAUDE.md` lo permita; sigue las reglas de `.claude/rules/git-deploy.md`»). Nada específico del proyecto: eso va en `CLAUDE.md`.
5. Valida el frontmatter (YAML) y agrega el agente a la lista de `CLAUDE.md` (sección «Equipo de agentes»).
6. Reporta el archivo creado. No hagas commit ni push.
