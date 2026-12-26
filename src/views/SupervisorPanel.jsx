import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CloudOff, MessageSquareText, Star } from 'lucide-react';
import EncabezadoImpresion from '../components/EncabezadoImpresion';
import { EsqueletoPanel, EstadoVacio } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import Ventana from '../components/Ventana';
import { useAvisos } from '../components/Avisos';
import { esTicketCerrado, formatearDuracion } from '../utils/sla';
import { fechaLegible } from '../utils/fechas';
import { nombrePresentable, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { calificacionDe, respuestasDeEncuesta, resumenEncuestas } from '../utils/encuestas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const POR_PAGINA = 30;

function Estrellas({ valor }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-100 tabular-nums whitespace-nowrap">
      <Star size={15} strokeWidth={1.75} className="text-amber-400 fill-amber-400" aria-hidden="true" /> {valor.toFixed(1)}<span className="sr-only"> de 5</span>
    </span>
  );
}

function DetalleEncuesta({ encuesta, ticket, onCerrar, onFeedback }) {
  const { avisar } = useAvisos();
  const [texto, setTexto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const respuestas = respuestasDeEncuesta(encuesta);
  const seguimiento = encuesta.feedback_supervisor || [];

  const guardar = async (e) => {
    e.preventDefault();
    if (!texto.trim() || guardando) return;
    setGuardando(true);
    try {
      const res = await fetch(`/api/encuestas/${encuesta.id}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feedback: texto.trim() }) });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(datos.error || 'No se pudo guardar la nota.');
      onFeedback(encuesta.id, { id: datos.id, feedback: datos.feedback, autor: datos.autor, created_at: datos.created_at });
      setTexto('');
      avisar('Nota guardada.', 'exito');
    } catch (err) {
      avisar(err instanceof TypeError ? 'No hay conexión con el servidor. Intenta de nuevo.' : err.message, 'error');
    } finally { setGuardando(false); }
  };

  return (
    <Ventana titulo={`Encuesta de la solicitud #${encuesta.folio}`} descripcion={ticket?.asunto} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-6">
        <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
          <dt className="text-slate-400">Calificación</dt><dd><Estrellas valor={calificacionDe(encuesta)} /></dd>
          <dt className="text-slate-400">Atendió</dt><dd className="text-slate-100">{nombrePresentable(encuesta.tecnico) || 'Sin dato'}</dd>
          <dt className="text-slate-400">Solicitó</dt><dd className="text-slate-100">{nombrePresentable(ticket?.creador) || encuesta.cliente_username}</dd>
          <dt className="text-slate-400">Categoría</dt><dd className="text-slate-100">{textoDeCatalogo(encuesta.categoria) || 'Sin dato'}</dd>
          <dt className="text-slate-400">Respondida</dt><dd className="text-slate-100">{fechaLegible(encuesta.fecha_respuesta, { hora: true })}</dd>
        </dl>

        {respuestas.length > 0 && (
          <ul className="divide-y divide-slate-700 border-y border-slate-700 text-sm">
            {respuestas.map(r => (
              <li key={r.pregunta} className="flex items-baseline justify-between gap-4 py-2.5">
                <span className="text-slate-300">{r.pregunta}</span>
                <span className="font-medium text-slate-100 text-right shrink-0">{r.respuesta}</span>
              </li>
            ))}
          </ul>
        )}

        <div>
          <h3 className="text-sm font-medium text-slate-100">Comentario del cliente</h3>
          <p className="text-sm text-slate-300 mt-1.5 whitespace-pre-line break-words">{String(encuesta.comentarios || '').trim() || 'No dejó comentarios.'}</p>
        </div>
        {ticket?.resolucion && (
          <div>
            <h3 className="text-sm font-medium text-slate-100">Cómo se resolvió</h3>
            <p className="text-sm text-slate-300 mt-1.5 whitespace-pre-line break-words">{ticket.resolucion}</p>
          </div>
        )}

        <form onSubmit={guardar} className="border-t border-slate-700 pt-5 space-y-3">
          <h3 className="text-sm font-medium text-slate-100">Notas de seguimiento</h3>
          {seguimiento.map(f => (
            <div key={f.id} className="rounded-lg bg-slate-900 border border-slate-700 px-3.5 py-3 text-sm">
              <p className="text-slate-200 whitespace-pre-line break-words">{f.feedback}</p>
              <p className="text-xs text-slate-400 mt-1.5">{nombrePresentable(f.autor) || 'Supervisor'}{f.created_at ? `, ${fechaLegible(f.created_at, { hora: true }).toLowerCase()}` : ''}</p>
            </div>
          ))}
          <textarea aria-label="Nueva nota de seguimiento" rows="2" maxLength={2000} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Por ejemplo: se platicó con el técnico para reforzar el seguimiento." className={`${CAMPO} resize-none`} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>Cerrar</button>
            <button type="submit" disabled={!texto.trim() || guardando} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : 'Guardar nota'}</button>
          </div>
        </form>
      </div>
    </Ventana>
  );
}

// Pestaña «Satisfacción y encuestas» de Reportes: qué calificación dan las personas y qué comentan.
// Lee todos los tickets (no solo los recientes) porque las encuestas pueden ser de solicitudes antiguas.
function SupervisorPanel() {
  const [datos, setDatos] = useState(null); // null mientras carga
  const [error, setError] = useState(false);
  const [campana, setCampana] = useState('');
  const [tecnico, setTecnico] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [soloConEncuesta, setSoloConEncuesta] = useState(true);
  const [cuantos, setCuantos] = useState(POR_PAGINA);
  const [abierta, setAbierta] = useState(null); // id de la encuesta

  const cargar = useCallback(async () => {
    setError(false);
    setDatos(null);
    const pedir = (ruta) => fetch(ruta).then(res => (res.ok ? res.json() : null)).catch(() => null);
    const [tickets, encuestas, tiempos] = await Promise.all([pedir('/api/tickets'), pedir('/api/encuestas/reporte'), pedir('/api/kpis/tiempos')]);
    // Sin tickets o sin encuestas no hay reporte: mejor avisar que mostrar ceros
    if (!Array.isArray(tickets) || !Array.isArray(encuestas?.historial)) { setError(true); return; }
    setDatos({ tickets, encuestas: encuestas.historial, tiempos: new Map((Array.isArray(tiempos) ? tiempos : []).map(t => [t.id, Number(t.minutos_resolucion) || 0])) });
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const encuestaDe = useMemo(() => {
    const porId = new Map(), porFolio = new Map();
    (datos?.encuestas || []).forEach(e => { if (e.ticket_id) porId.set(e.ticket_id, e); if (e.folio) porFolio.set(e.folio, e); });
    return (t) => porId.get(t.id) || porFolio.get(t.folio) || null;
  }, [datos]);

  if (error) {
    return (
      <div className="bg-slate-800 border border-slate-700 rounded-2xl">
        <EstadoVacio icono={CloudOff} titulo="No se pudieron cargar las encuestas" descripcion="Revisa tu conexión e intenta de nuevo." accion="Reintentar" onAccion={cargar} />
      </div>
    );
  }
  if (!datos) return <EsqueletoPanel tarjetas={3} />;

  const unicos = (campo) => {
    const mapa = new Map();
    datos.tickets.forEach(t => { const v = String(t[campo] || '').trim(); if (v && normalizarTexto(v) !== 'SIN ASIGNAR' && !mapa.has(normalizarTexto(v))) mapa.set(normalizarTexto(v), v); });
    return [...mapa.values()].sort((a, b) => a.localeCompare(b, 'es'));
  };
  const buscado = normalizarTexto(busqueda);
  const filtrados = datos.tickets.filter(t =>
    (!campana || normalizarTexto(t.campana) === normalizarTexto(campana))
    && (!tecnico || normalizarTexto(t.tecnico) === normalizarTexto(tecnico))
    && (!buscado || normalizarTexto(`${t.folio} ${t.asunto}`).includes(buscado)));

  const cerrados = filtrados.filter(esTicketCerrado);
  const respondidas = filtrados.map(encuestaDe).filter(Boolean);
  const { promedio, porEstrella } = resumenEncuestas(respondidas);
  const tiempos = cerrados.filter(t => datos.tiempos.has(t.id)).map(t => datos.tiempos.get(t.id));
  const tiempoPromedio = tiempos.length ? tiempos.reduce((a, b) => a + b, 0) / tiempos.length : null;

  // Las encuestas más recientes primero; sin encuesta, por fecha del ticket
  const momento = (t) => String(encuestaDe(t)?.fecha_respuesta || t.created_at || '');
  const filas = filtrados.filter(t => (soloConEncuesta ? encuestaDe(t) : esTicketCerrado(t) || encuestaDe(t))).sort((a, b) => momento(b).localeCompare(momento(a)));
  const encuestaAbierta = abierta !== null ? datos.encuestas.find(e => e.id === abierta) : null;
  const ticketAbierto = encuestaAbierta ? datos.tickets.find(t => encuestaDe(t)?.id === abierta) : null;

  const agregarNota = (id, nota) => setDatos(prev => ({ ...prev, encuestas: prev.encuestas.map(e => (e.id === id ? { ...e, feedback_supervisor: [...(e.feedback_supervisor || []), nota] } : e)) }));

  const tarjeta = 'bg-slate-800 border border-slate-700 rounded-2xl p-5';
  return (
    <div className="animate-fade-in space-y-5 text-slate-200">
      <EncabezadoImpresion seccion="Satisfacción y encuestas" nombreArchivo="reporte_satisfaccion" filtros={[
        { etiqueta: 'Campaña', valor: campana || 'Todas las campañas' },
        { etiqueta: 'Técnico', valor: tecnico ? nombrePresentable(tecnico) : 'Todos los técnicos' },
        { etiqueta: 'Búsqueda', valor: busqueda.trim() && `«${busqueda.trim()}»` },
        { etiqueta: 'Solicitudes', valor: soloConEncuesta ? 'Solo con encuesta respondida' : 'Cerradas, con y sin encuesta' }
      ]} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 print:hidden">
        <div>
          <label htmlFor="satisfaccion-campana" className={ETIQUETA}>Campaña</label>
          <select id="satisfaccion-campana" value={campana} onChange={(e) => setCampana(e.target.value)} className={CAMPO}>
            <option value="">Todas las campañas</option>
            {unicos('campana').map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="satisfaccion-tecnico" className={ETIQUETA}>Técnico</label>
          <select id="satisfaccion-tecnico" value={tecnico} onChange={(e) => setTecnico(e.target.value)} className={CAMPO}>
            <option value="">Todos los técnicos</option>
            {unicos('tecnico').map(t => <option key={t} value={t}>{nombrePresentable(t)}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="satisfaccion-buscar" className={ETIQUETA}>Folio o asunto</label>
          <input id="satisfaccion-buscar" type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Por ejemplo, diadema" className={CAMPO} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 print:grid-cols-3 gap-4 print:*:break-inside-avoid">
        <div className={`${tarjeta} md:col-span-2 print:col-span-2 flex flex-col sm:flex-row sm:items-center gap-5 sm:gap-8`}>
          <div className="shrink-0">
            <p className="text-sm text-slate-400">Satisfacción promedio</p>
            <p className="text-4xl font-semibold text-white mt-1.5 tabular-nums">{promedio === null ? '—' : promedio.toFixed(1)}{promedio !== null && <span className="text-base font-normal text-slate-400"> de 5</span>}</p>
            <p className="text-xs text-slate-400 mt-1.5">{respondidas.length === 0 ? 'Sin encuestas' : respondidas.length === 1 ? '1 encuesta' : `${respondidas.length} encuestas`}</p>
          </div>
          <ul className="flex-1 min-w-0 space-y-1.5" aria-label="Encuestas por calificación">
            {porEstrella.map(({ estrella, cuantas }) => (
              <li key={estrella} className="flex items-center gap-3 text-xs text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1 w-7 justify-end">{estrella} <Star size={11} strokeWidth={2} aria-label="estrellas" /></span>
                <span className="flex-1 h-2 rounded-full bg-slate-900 overflow-hidden"><span className="block h-full rounded-full bg-indigo-500 transition-[width] duration-500" style={{ width: `${respondidas.length ? (cuantas / respondidas.length) * 100 : 0}%` }} /></span>
                <span className="w-6 text-slate-200">{cuantas}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${tarjeta} flex flex-row md:flex-col justify-between gap-5`}>
          <div>
            <p className="text-sm text-slate-400">Tiempo promedio en resolver</p>
            <p className="text-xl font-semibold text-white mt-1">{tiempoPromedio === null ? 'Sin datos' : formatearDuracion(tiempoPromedio)}</p>
          </div>
          <div>
            <p className="text-sm text-slate-400">Cerradas que se calificaron</p>
            <p className="text-xl font-semibold text-white mt-1 tabular-nums">{cerrados.length ? `${Math.round((cerrados.filter(encuestaDe).length / cerrados.length) * 100)}%` : 'Sin datos'}</p>
          </div>
        </div>
      </div>

      <section className="bg-slate-800 rounded-2xl border border-slate-700 overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-700">
          <h2 className="text-base font-semibold text-white tracking-tight">{soloConEncuesta ? 'Encuestas respondidas' : 'Solicitudes cerradas'} <span className="font-normal text-slate-400 tabular-nums">{filas.length}</span></h2>
          <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer print:hidden">
            <input type="checkbox" checked={!soloConEncuesta} onChange={(e) => { setSoloConEncuesta(!e.target.checked); setCuantos(POR_PAGINA); }} className="accent-indigo-500 h-4 w-4" />
            Ver también las que faltan
          </label>
        </header>
        {filas.length === 0 ? (
          <EstadoVacio compacto icono={MessageSquareText} titulo="No hay encuestas con estos filtros" descripcion="Prueba con otra campaña u otro técnico." />
        ) : (
          <ul className="divide-y divide-slate-700">
            {filas.slice(0, cuantos).map(t => {
              const e = encuestaDe(t);
              const comentario = String(e?.comentarios || '').trim();
              const notas = (e?.feedback_supervisor || []).length;
              return (
                <li key={t.id} className="flex items-center gap-4 px-5 py-3.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white break-words">{t.asunto || 'Sin asunto'}</p>
                    {comentario && <p className="text-sm text-slate-300 mt-1 line-clamp-2 break-words">“{comentario}”</p>}
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400 mt-1.5">
                      <span className="font-mono text-indigo-300">#{t.folio}</span>
                      <span>{nombrePresentable(t.tecnico) || 'Sin asignar'}</span>
                      {t.campana && <span>{t.campana}</span>}
                      <span>{fechaLegible(e?.fecha_respuesta || t.created_at)}</span>
                      {notas > 0 && <span className="text-slate-300">{notas === 1 ? '1 nota' : `${notas} notas`}</span>}
                      {!esTicketCerrado(t) && <EtiquetaEstatus estatus={t.estatus} />}
                    </p>
                  </div>
                  {e ? <Estrellas valor={calificacionDe(e)} /> : <span className="text-xs text-slate-500 whitespace-nowrap">Sin responder</span>}
                  {e && <button type="button" onClick={() => setAbierta(e.id)} aria-label={`Ver la encuesta de la solicitud ${t.folio}`} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5 print:hidden`}>Ver</button>}
                </li>
              );
            })}
          </ul>
        )}
        {filas.length > cuantos && (
          <button type="button" onClick={() => setCuantos(c => c + POR_PAGINA)} className="w-full px-5 py-3 border-t border-slate-700 text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer print:hidden">
            Mostrar más ({filas.length - cuantos} restantes)
          </button>
        )}
      </section>

      {encuestaAbierta && <DetalleEncuesta encuesta={encuestaAbierta} ticket={ticketAbierto} onCerrar={() => setAbierta(null)} onFeedback={agregarNota} />}
    </div>
  );
}

export default SupervisorPanel;
