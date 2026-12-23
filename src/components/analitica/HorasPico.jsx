import React, { useMemo } from 'react';
import { resumenHorasPico, horaPico } from '../../utils/metricas';

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const VISIBLES = 8;
const tramo = (h) => `${h}:00 a ${h + 1}:00`;
const unir = (lista) => lista.join(' y ');

// De mayor a menor; con el mismo número, en su orden natural (hora o día)
const ordenar = (valores, nombre) => valores
  .map((cantidad, i) => ({ i, cantidad, nombre: nombre(i) }))
  .filter(d => d.cantidad > 0)
  .sort((a, b) => b.cantidad - a.cantidad || a.i - b.i);

function Barras({ titulo, datos, total, visto }) {
  const maximo = datos[0].cantidad;
  const ocultos = datos.slice(VISIBLES);
  const resto = ocultos.reduce((s, d) => s + d.cantidad, 0);
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-white mb-3">{titulo}</h3>
      <ul className="space-y-2.5">
        {datos.slice(0, VISIBLES).map((d, i) => (
          <li key={d.nombre} className="grid grid-cols-[6.5rem_1fr_4.5rem] items-center gap-3 text-sm">
            <span className={d.cantidad === maximo ? 'text-white font-medium' : 'text-slate-300'}>{d.nombre}</span>
            <span className="h-3 rounded bg-slate-900 overflow-hidden" aria-hidden="true">
              <span className="block h-full rounded transition-[width] duration-700 ease-out motion-reduce:transition-none"
                style={{ width: visto ? `${(d.cantidad / maximo) * 100}%` : 0, transitionDelay: `${i * 50}ms`, backgroundColor: 'var(--grafica-creados)', opacity: d.cantidad === maximo ? 1 : 0.55 }} />
            </span>
            <span className="text-right tabular-nums"><strong className="font-semibold text-white">{d.cantidad}</strong> <span className="text-xs text-slate-400">{Math.round((d.cantidad / total) * 100)}%</span></span>
          </li>
        ))}
      </ul>
      {ocultos.length > 0 && <p className="text-xs text-slate-400 mt-3">{resto === 1 ? '1 ticket más' : `${resto} tickets más`} en otras {ocultos.length === 1 ? 'horas (1)' : `${ocultos.length} horas`}.</p>}
    </div>
  );
}

// A qué hora y qué día de la semana llegan más tickets, con la frase que lo resume y de qué fechas sale.
export default function HorasPico({ tickets, visto = true }) {
  const r = useMemo(() => resumenHorasPico(tickets), [tickets]);
  if (!r.total) return <p className="text-sm text-slate-400 py-8 text-center">No hay tickets para calcular las horas pico.</p>;

  const hora = horaPico(r.porHora);
  const dia = horaPico(r.porDia);
  return (
    <div className="mt-5">
      <p className="text-lg font-semibold text-white">
        {hora ? `Llegan más tickets de ${unir(hora.horas.map(tramo))}` : 'Ninguna hora destaca: varias están empatadas'}
      </p>
      <p className="text-sm text-slate-300 mt-1">
        {hora && `${hora.cantidad} de ${r.total} tickets${hora.horas.length > 1 ? ' en cada una' : ''}. `}
        {dia ? `${dia.horas.length > 1 ? 'Los días con más son' : 'El día con más es'} ${unir(dia.horas.map(d => DIAS[d].toLowerCase()))}.` : 'Ningún día destaca.'}
      </p>
      {r.pocosDatos && <p className="text-xs text-amber-400 mt-2">Todavía son pocos datos para tomarlo como una tendencia.</p>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-7 mt-6">
        <Barras titulo="¿A qué hora llegan más?" datos={ordenar(r.porHora, tramo)} total={r.total} visto={visto} />
        <Barras titulo="¿Qué día llegan más?" datos={ordenar(r.porDia, d => DIAS[d])} total={r.total} visto={visto} />
      </div>
    </div>
  );
}
