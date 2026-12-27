import React from 'react';
import { ChevronDown, ChevronUp, ChevronsUp, Equal } from 'lucide-react';
import { prioridadDe } from '../utils/prioridad';

const ESTILO = {
  BAJA: { icono: ChevronDown, clase: 'text-slate-400' },
  MEDIA: { icono: Equal, clase: 'text-slate-300' },
  ALTA: { icono: ChevronUp, clase: 'text-amber-400' },
  URGENTE: { icono: ChevronsUp, clase: 'text-red-400' }
};

// Prioridad con icono y texto: no depende solo del color.
export default function EtiquetaPrioridad({ ticket }) {
  const prioridad = prioridadDe(ticket);
  if (!prioridad) return <span className="text-slate-500">—</span>;
  const { icono: Icono, clase } = ESTILO[prioridad.clave];
  return <span className={`inline-flex items-center gap-1 align-middle text-xs font-medium whitespace-nowrap ${clase}`}><Icono size={14} strokeWidth={2.25} aria-hidden="true" />{prioridad.texto}</span>;
}
