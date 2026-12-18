import { createContext, useContext } from 'react';

// Sistema de avisos propio: reemplaza alert() y confirm() del navegador.
//   const { avisar, confirmar } = useAvisos();
//   avisar('Guardado', 'exito' | 'error' | 'info');
//   if (await confirmar('¿Eliminar este usuario?')) { ... }
// Los avisos y las ventanas los dibuja <AvisosProvider> (AvisosProvider.jsx). Van en archivos separados porque
// el recargado en caliente de Vite solo funciona en archivos que exportan únicamente componentes.

export const AvisosContext = createContext(null);

export const useAvisos = () => {
  const ctx = useContext(AvisosContext);
  if (!ctx) throw new Error('useAvisos debe usarse dentro de <AvisosProvider>');
  return ctx;
};
