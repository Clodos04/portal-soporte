import React from 'react';

// Encabezado de una pantalla: título, una línea que explica para qué sirve y, a la derecha, sus acciones.
export default function Encabezado({ titulo, descripcion, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-800 px-5 sm:px-6 py-5 rounded-2xl border border-slate-700">
      <div className="min-w-0">
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">{titulo}</h1>
        {descripcion && <p className="text-slate-400 text-sm mt-1 max-w-2xl">{descripcion}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">{children}</div>}
    </div>
  );
}
