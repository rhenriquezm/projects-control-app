---
paths:
  - "app.js"
  - "lib/**"
  - "migrations/**"
---

# Convenciones de API y datos

- Toda ruta nueva lleva `auth` (las escrituras, además, exigen la cabecera CSRF `X-Requested-With: projects-app`).
- Validación de entrada en el backend: tipos, longitudes máximas, listas cerradas, URLs válidas; verifica que los ids pertenezcan al proyecto indicado.
- SQL **siempre parametrizado**; nombres de tabla/columna solo de listas fijas.
- Errores genéricos hacia el cliente (sin stack, sin mensajes de la base de datos ni secretos); el detalle va al log del servidor sin secretos.
- Rutas async con el wrapper `ah`.
- Contraseñas y secretos solo bajo acción explícita (p. ej. "Ver"/"Copiar"); nunca en listados.
- **Migraciones de esquema:** solo archivos nuevos y numerados en `migrations/` (nunca editar los ya aplicados), compatibles con MySQL 8; se aplican solas al arrancar (protegidas por `GET_LOCK`).
- Cambios de esquema, capa de datos o sesión son grandes: pasar primero por el agente `arquitecto`.
