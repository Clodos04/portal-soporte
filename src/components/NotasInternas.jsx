import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { useAvisos } from './Avisos';
import { fechaLegible } from '../utils/fechas';
import { nombrePresentable } from '../utils/texto';
import { BOTON_ICONO_PELIGRO, BOTON_SECUNDARIO, CAMPO } from '../utils/estilos';

const mismaPersona = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// Notas que solo ve soporte. Cada una se guarda al momento, sin esperar a «Guardar cambios».
export default function NotasInternas({ folio, notas = [], user, onCambiar }) {
  const { avisar, confirmar } = useAvisos();
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const pedir = async (ruta, opciones) => {
    setOcupado(true);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(folio)}/notas${ruta}`, opciones);
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) { avisar(datos.error || 'No se pudo guardar la nota.', 'error'); return false; }
      onCambiar(datos.notas);
      return true;
    } catch (error) {
      console.error('Error con las notas:', error);
      avisar('No se pudo guardar la nota. Revisa tu conexión.', 'error');
      return false;
    } finally {
      setOcupado(false);
    }
  };
  const agregar = async () => {
    if (!texto.trim() || ocupado) return;
    if (await pedir('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto: texto.trim() }) })) setTexto('');
  };
  const borrar = async (nota) => {
    if (await confirmar('¿Borrar esta nota?', { textoConfirmar: 'Borrar' })) pedir(`/${encodeURIComponent(nota.id)}`, { method: 'DELETE' });
  };

  return (
    <section className="pt-5 border-t border-slate-700">
      <h3 className="text-sm font-semibold text-white flex items-center gap-2"><Lock size={14} strokeWidth={2} className="text-slate-400" aria-hidden="true" /> Notas internas</h3>
      <p className="text-xs text-slate-400 mt-0.5">Solo las ve soporte. Quien reportó no las recibe.</p>
      {notas.length > 0 && (
        <ul className="mt-3 space-y-2">
          {notas.map((nota, i) => (
            <li key={nota.id || i} className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 pl-4 pr-2 py-2.5">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-200 whitespace-pre-line break-words">{typeof nota === 'string' ? nota : nota.texto}</p>
                {nota.autor && <p className="text-xs text-slate-400 mt-1">{nombrePresentable(nota.autor)} · {fechaLegible(nota.fecha, { hora: true })}</p>}
              </div>
              {nota.id && mismaPersona(nota.autor, user?.name) && (
                <button type="button" onClick={() => borrar(nota)} disabled={ocupado} aria-label="Borrar mi nota" className={`${BOTON_ICONO_PELIGRO} !p-1.5`}><X size={14} strokeWidth={2} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-start gap-2 mt-3">
        <textarea rows="2" maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Nueva nota interna" placeholder="Por ejemplo: se pidió la pieza, llega el jueves…" className={`${CAMPO} resize-none`} />
        <button type="button" onClick={agregar} disabled={ocupado || !texto.trim()} className={BOTON_SECUNDARIO}>{ocupado ? 'Guardando…' : 'Agregar'}</button>
      </div>
    </section>
  );
}
