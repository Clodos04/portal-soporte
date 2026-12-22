import React from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import useReducirMovimiento from '../../hooks/useReducirMovimiento';
import { META_SLA } from '../../utils/sla';

function Etiqueta({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const fila = payload[0].payload;
  return (
    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 shadow-xl text-xs">
      <p className="text-slate-300 font-medium mb-1">Semana del {label}</p>
      {fila.cumplimiento === null ? (
        <p className="text-slate-400">Sin tickets cerrados</p>
      ) : (
        <>
          <p className="text-slate-200">Cumplimiento: <strong className="text-white">{fila.cumplimiento}%</strong> (meta {META_SLA}%)</p>
          <p className="text-slate-400">{fila.enSla} de {fila.cerrados} dentro de su SLA</p>
        </>
      )}
    </div>
  );
}

// Cumplimiento de SLA por semana contra la meta. Una semana sin cierres queda vacía (no es un 0 %).
export default function GraficaSla({ datos }) {
  const reducirMovimiento = useReducirMovimiento();
  const primera = datos.findIndex(d => d.cumplimiento !== null);

  if (primera === -1) {
    return <p className="text-sm text-slate-500 py-16 text-center">Aún no hay tickets cerrados en este periodo para calcular el cumplimiento.</p>;
  }

  // Las semanas vacías del principio no aportan nada; se dejan al menos 4 para que se note la secuencia
  const visibles = datos.slice(Math.max(0, Math.min(primera, datos.length - 4)));
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={visibles} margin={{ top: 20, right: 66, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-slate-700)" />
          <XAxis dataKey="semana" axisLine={false} tickLine={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} tick={{ fill: 'var(--color-slate-400)', fontSize: 11 }} />
          <Tooltip content={<Etiqueta />} cursor={{ fill: 'var(--color-slate-700)', opacity: 0.35 }} />
          <Bar dataKey="cumplimiento" fill="var(--grafica-creados)" radius={[4, 4, 0, 0]} maxBarSize={24} minPointSize={2} isAnimationActive={!reducirMovimiento} animationDuration={600} />
          <ReferenceLine y={META_SLA} stroke="var(--color-slate-300)" strokeWidth={1.5} strokeDasharray="6 4" label={{ value: `Meta ${META_SLA}%`, position: 'right', fill: 'var(--color-slate-300)', fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
