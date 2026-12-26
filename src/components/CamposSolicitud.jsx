import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { validarAdjunto, TIPOS_ADJUNTO, MAX_ADJUNTO_MB } from '../utils/adjuntos';
import { normalizarTexto } from '../utils/texto';
import { CAMPO, ETIQUETA } from '../utils/estilos';

// Campos que comparten el asistente guiado y el formulario de «Nueva solicitud».

/** Casillas para elegir uno o más equipos de la campaña, con buscador cuando la lista es larga. */
export function SelectorEquipos({ equipos, elegidos, onCambiar, hayCampana, error, className = 'h-36' }) {
  const [buscado, setBuscado] = useState('');
  const visibles = buscado.trim() ? equipos.filter(e => normalizarTexto(e).includes(normalizarTexto(buscado))) : equipos;
  const alternar = (equipo) => onCambiar(elegidos.includes(equipo) ? elegidos.filter(e => e !== equipo) : [...elegidos, equipo]);

  return (
    <fieldset>
      <legend className={ETIQUETA}>Equipo o nodo (uno o más)</legend>
      <div className={`rounded-lg bg-slate-900 border overflow-hidden ${error ? 'border-red-500' : 'border-slate-700'}`}>
        {equipos.length > 8 && (
          <div className="relative border-b border-slate-700">
            <Search size={14} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true" />
            <input type="text" value={buscado} onChange={(e) => setBuscado(e.target.value)} aria-label="Buscar equipo" placeholder="Buscar equipo…" autoComplete="off"
              className="w-full pl-9 pr-3 py-2 bg-transparent text-sm text-slate-100 placeholder-slate-500 outline-none" />
          </div>
        )}
        <div className={`${className} overflow-y-auto p-2`}>
          {visibles.length === 0 ? (
            <p className="text-xs text-slate-500 px-1.5 py-2">
              {!hayCampana ? 'Elige primero una campaña para ver sus equipos.' : equipos.length === 0 ? 'Esta campaña no tiene equipos registrados.' : 'Ningún equipo coincide con la búsqueda.'}
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-0.5">
              {visibles.map(equipo => (
                <label key={equipo} className="flex items-center gap-2 cursor-pointer hover:bg-slate-800 px-1.5 py-1.5 rounded-md transition-colors min-w-0">
                  <input type="checkbox" checked={elegidos.includes(equipo)} onChange={() => alternar(equipo)} className="w-4 h-4 shrink-0 accent-indigo-500 cursor-pointer" />
                  <span className="text-xs text-slate-200 font-mono truncate">{equipo}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      {error
        ? <p role="alert" className="mt-1.5 text-xs text-red-400">{error}</p>
        : elegidos.length > 0 && <p className="mt-1.5 text-xs text-slate-400">Elegidos: <span className="text-slate-200">{elegidos.join(', ')}</span></p>}
    </fieldset>
  );
}

/** Archivo adjunto opcional. Avisa con `onError` si pesa de más o no es de un tipo permitido. */
export function CampoArchivo({ id, onCambiar, onError }) {
  const alElegir = (e) => {
    const archivo = e.target.files[0] || null;
    const problema = validarAdjunto(archivo);
    if (problema) e.target.value = '';
    onCambiar(problema ? null : archivo);
    onError(problema || '');
  };
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>Adjuntar una captura o archivo (opcional, hasta {MAX_ADJUNTO_MB} MB)</label>
      <input id={id} type="file" accept={TIPOS_ADJUNTO} onChange={alElegir}
        className={`${CAMPO} !p-1.5 !text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-slate-700 file:text-slate-200 hover:file:bg-slate-600 file:cursor-pointer cursor-pointer`} />
    </div>
  );
}
