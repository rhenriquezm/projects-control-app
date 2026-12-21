# Configuración de Claude Code (reutilizable)

Estructura estándar para trabajar con Claude Code en cualquier proyecto. Todo lo específico del proyecto vive en `CLAUDE.md` (raíz); el resto de `.claude/` es genérico y lo lee.

## Mapa

```
CLAUDE.md                 Contexto del proyecto (se carga al inicio): visión, stack, arquitectura, comandos, reglas
CLAUDE.local.md           Preferencias personales (NO versionado; plantilla: CLAUDE.local.md.example)
.mcp.json                 Servidores MCP del proyecto (vacío por defecto; sin tokens)
.claude/
  settings.json           Permisos (allow/ask/deny) y hook PreToolUse (versionado, sin secretos)
  settings.local.json     Ajustes personales (NO versionado)
  rules/                  Reglas modulares por tema (frontmatter `paths:` = solo aplican a esos archivos)
  commands/               Slash commands: /review /fix-issue /test /deploy-check /new-agent
  skills/                 deploy (despliegue del proyecto) y project-bootstrap (adoptar esto en otro proyecto)
  agents/                 arquitecto, ingeniero, seguridad, ux-ui y code-reviewer
  templates/agent.md      Plantilla para crear agentes (fuera de agents/ para que no aparezca como agente)
  hooks/validate-bash.sh  Bloquea comandos Bash peligrosos (ver abajo)
```

## Qué hace cada parte
- **Agentes** (`/agents`): roles con instrucciones propias. `arquitecto`, `seguridad` y `code-reviewer` son de solo lectura; `ingeniero` y `ux-ui` pueden modificar archivos. Todos empiezan leyendo `CLAUDE.md` y `rules/`.
- **Rules:** convenciones cortas por tema. Las que tienen `paths:` solo se cargan al tocar esos archivos.
- **Commands:** atajos escritos como prompts; `$ARGUMENTS` recibe lo que escribas después del comando.
- **Skills:** instrucciones que Claude carga cuando la tarea coincide con su `description`.
- **Hook `validate-bash.sh`:** lee el JSON del evento por stdin (con `node`, sin `jq`) y bloquea con `exit 2`: push con `--force`/`-f`, `git add -A` y `git add .`, `git add` de `.env`/`data`/`node_modules`, `rm -rf` fuera de `/tmp` o scratchpad y lectura de `.env`. Si no puede parsear la entrada, no bloquea (`exit 0`). Limitación: analiza el texto del comando, así que también puede bloquear comandos que solo mencionan esos patrones dentro de un texto (por ejemplo un heredoc que documente esos comandos); en ese caso crea el archivo con la herramienta de escritura.
- **Permisos** (`settings.json`): `allow` sin preguntar (`npm test`, `node --check`, `git status/diff/log`, `ls`), `ask` para `git commit/push`, `deny` para leer `.env`/`data/`, el push forzado y `git add -A/.`. Los permisos personales van en `settings.local.json`.

## Reutilizar en otro proyecto (5 pasos)
1. Copia `.claude/` (sin `settings.local.json`), `CLAUDE.md`, `CLAUDE.local.md.example` y `.mcp.json` al otro proyecto.
2. Reescribe `CLAUDE.md` con la visión, stack, arquitectura, comandos y reglas del nuevo proyecto.
3. Ajusta `rules/` (en especial `paths:`, `testing.md`, `git-deploy.md`) y `settings.json` (comandos permitidos, rutas denegadas) a su stack.
4. Quita agentes, comandos o skills que no apliquen y actualiza la lista de agentes en `CLAUDE.md`; ajusta `deploy-check` y la skill `deploy`.
5. Agrega `CLAUDE.local.md` y `.claude/settings.local.json` al `.gitignore`, y excluye `.claude/**`, `CLAUDE*.md` y `.mcp.json` del despliegue si este sube archivos.

También puedes pedirle a Claude: «usa la skill project-bootstrap en <ruta>».

## Agregar servidores MCP
Edita `.mcp.json` (raíz). **Nunca pongas tokens en él**: si el repo es público o se comparte, se filtrarían. Usa variables de entorno.

```json
{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/",
      "headers": { "Authorization": "Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}" }
    }
  }
}
```
Define la variable en tu shell (no en archivos versionados). Alternativa por CLI: `claude mcp add --scope project ...` (escribe en `.mcp.json`) o `--scope local` para no compartirlo. Comprueba con `/mcp`. Verifica la sintaxis vigente en la documentación de Claude Code.

## Agregar un agente, comando o skill
- Agente: `/new-agent <nombre> <rol>` o copia `templates/agent.md`.
- Comando: archivo `.md` en `commands/` con frontmatter `description:` (entre comillas dobles) y `$ARGUMENTS`.
- Skill: carpeta en `skills/<nombre>/SKILL.md` con frontmatter `name` y `description`.
- Regla: archivo `.md` en `rules/` (opcional `paths:` con globs).
