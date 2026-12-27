import React, { useState } from 'react';
import Ventana from './Ventana';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const MINIMO = 5; // el servidor pide lo mismo

// Volver a abrir una solicitud cerrada contando qué sigue fallando. `onReabrir` devuelve true si se pudo.
export default function ReabrirSolicitud({ ticket, onReabrir, onCerrar }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e) => {
    e.preventDefault();
    if (enviando) return;
    if (motivo.trim().length < MINIMO) { setError('Cuenta qué sigue fallando para que el técnico pueda ayudarte.'); return; }
    setEnviando(true);
    if (!(await onReabrir(ticket, motivo.trim()))) setEnviando(false); // si se pudo, esta ventana ya se cerró
  };

  return (
    <Ventana titulo={`Reabrir la solicitud #${ticket.folio}`} descripcion={ticket.asunto} onCerrar={onCerrar}>
      <form onSubmit={enviar} noValidate className="space-y-5">
        <div>
          <label htmlFor="reabrir-motivo" className={ETIQUETA}>¿Qué sigue fallando?</label>
          <textarea id="reabrir-motivo" rows="4" maxLength={1000} autoFocus value={motivo} onChange={(e) => { setMotivo(e.target.value); setError(''); }}
            aria-invalid={!!error} aria-describedby={error ? 'reabrir-error' : undefined} placeholder="Por ejemplo: volvió a pasar hoy en la mañana…" className={`${CAMPO} resize-none aria-invalid:border-red-500`} />
          {error && <p id="reabrir-error" role="alert" className="mt-1.5 text-xs text-red-400">{error}</p>}
          <p className="mt-2 text-xs text-slate-400">El técnico recibe un aviso con lo que escribas. Seguirás en el mismo chat.</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={enviando} className={BOTON_PRIMARIO}>{enviando ? 'Reabriendo…' : 'Reabrir solicitud'}</button>
        </div>
      </form>
    </Ventana>
  );
}
