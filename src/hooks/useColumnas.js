import { useMemo, useState } from 'react';
import { columnasDe } from '../utils/columnas';

const leer = (clave) => { try { return JSON.parse(localStorage.getItem(clave) || 'null'); } catch { return null; } };

// Columnas que eligió cada persona para la tabla de solicitudes. Se recuerdan en este navegador, por usuario.
export default function useColumnas(user) {
  const clave = `cti_columnas_${String(user?.username || '').toLowerCase()}`;
  const esCliente = user?.role === 'client';
  const [cambio, setCambio] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `cambio` obliga a leer otra vez después de guardar
  const { visibles, ocultas } = useMemo(() => columnasDe(leer(clave), esCliente), [clave, esCliente, cambio]);
  const guardar = (nuevas) => {
    try { localStorage.setItem(clave, JSON.stringify(nuevas)); } catch { /* sin almacenamiento */ }
    setCambio(n => n + 1);
  };
  return { visibles, ocultas, guardar };
}
