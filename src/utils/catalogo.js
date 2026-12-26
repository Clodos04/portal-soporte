// Datos que lleva todo registro nuevo del catálogo (categoría, subcategoría o elemento).
export const nuevoRegistro = (lista, user, ahora = new Date()) => {
  const fecha = ahora.toLocaleString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return {
    id: Math.max(0, ...(lista || []).map(x => Number(x.id) || 0)) + 1,
    fecAlta: fecha,
    fec_alta: fecha,
    usuario: user?.name || 'ADMINISTRADOR'
  };
};
