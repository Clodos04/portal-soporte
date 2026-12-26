// Clasifica el texto de un estatus en: 'abierto' | 'proceso' | 'cerrado' | 'otro'
export const tipoEstatus = (estatus = '') => {
  const e = String(estatus).toLowerCase();
  if (e.includes('cerrado') || e.includes('resuelto')) return 'cerrado';
  if (e.includes('proceso')) return 'proceso';
  if (e.includes('abierto')) return 'abierto';
  return 'otro';
};

// Los filtros de estado de «Solicitudes», con el nombre que lleva cada pestaña
export const NOMBRE_FILTRO = {
  todos: 'Todas', activos: 'Sin cerrar', sin_asignar: 'Sin asignar', mios: 'Mis tickets', mis_grupos: 'Mis grupos',
  vencidos: 'SLA vencido', por_vencer: 'Por vencer', cerrados: 'Cerradas'
};
