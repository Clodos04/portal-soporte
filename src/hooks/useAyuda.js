import { useCallback, useEffect, useState } from 'react';

// Artículos del centro de ayuda. Se piden una vez al entrar: los usan la pantalla de ayuda, el buscador y el alta de solicitudes.
export default function useAyuda(isLoggedIn) {
  const [articulos, setArticulos] = useState([]);
  const [estado, setEstado] = useState('cargando'); // 'cargando' | 'listo' | 'error'

  const recargar = useCallback(async () => {
    try {
      const res = await fetch('/api/ayuda');
      const datos = await res.json();
      if (!res.ok || !Array.isArray(datos)) throw new Error('Respuesta inesperada del servidor');
      setArticulos(datos);
      setEstado('listo');
    } catch (error) {
      console.error('Error al cargar la ayuda:', error);
      setEstado(previo => (previo === 'listo' ? previo : 'error'));
    }
  }, []);

  useEffect(() => {
    if (!isLoggedIn) { setArticulos([]); setEstado('cargando'); return; }
    recargar();
  }, [isLoggedIn, recargar]);

  // «¿Te sirvió?»: se muestra al momento; si no se pudo guardar, regresa como estaba
  const votar = useCallback(async (id, util) => {
    const poner = (valor) => setArticulos(prev => prev.map(a => (a.id === id ? { ...a, miVoto: valor(a) } : a)));
    let previo = null;
    poner(a => { previo = a.miVoto; return util; });
    const res = await fetch(`/api/ayuda/${id}/voto`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ util }) }).catch(() => null);
    if (res?.ok) { recargar(); return true; }
    poner(() => previo);
    return false;
  }, [recargar]);

  return { articulos, estado, recargar, votar };
}
