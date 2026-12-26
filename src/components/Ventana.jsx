import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import EscCierra from './EscCierra';
import { BOTON_ICONO } from '../utils/estilos';

// Ventana emergente con título, botón de cerrar y Esc. El contenido se desplaza si no cabe en pantalla.
// Se dibuja en <body>: dentro de una pantalla animada, «fixed» se mide contra esa pantalla y el encabezado taparía la ventana.
export default function Ventana({ titulo, descripcion, onCerrar, ancho = 'max-w-md', children }) {
  return createPortal(
    <div className="fixed inset-0 bg-slate-950/80 flex justify-center items-center z-50 p-3 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label={titulo} className={`bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl ${ancho} w-full text-slate-200 max-h-[92dvh] flex flex-col animate-fade-in`}>
        <EscCierra onCerrar={onCerrar} />
        <header className="flex items-start gap-3 px-5 sm:px-6 py-4 border-b border-slate-700 shrink-0">
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-semibold text-white tracking-tight">{titulo}</h2>
            {descripcion && <p className="text-sm text-slate-400 mt-0.5">{descripcion}</p>}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar" className={`${BOTON_ICONO} -mr-2`}><X size={18} strokeWidth={1.75} /></button>
        </header>
        <div className="overflow-y-auto p-5 sm:p-6">{children}</div>
      </div>
    </div>,
    document.body
  );
}
