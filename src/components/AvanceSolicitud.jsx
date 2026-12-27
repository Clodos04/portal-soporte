import React from 'react';
import { Check } from 'lucide-react';
import { pasosDeSolicitud, tieneTecnico } from '../utils/seguimiento';
import { fechaLegible } from '../utils/fechas';
import { nombrePresentable } from '../utils/texto';

// En qué va una solicitud, para quien la reportó: Recibida, En atención y Resuelta, con la fecha de cada paso.
export default function AvanceSolicitud({ ticket }) {
  const pasos = pasosDeSolicitud(ticket);
  const actual = pasos.findLastIndex(p => p.hecho);
  const detalle = (paso) => {
    if (paso.fecha) return fechaLegible(paso.fecha, { hora: true });
    if (paso.hecho) return paso.clave === 'atencion' ? 'Con un técnico' : '';
    return paso.clave === 'atencion' ? 'En espera de un técnico' : 'Pendiente';
  };

  return (
    <div>
      <ol className="flex" aria-label="Avance de la solicitud">
        {pasos.map((paso, i) => (
          <li key={paso.clave} aria-current={i === actual ? 'step' : undefined} className={`relative pr-2 ${i === pasos.length - 1 ? '' : 'flex-1'}`}>
            {i < pasos.length - 1 && <span className={`absolute left-6 right-0 top-[11px] h-0.5 ${pasos[i + 1].hecho ? 'bg-indigo-500' : 'bg-slate-700'}`} aria-hidden="true" />}
            <span className={`relative w-6 h-6 rounded-full flex items-center justify-center border-2 ${paso.hecho ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-slate-800 border-slate-600'}`} aria-hidden="true">
              {paso.hecho && <Check size={13} strokeWidth={3} />}
            </span>
            <p className={`text-sm font-medium mt-2 ${paso.hecho ? 'text-slate-100' : 'text-slate-400'}`}>{paso.titulo}</p>
            <p className="text-xs text-slate-400 mt-0.5">{detalle(paso)}</p>
          </li>
        ))}
      </ol>
      {(tieneTecnico(ticket) || ticket.fecha_reapertura) && (
        <p className="text-sm text-slate-300 mt-4">
          {tieneTecnico(ticket) && `${actual === pasos.length - 1 ? 'Te atendió' : 'Te atiende'} ${nombrePresentable(ticket.tecnico)}.`}
          {ticket.fecha_reapertura && ` La reabriste: ${fechaLegible(ticket.fecha_reapertura, { hora: true }).toLowerCase()}.`}
        </p>
      )}
    </div>
  );
}
