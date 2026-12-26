import React from 'react';

// Barras horizontales ordenadas de mayor a menor, con cifra y porcentaje. El largo se compara contra la mayor.
// datos: [{ nombre, count }]. `total` es la base del porcentaje.
export default function ListaBarras({ titulo, datos, total, formatearNombre = (n) => n }) {
  const orden = [...datos].sort((a, b) => b.count - a.count || a.nombre.localeCompare(b.nombre, 'es'));
  const maximo = orden.length ? orden[0].count : 0;
  return (
    <section className="bg-slate-800 border border-slate-700 p-5 sm:p-6 rounded-2xl">
      <h2 className="text-base font-semibold text-white tracking-tight mb-4">{titulo}</h2>
      {orden.length === 0 ? (
        <p className="text-slate-500 text-sm">Sin solicitudes en este periodo.</p>
      ) : (
        <ul className="space-y-3 max-h-72 overflow-y-auto pr-1">
          {orden.map(d => (
            <li key={d.nombre} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-300 truncate" title={formatearNombre(d.nombre)}>{formatearNombre(d.nombre)}</span>
                <span className="shrink-0 tabular-nums">
                  <strong className="font-semibold text-slate-100">{d.count}</strong>
                  <span className="text-xs text-slate-400 ml-1.5">{total > 0 ? Math.round((d.count / total) * 100) : 0}%</span>
                </span>
              </div>
              <div className="w-full bg-slate-900 rounded-full h-2">
                <div className="bg-indigo-500 h-2 rounded-full" style={{ width: `${maximo ? (d.count / maximo) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
