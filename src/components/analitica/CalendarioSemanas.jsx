import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { calendarioSemanas, conteoPorEstatus, fechaExtrema, claveFecha, textoTickets } from '../../utils/metricas';
import { calcularSLA, esTicketCerrado } from '../../utils/sla';
import useAlVerse from '../../hooks/useAlVerse';
import { CeldaCalor, EscalaCalor } from './calor';
import MedidorSla from './MedidorSla';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const SEMANAS = 8;
const PASO = 4;
const AYUDA = 'Pasa el cursor por un día para ver el detalle.';
const COLOR_ESTATUS = { abierto: 'var(--color-emerald-400)', proceso: 'var(--color-amber-400)', cerrado: '#7b8290' };
const fechaLarga = (clave) => {
  const t = new Date(`${clave}T00:00:00`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  return t[0].toUpperCase() + t.slice(1);
};
const restarSemanas = (fecha, n) => new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() - n * 7);

// Reportes: cuántos tickets se crearon cada día de 8 semanas y el cumplimiento de SLA de esos mismos tickets.
export default function CalendarioSemanas({ tickets, categorias }) {
  const [detalle, setDetalle] = useState(AYUDA);
  const [atras, setAtras] = useState(0); // semanas hacia atrás respecto a la última página
  const [ref, visto] = useAlVerse();

  const { semanas, maximo, total, estatus, sla, cerrados, hayAntes } = useMemo(() => {
    const hoy = new Date();
    // Si no hay nada en las últimas 8 semanas, termina en el ticket más reciente para no abrir vacío
    const ultimo = fechaExtrema(tickets);
    const base = ultimo && calendarioSemanas(tickets, hoy, SEMANAS).every(s => s.total === 0) ? ultimo : hoy;
    const filas = calendarioSemanas(tickets, restarSemanas(base, atras), SEMANAS, hoy);
    const dias = new Set(filas.flatMap(s => s.dias.map(d => d.clave)));
    const incluidos = tickets.filter(t => { const f = fechaExtrema([t]); return f && dias.has(claveFecha(f)); });
    const conCierre = incluidos.filter(esTicketCerrado);
    const cumplidos = conCierre.filter(t => calcularSLA(t, categorias).cumplido).length;
    const primero = fechaExtrema(tickets, true);
    return {
      semanas: filas,
      maximo: Math.max(...filas.flatMap(s => s.dias.map(d => d.creados))),
      total: incluidos.length,
      estatus: conteoPorEstatus(incluidos),
      cerrados: conCierre.length,
      sla: conCierre.length ? Math.round((cumplidos / conCierre.length) * 100) : null,
      hayAntes: !!primero && claveFecha(primero) < filas[0].clave
    };
  }, [tickets, categorias, atras]);

  const flecha = 'p-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer';
  return (
    <div ref={ref} className="grid grid-cols-1 xl:grid-cols-3 print:grid-cols-3 print:break-inside-avoid gap-4">
      <section className="xl:col-span-2 print:col-span-2 min-w-0 bg-slate-800 border border-slate-700 rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-semibold text-white">Tickets creados por día</h3>
            <p className="text-xs text-slate-400 mt-0.5">{total} en estas {SEMANAS} semanas · no depende del periodo de arriba</p>
          </div>
          <div className="flex items-center gap-3">
            <EscalaCalor />
            <div className="flex gap-1 print:hidden">
              <button type="button" className={flecha} onClick={() => setAtras(a => a + PASO)} disabled={!hayAntes} aria-label={`Ver ${PASO} semanas antes`}><ChevronLeft size={16} aria-hidden="true" /></button>
              <button type="button" className={flecha} onClick={() => setAtras(a => Math.max(0, a - PASO))} disabled={atras === 0} aria-label={`Ver ${PASO} semanas después`}><ChevronRight size={16} aria-hidden="true" /></button>
            </div>
          </div>
        </div>
        <div className="overflow-x-auto p-1 -m-1">
          <div key={semanas[0].clave} className={`calor-mapa min-w-[600px] print:min-w-0 ${visto ? '' : 'calor-espera'}`} style={{ gridTemplateColumns: `2.5rem repeat(${SEMANAS}, minmax(0, 1fr))` }} onMouseLeave={() => setDetalle(AYUDA)}>
            <span />
            {semanas.map(s => <span key={s.clave} className="text-xs text-slate-400 text-center whitespace-nowrap">{s.etiqueta}</span>)}
            {DIAS.map((nombre, d) => (
              <React.Fragment key={nombre}>
                <span className="text-xs font-medium text-slate-300 self-center">{nombre}</span>
                {semanas.map((s, i) => {
                  const dia = s.dias[d];
                  return <CeldaCalor key={dia.clave} cantidad={dia.creados} maximo={maximo} orden={i + d} futura={dia.futuro} actual={dia.esHoy} texto={`${fechaLarga(dia.clave)}: ${textoTickets(dia.creados)}`} onVer={setDetalle} />;
                })}
              </React.Fragment>
            ))}
            <span className="text-xs font-medium text-slate-300 pt-1.5">Total</span>
            {semanas.map(s => <span key={s.clave} className="text-sm font-semibold text-white text-center tabular-nums pt-1">{s.total}</span>)}
          </div>
        </div>
        <p className="text-xs text-slate-300 mt-3 min-h-4 print:hidden">{detalle}</p>
      </section>

      <section className="min-w-0 bg-slate-800 border border-slate-700 rounded-xl p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">Cumplimiento de SLA</h3>
        <p className="text-xs text-slate-400 mt-0.5">{cerrados === 1 ? 'Del ticket cerrado' : `De los ${cerrados} tickets cerrados`} de esas semanas</p>
        <MedidorSla key={semanas[0].clave} valor={sla} visto={visto} />
        <ul className="mt-5 text-sm">
          {estatus.map(e => (
            <li key={e.clave} className="flex items-center gap-2 py-2 border-t border-slate-700">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: COLOR_ESTATUS[e.clave] }} aria-hidden="true" />
              <span className="flex-1 text-slate-300">{e.nombre}</span>
              <span className="font-semibold text-white tabular-nums">{e.valor}</span>
              <span className="w-10 text-right text-xs text-slate-400 tabular-nums">{total ? Math.round((e.valor / total) * 100) : 0}%</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
