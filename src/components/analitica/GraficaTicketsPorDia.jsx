import React, { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import useReducirMovimiento from '../../hooks/useReducirMovimiento';
import { SERIES_TICKETS } from './series';
import { etiquetaSemana } from '../../utils/metricas';

const formatoCorto = (fecha) => {
  const [, m, d] = fecha.split('-');
  return `${d}/${m}`;
};
const formatoLargo = (fecha, porSemana) => {
  const dia = new Date(`${fecha}T00:00:00`);
  return porSemana
    ? `Semana del ${etiquetaSemana(dia)}`
    : dia.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
};

function Etiqueta({ active, payload, label, porSemana }) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-slate-300 font-medium mb-1 first-letter:uppercase">{formatoLargo(label, porSemana)}</p>
      {payload.map(p => (
        <p key={p.dataKey} className="flex items-center gap-2 text-slate-200">
          <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: p.fill }} />
          {p.name}: <strong className="text-white">{p.value}</strong>
        </p>
      ))}
    </div>
  );
}

// Tickets creados y cerrados por día (o por semana en periodos largos). Son conteos sueltos, por eso van en barras:
// una línea curva dibujaba valores intermedios que no existen. La leyenda muestra u oculta cada serie.
export default function GraficaTicketsPorDia({ datos, porSemana = false }) {
  const [ocultas, setOcultas] = useState({ creados: false, cerrados: false });
  const reducirMovimiento = useReducirMovimiento();
  const alternar = (clave) => setOcultas(prev => ({ ...prev, [clave]: !prev[clave] }));

  return (
    <div>
      <div className="flex items-center gap-4 mb-3" role="group" aria-label="Series visibles">
        {SERIES_TICKETS.map(s => (
          <button
            key={s.clave}
            onClick={() => alternar(s.clave)}
            aria-pressed={!ocultas[s.clave]}
            className={`flex items-center gap-2 text-xs transition-opacity cursor-pointer ${ocultas[s.clave] ? 'opacity-40' : 'opacity-100'}`}
          >
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: s.color }} />
            <span className="text-slate-300">{s.nombre}</span>
          </button>
        ))}
      </div>
      <div className="h-64 xl:h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={datos} margin={{ top: 8, right: 8, left: -20, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--color-slate-700)" />
            <XAxis dataKey="fecha" tickFormatter={porSemana ? (f) => etiquetaSemana(new Date(`${f}T00:00:00`)) : formatoCorto} interval="preserveStartEnd" minTickGap={18} axisLine={false} tickLine={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} />
            <Tooltip content={<Etiqueta porSemana={porSemana} />} cursor={{ fill: 'var(--color-slate-700)', opacity: 0.35 }} />
            {SERIES_TICKETS.filter(s => !ocultas[s.clave]).map(s => (
              <Bar key={s.clave} dataKey={s.clave} name={s.nombre} fill={s.color} radius={[3, 3, 0, 0]} maxBarSize={20} isAnimationActive={!reducirMovimiento} animationDuration={600} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
