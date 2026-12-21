---
paths:
  - "**/*.js"
  - "public/**"
---

# Estilo de código

- JS plano (sin TypeScript, sin transpilar). Sin bundler ni dependencias de frontend.
- **Sin dependencias nuevas** salvo que sean imprescindibles: justifícalas y corre `npm audit --omit=dev --audit-level=high`. Si cambia `package.json`, recordar "Run NPM Install" en cPanel.
- Respeta el estilo existente (indentación, nombres, estructura de rutas); haz solo lo pedido, sin refactors ni extras.
- Rutas Express async siempre envueltas con el wrapper `ah` para que los errores lleguen al manejador común.
- Toda lógica de datos pasa por `lib/store.js` (misma interfaz async en `store-json.js` y `store-mysql.js`); no accedas a `db.json` ni al pool desde las rutas.
- Frontend (`public/`):
  - Todo dato dinámico se inserta con `esc()` o `textContent`; nunca `innerHTML` con datos no confiables.
  - Enlaces `target="_blank"` con `rel="noopener noreferrer"`; botones con `type`.
  - Reutiliza componentes, variables CSS, íconos (`IC`, `ico()`), toasts, modal y `confirmDialog`; no crees estilos paralelos; respeta tema claro y oscuro.
  - Sin imágenes `data:`, scripts ni fuentes externos (lo impide la CSP).
- Comentarios y mensajes de usuario en español.
