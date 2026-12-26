import { useSyncExternalStore } from 'react';

// true en celular (menos de 768 px): ahí las tablas se muestran como tarjetas
const consulta = () => window.matchMedia('(max-width: 767px)');
const suscribir = (alCambiar) => {
  const mq = consulta();
  mq.addEventListener('change', alCambiar);
  return () => mq.removeEventListener('change', alCambiar);
};

export default function usePantallaChica() {
  return useSyncExternalStore(suscribir, () => consulta().matches);
}
