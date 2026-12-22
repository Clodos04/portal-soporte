import React from 'react';

// Tarjeta de una cifra: título, número y una línea de contexto. `extra` admite una mini gráfica o un medidor.
// Con onClick toda la tarjeta es un botón que lleva al listado.
export default function TarjetaCifra({ titulo, valor, detalle, extra, onClick, ayuda }) {
  const clase = 'bg-slate-800 border border-slate-700 rounded-2xl p-5 flex flex-col text-left w-full min-w-0';
  const contenido = (
    <>
      <span className="text-xs font-medium text-slate-400">{titulo}</span>
      <span className="text-3xl sm:text-4xl font-semibold text-white mt-2 leading-none">{valor}</span>
      <span className="text-xs text-slate-400 mt-2">{detalle}</span>
      {extra && <span className="block mt-auto pt-3 w-full">{extra}</span>}
    </>
  );
  if (!onClick) return <div className={clase}>{contenido}</div>;
  return (
    <button type="button" onClick={onClick} title={ayuda} className={`${clase} hover:border-slate-600 hover:bg-slate-700/40 transition-colors cursor-pointer`}>
      {contenido}
    </button>
  );
}
