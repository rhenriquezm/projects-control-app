// Plantillas de proyecto: tareas, ramas y vencimientos típicos. Se aplican al crear el proyecto.
// offsetDays: los vencimientos de plantilla quedan a esa distancia de hoy (ajústalos después).
const TEMPLATES = {
  'sitio-web': {
    label: 'Sitio web', description: 'Diseño, desarrollo, contenido y puesta en línea',
    tasks: ['Definir alcance y contenido', 'Diseñar maqueta', 'Desarrollar el sitio', 'Cargar contenido', 'Pruebas en móvil y navegadores', 'Publicar en producción'],
    branches: ['main', 'desarrollo'],
    reminders: [{ kind: 'dominio', label: 'Dominio', offsetDays: 365 }, { kind: 'ssl', label: 'Certificado SSL', offsetDays: 90 }, { kind: 'hosting', label: 'Hosting', offsetDays: 365 }],
  },
  'api-backend': {
    label: 'API / backend', description: 'Servicio con base de datos, pruebas y despliegue',
    tasks: ['Definir endpoints y modelo de datos', 'Implementar autenticación', 'Implementar endpoints', 'Escribir pruebas', 'Documentar la API', 'Desplegar y monitorear'],
    branches: ['main', 'desarrollo'],
    reminders: [{ kind: 'hosting', label: 'Servidor', offsetDays: 365 }, { kind: 'ssl', label: 'Certificado SSL', offsetDays: 90 }],
  },
  mantenimiento: {
    label: 'Mantenimiento', description: 'Cliente con soporte y actualizaciones periódicas',
    tasks: ['Revisar respaldos', 'Actualizar dependencias y plugins', 'Revisar seguridad y accesos', 'Informar al cliente'],
    branches: ['main'],
    reminders: [{ kind: 'otro', label: 'Renovación del contrato de soporte', offsetDays: 365 }],
  },
};
const list = () => Object.entries(TEMPLATES).map(([id, t]) => ({ id, label: t.label, description: t.description }));
module.exports = { TEMPLATES, list };
