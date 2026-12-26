// Columnas de la tabla de solicitudes que cada persona puede elegir. El folio, el estado y el SLA siempre se ven.
export const NOMBRE_COLUMNA = {
  asunto: 'Asunto', tecnico: 'Técnico', creador: 'Creado por', fecha: 'Fecha', grupo: 'Grupo',
  descripcion: 'Descripción', campana: 'Campaña', categoria: 'Categoría', subcategoria: 'Subcategoría'
};

// Un cliente solo ve lo suyo: no necesita la columna «Creado por»
const permitidas = (esCliente) => Object.keys(NOMBRE_COLUMNA).filter(c => !esCliente || c !== 'creador');
const PREDETERMINADAS = { soporte: ['asunto', 'tecnico', 'creador', 'fecha', 'grupo'], cliente: ['asunto', 'tecnico', 'fecha', 'categoria'] };

/** Las columnas guardadas si sirven (se ignoran las que ya no existen o están repetidas); si no, las de siempre. */
export const columnasDe = (guardadas, esCliente) => {
  const validas = permitidas(esCliente);
  const elegidas = Array.isArray(guardadas) ? [...new Set(guardadas)].filter(c => validas.includes(c)) : null;
  const visibles = elegidas || PREDETERMINADAS[esCliente ? 'cliente' : 'soporte'];
  return { visibles, ocultas: validas.filter(c => !visibles.includes(c)) };
};
