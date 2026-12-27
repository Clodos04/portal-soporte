import React, { useDeferredValue, useMemo } from 'react';
import { ChevronDown, Lightbulb } from 'lucide-react';
import { sugerirArticulos } from '../utils/ayuda';
import TextoArticulo from './TextoArticulo';
import { BOTON_SECUNDARIO } from '../utils/estilos';

// Mientras alguien escribe su solicitud: artículos que podrían resolverla en ese momento, sin salir del formulario.
export default function ArticulosSugeridos({ articulos = [], texto, onVotar, onResuelto }) {
  const textoDiferido = useDeferredValue(texto);
  const sugeridos = useMemo(() => sugerirArticulos(articulos, textoDiferido), [articulos, textoDiferido]);
  if (sugeridos.length === 0) return null;

  return (
    <section aria-label="Artículos que pueden ayudarte" className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 animate-fade-in">
      <p className="text-sm font-medium text-slate-50 flex items-center gap-2"><Lightbulb size={16} strokeWidth={1.75} className="text-indigo-300 shrink-0" aria-hidden="true" /> Quizá lo puedas resolver ahora</p>
      <div className="mt-1.5 divide-y divide-indigo-500/20">
        {sugeridos.map(articulo => (
          <details key={articulo.id} className="group">
            <summary className="flex items-center gap-2 py-2.5 text-sm text-slate-200 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <span className="flex-1 min-w-0">{articulo.titulo}</span>
              <ChevronDown size={16} strokeWidth={2} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div className="pb-4">
              <TextoArticulo contenido={articulo.contenido} />
              {onResuelto && (
                <button type="button" onClick={() => { onVotar?.(articulo.id, true); onResuelto(); }} className={`${BOTON_SECUNDARIO} !px-3 !py-2 mt-4`}>Con esto se resolvió</button>
              )}
            </div>
          </details>
        ))}
      </div>
    </section>
  );
}
