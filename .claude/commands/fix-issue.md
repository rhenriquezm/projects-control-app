---
description: "Resuelve un issue de GitHub: lo lee, propone un plan, implementa y prueba"
argument-hint: "<número de issue>"
---

Resuelve el issue de GitHub **#$ARGUMENTS**.

1. Lee el issue con `gh issue view $ARGUMENTS --comments`. Si no hay número válido, pídelo y detente.
2. Lee `CLAUDE.md` y `.claude/rules/`, y el código relacionado. Si el cambio es grande (esquema, capa de datos, sesión), recomienda pasar primero por el agente `arquitecto`.
3. **Plan:** presenta un plan breve (archivos a tocar, enfoque, pruebas) y espera confirmación si hay ambigüedad.
4. **Implementa** con el agente `ingeniero` (o `ux-ui` si es solo interfaz): cambios mínimos, siguiendo el estilo existente.
5. **Pruebas:** agrega casos si hay lógica nueva y corre `/test`.
6. Reporta qué cambió, resultados de pruebas y lo no probado. No hagas commit ni push; termina con: «¿Subo este cambio a `main`? (dispara CI y, si pasa, despliega a producción)».
