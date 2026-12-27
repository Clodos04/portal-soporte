import React from 'react';
import { bloquesDeTexto } from '../utils/ayuda';

// Dibuja el texto de un artículo de ayuda: párrafos, pasos numerados y listas.
export default function TextoArticulo({ contenido }) {
  return (
    <div className="space-y-4 text-sm leading-relaxed text-slate-200 max-w-[68ch]">
      {bloquesDeTexto(contenido).map((bloque, i) => {
        if (bloque.tipo === 'parrafo') return <p key={i} className="whitespace-pre-line break-words">{bloque.texto}</p>;
        if (bloque.tipo === 'puntos') {
          return <ul key={i} className="space-y-2 list-disc pl-5 marker:text-slate-500">{bloque.lista.map((texto, j) => <li key={j} className="break-words pl-1">{texto}</li>)}</ul>;
        }
        return (
          <ol key={i} className="space-y-3">
            {bloque.lista.map((texto, j) => (
              <li key={j} className="flex gap-3">
                <span className="shrink-0 w-6 h-6 rounded-full bg-indigo-600/20 text-indigo-300 text-xs font-semibold tabular-nums flex items-center justify-center" aria-hidden="true">{j + 1}</span>
                <span className="min-w-0 break-words pt-0.5">{texto}</span>
              </li>
            ))}
          </ol>
        );
      })}
    </div>
  );
}
