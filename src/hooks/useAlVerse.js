import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

// Avisa cuando un elemento aparece en pantalla (una sola vez), para que su animación empiece cuando se ve y no al
// cargar la página. Uso: const [ref, visto] = useAlVerse();
export default function useAlVerse(proporcion = 0.2) {
  const ref = useRef(null);
  const [visto, setVisto] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (visto || !ref.current) return;
    const observador = new IntersectionObserver((entradas) => {
      if (entradas.some(e => e.isIntersecting)) setVisto(true);
    }, { threshold: proporcion });
    observador.observe(ref.current);
    // Al imprimir debe salir todo, también lo que nadie ha bajado a ver
    const imprimir = () => flushSync(() => setVisto(true));
    window.addEventListener('beforeprint', imprimir);
    return () => { observador.disconnect(); window.removeEventListener('beforeprint', imprimir); };
  }, [visto, proporcion]);

  return [ref, visto];
}
