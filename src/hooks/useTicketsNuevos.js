import { useEffect, useRef, useState } from 'react';

// Devuelve los folios que acaban de aparecer (por tiempo real) para resaltarlos unos segundos.
// La primera carga no resalta nada: solo lo que llega después. Tampoco cuando se trae el historial completo
// (aparecen cientos de folios viejos de golpe).
const MAX_A_LA_VEZ = 10;

export default function useTicketsNuevos(tickets) {
  const vistos = useRef(null);
  const [nuevos, setNuevos] = useState(() => new Set());

  useEffect(() => {
    // Sin tickets (al empezar o al cerrar sesión) se vuelve a esperar la primera carga
    if (tickets.length === 0) { vistos.current = null; return; }
    const folios = new Set(tickets.map(t => String(t.folio)));
    if (vistos.current === null) { vistos.current = folios; return; }
    const aparecidos = [...folios].filter(f => !vistos.current.has(f));
    vistos.current = folios;
    if (aparecidos.length === 0 || aparecidos.length > MAX_A_LA_VEZ) return;

    setNuevos(prev => new Set([...prev, ...aparecidos]));
    const temporizador = setTimeout(() => {
      setNuevos(prev => {
        const siguiente = new Set(prev);
        aparecidos.forEach(f => siguiente.delete(f));
        return siguiente;
      });
    }, 3200);
    return () => clearTimeout(temporizador);
  }, [tickets]);

  return nuevos;
}
