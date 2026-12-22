import React from 'react';
import { META_SLA, semaforoCumplimiento, ESTILOS_SEMAFORO } from '../../utils/sla';

const ARCO = 'M35 122A95 95 0 0 1 225 122';
const angulo = Math.PI * (1 - META_SLA / 100);
const punto = (radio) => [130 + radio * Math.cos(angulo), 122 - radio * Math.sin(angulo)];
const [x1, y1] = punto(80);
const [x2, y2] = punto(111);

// Medidor de cumplimiento de SLA: el arco avanza hasta el porcentaje y la marca indica la meta.
export default function MedidorSla({ valor, visto = true }) {
  const estilo = ESTILOS_SEMAFORO[semaforoCumplimiento(valor)];
  return (
    <div className="text-center">
      <svg viewBox="0 0 260 142" className="block w-full max-w-[300px] mx-auto mt-3" role="img" aria-label={valor === null ? 'Sin tickets cerrados' : `Cumplimiento de SLA: ${valor}%, meta ${META_SLA}%. ${estilo.leyenda}`}>
        <path d={ARCO} fill="none" strokeWidth="20" stroke="var(--color-slate-700)" />
        {valor > 0 && <path d={ARCO} pathLength="100" className={`medidor-valor ${visto ? '' : 'calor-espera'}`} fill="none" strokeWidth="20" stroke={estilo.color} strokeDasharray={`${valor} 200`} />}
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="var(--color-slate-50)" strokeWidth="3" strokeLinecap="round" />
        <text x="130" y="116" textAnchor="middle" fontSize="42" fontWeight="700" fill="var(--color-slate-50)">{valor === null ? '—' : `${valor}%`}</text>
        <text x="130" y="138" textAnchor="middle" fontSize="12" fill="var(--color-slate-400)">Meta {META_SLA}%</text>
      </svg>
      <p className="inline-flex items-center gap-2 text-sm font-semibold text-white mt-1">
        {valor !== null && <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: estilo.color }} aria-hidden="true" />}
        {estilo.leyenda}
      </p>
    </div>
  );
}
