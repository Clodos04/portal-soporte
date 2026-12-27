// Prioridad de una solicitud. La pone el servidor según la falla elegida en el catálogo; soporte la puede cambiar.
export const PRIORIDADES = [
  { clave: 'BAJA', texto: 'Baja', peso: 1 },
  { clave: 'MEDIA', texto: 'Media', peso: 2 },
  { clave: 'ALTA', texto: 'Alta', peso: 3 },
  { clave: 'URGENTE', texto: 'Urgente', peso: 4 }
];

/** La prioridad de un ticket, o null si se creó antes de que existiera el dato. */
export const prioridadDe = (ticket) => PRIORIDADES.find(p => p.clave === String(ticket?.prioridad || '').trim().toUpperCase()) || null;
export const textoPrioridad = (ticket) => prioridadDe(ticket)?.texto || '—';
/** Para ordenar: sin dato cuenta como media. */
export const pesoPrioridad = (ticket) => prioridadDe(ticket)?.peso || 2;
/** Alta o urgente: las que conviene señalar aunque no se vea la columna. */
export const esPrioritaria = (ticket) => pesoPrioridad(ticket) >= 3;
