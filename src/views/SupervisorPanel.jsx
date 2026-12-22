import React, { useState, useEffect } from 'react';
import { nombrePresentable } from '../utils/texto';
import { X } from 'lucide-react';
import EscCierra from '../components/EscCierra';
import EncabezadoImpresion from '../components/EncabezadoImpresion';
import { EsqueletoPanel } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { useAvisos } from '../components/Avisos';

// embebido: se muestra como pestaña de Reportes (sin encabezado propio ni bloques que Reportes ya tiene)
function SupervisorPanel({ user, onVerDetallesCentinela, embebido = false }) {
  const { avisar } = useAvisos();
  const [tickets, setTickets] = useState([]);
  const [encuestasData, setEncuestasData] = useState({ estadisticas: { promedio: 0, total: 0 }, historial: [] });
  const [kpiTiempos, setKpiTiempos] = useState([]);
  const [campanas, setCampanas] = useState([]);
  const [tecnicos, setTecnicos] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filtroCampana, setFiltroCampana] = useState('TODAS');
  const [filtroTecnico, setFiltroTecnico] = useState('TODOS');
  const [busquedaFolio, setBusquedaFolio] = useState('');

  const [encuestaModal, setEncuestaModal] = useState(null);
  const [soloConEncuesta, setSoloConEncuesta] = useState(embebido);
  const [feedbackTexto, setFeedbackTexto] = useState('');
  const [guardandoFeedback, setGuardandoFeedback] = useState(false);

  const abrirEncuesta = (encuesta, ticket) => {
    setFeedbackTexto('');
    setEncuestaModal({ ...encuesta, ticketActual: ticket });
  };

  // Guarda el feedback del supervisor sobre la encuesta y lo muestra sin recargar
  const guardarFeedback = async () => {
    if (!feedbackTexto.trim() || guardandoFeedback || !encuestaModal) return;
    setGuardandoFeedback(true);
    try {
      const res = await fetch(`/api/encuestas/${encuestaModal.id}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedback: feedbackTexto })
      });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(datos.error || 'No se pudo guardar el feedback.');
      const nuevo = { id: datos.id, encuesta_id: datos.encuesta_id, feedback: datos.feedback, autor: datos.autor, created_at: datos.created_at };
      setEncuestaModal(prev => ({ ...prev, feedback_supervisor: [...(prev.feedback_supervisor || []), nuevo] }));
      setEncuestasData(prev => ({
        ...prev,
        historial: prev.historial.map(e => (e.id === datos.encuesta_id ? { ...e, feedback_supervisor: [...(e.feedback_supervisor || []), nuevo] } : e))
      }));
      setFeedbackTexto('');
      avisar('Feedback guardado.', 'exito');
    } catch (e) {
      avisar(e.message, 'error');
    } finally {
      setGuardandoFeedback(false);
    }
  };

  useEffect(() => {
    // Si una consulta falla devuelve null: esa parte sale vacía y el resto de la pantalla sigue funcionando
    const pedir = (ruta) => fetch(ruta).then(res => (res.ok ? res.json() : null)).catch(() => null);
    const lista = (v) => (Array.isArray(v) ? v : []);
    const cargarDatosSupervisor = async () => {
      try {
        setLoading(true);
        const [resTickets, resEncuestas, resTiempos, resCampanas, resUsuarios] = await Promise.all([
          pedir('/api/tickets'),
          pedir('/api/encuestas/reporte'),
          pedir('/api/kpis/tiempos'),
          pedir('/api/campanas'),
          pedir('/api/usuarios')
        ]);

        const ticketsFormateados = lista(resTickets).map(t => {
          let notas = t.notas;
          if (typeof notas === 'string') {
            try { notas = JSON.parse(notas); } catch (e) { notas = []; }
          }
          return { ...t, notas: notas || [] };
        });

        setTickets(ticketsFormateados);
        setEncuestasData({ estadisticas: resEncuestas?.estadisticas || { promedio: 0, total: 0 }, historial: lista(resEncuestas?.historial) });
        setKpiTiempos(lista(resTiempos));
        setCampanas(lista(resCampanas));
        
        const techs = lista(resUsuarios).filter(u => u.nivel === 'TECNICO' || u.nivel === 'TECNICO SUPERVISOR' || u.nivel === 'ADMINISTRADOR');
        setTecnicos(techs);
      } catch (error) {
        console.error('Error cargando datos del panel de supervisor:', error);
      } finally {
        setLoading(false);
      }
    };

    cargarDatosSupervisor();
  }, []);

  // --- CÁLCULO DE CENTINELAS SEPARADO POR PERIFÉRICO / ELEMENTO ---
  const ticketsCentinela = tickets.filter(t => t.tipo_solicitud === 'CENTINELA' || (t.asunto && t.asunto.includes('[CENTINELA')));
  
  const conteoCentinelasPorPeriferico = ticketsCentinela.reduce((acc, t) => {
    if (t.equipo && t.equipo !== 'Ninguno') {
      let periferico = t.elemento || t.subcategoria || 'Periférico General';
      
      const asuntoLower = (t.asunto || '').toLowerCase();
      const elemLower = periferico.toLowerCase();

      if (asuntoLower.includes('teclado') || elemLower.includes('teclado')) periferico = 'TECLADO';
      else if (asuntoLower.includes('mouse') || elemLower.includes('mouse')) periferico = 'MOUSE';
      else if (asuntoLower.includes('diadema') || elemLower.includes('diadema') || asuntoLower.includes('audifono')) periferico = 'DIADEMA';
      else if (asuntoLower.includes('monitor') || elemLower.includes('monitor')) periferico = 'MONITOR';
      else periferico = periferico.toUpperCase();

      const equiposList = t.equipo.split(',').map(e => e.trim());
      equiposList.forEach(eq => {
        const clave = `${eq}___${periferico}`;
        acc[clave] = (acc[clave] || 0) + 1;
      });
    }
    return acc;
  }, {});

  const nodosParaRequisicion = Object.entries(conteoCentinelasPorPeriferico)
    .filter(([, count]) => count >= 5)
    .map(([clave, count]) => {
      const [nodo, periferico] = clave.split('___');
      return { nodo, periferico, count };
    });
  // ------------------------------------------------------------------

  const ticketsFiltrados = tickets.filter(t => {
    const cumpleCampana = filtroCampana === 'TODAS' || t.campana === filtroCampana;
    
    let cumpleTecnico = true;
    if (filtroTecnico !== 'TODOS') {
      const tecnicoObj = tecnicos.find(u => u.username === filtroTecnico);
      const nombreCompleto = tecnicoObj ? `${tecnicoObj.nombre || ''} ${tecnicoObj.paterno || ''}`.trim().toLowerCase() : '';
      const usernameLower = filtroTecnico.toLowerCase();
      const ticketTecnicoLower = (t.tecnico || '').toLowerCase();

      cumpleTecnico = ticketTecnicoLower.includes(usernameLower) || (nombreCompleto !== '' && ticketTecnicoLower.includes(nombreCompleto));
    }

    const cumpleFolio = (t.folio || '').toLowerCase().includes(busquedaFolio.toLowerCase()) || 
                        (t.asunto || '').toLowerCase().includes(busquedaFolio.toLowerCase());
    return cumpleCampana && cumpleTecnico && cumpleFolio;
  });

  const totalTickets = ticketsFiltrados.length;
  const cerradosCount = ticketsFiltrados.filter(t => t.estatus === 'Cerrado' || t.estatus === 'CERRADO').length;
  const abiertosCount = ticketsFiltrados.filter(t => t.estatus === 'Abierto' || t.estatus === 'En Proceso').length;

  const idsFiltrados = new Set(ticketsFiltrados.map(t => t.id));
  const tiemposFiltrados = kpiTiempos.filter(k => idsFiltrados.has(k.id));
  
  let tiempoPromedioMinutos = 0;
  if (tiemposFiltrados.length > 0) {
    const sumaMinutos = tiemposFiltrados.reduce((acc, curr) => acc + (Number(curr.minutos_resolucion) || 0), 0);
    tiempoPromedioMinutos = Math.round(sumaMinutos / tiemposFiltrados.length);
  }

  const historialEncuestasFiltrado = encuestasData.historial.filter(e => idsFiltrados.has(e.ticket_id) || idsFiltrados.has(e.folio));
  
  let promedioCSAT = null; // sin encuestas no hay promedio: no se inventa un valor
  if (historialEncuestasFiltrado.length > 0) {
    const sumaCalif = historialEncuestasFiltrado.reduce((acc, curr) => acc + (Number(curr.promedio) || Number(curr.calificacion) || 0), 0);
    promedioCSAT = (sumaCalif / historialEncuestasFiltrado.length).toFixed(1);
  } else if (encuestasData.estadisticas?.promedio) {
    promedioCSAT = Number(encuestasData.estadisticas.promedio).toFixed(1);
  }

  const tieneEncuesta = (t) => encuestasData.historial.some(e => e.ticket_id === t.id || e.folio === t.folio);
  const filas = soloConEncuesta ? ticketsFiltrados.filter(tieneEncuesta) : ticketsFiltrados;

  // Filtros elegidos, para el encabezado del PDF (pestaña de Reportes)
  const tecnicoElegido = tecnicos.find(u => u.username === filtroTecnico);
  const filtrosImpresion = [
    { etiqueta: 'Campaña', valor: filtroCampana === 'TODAS' ? 'Todas las campañas' : filtroCampana },
    { etiqueta: 'Técnico', valor: filtroTecnico === 'TODOS' ? 'Todos los técnicos' : (nombrePresentable(`${tecnicoElegido?.nombre || ''} ${tecnicoElegido?.paterno || ''}`) || filtroTecnico) },
    { etiqueta: 'Búsqueda', valor: busquedaFolio.trim() && `«${busquedaFolio.trim()}»` },
    { etiqueta: 'Tickets', valor: soloConEncuesta ? 'Solo con encuesta respondida' : 'Con y sin encuesta' }
  ];

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto"><EsqueletoPanel /></div>
    );
  }

  return (
    <div className="animate-fade-in max-w-7xl mx-auto space-y-6 text-slate-200 pb-12 print:pb-0">
      {embebido && (
        <EncabezadoImpresion seccion="Satisfacción y encuestas" filtros={filtrosImpresion} nombreArchivo="reporte_satisfaccion" />
      )}
      {!embebido && (
      <>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-800 p-6 rounded-2xl border border-slate-700 shadow-xl">
        <div>
          <h1 className="text-2xl font-semibold text-white flex items-center gap-3 tracking-tight">
            Panel de Control y Supervisión
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            Monitoreo en tiempo real de KPIs, SLAs, cargas de trabajo y satisfacción del cliente (CSAT).
          </p>
        </div>
        <div className="bg-slate-900/80 px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-indigo-400">
          Supervisor: {user?.nombre || user?.name || 'Administrador'}
        </div>
      </div>

      {/* SECCIÓN DE ESTACIONES / NODOS PARA REQUISICIÓN DE COMPRA (CON BOTÓN VER MÁS DETALLES) */}
      <div className="bg-gradient-to-r from-purple-950/50 to-slate-800 border border-purple-500/40 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white flex items-center gap-2 tracking-tight">
              Requisiciones de Compra por Periférico (5+ Centinelas)
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Control independiente por componente (Teclados, Diademas, Mouses, Monitores) con 5 o más reportes por nodo.
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            <span className="bg-purple-600/30 text-purple-300 border border-purple-500/50 px-3 py-1 rounded-xl text-xs font-extrabold">
              {nodosParaRequisicion.length} Requisiciones Pendientes
            </span>

            {onVerDetallesCentinela && (
              <button
                onClick={onVerDetallesCentinela}
                className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-2 rounded-xl text-xs font-extrabold shadow-lg transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2"
              >
                Ver Más Detalles
              </button>
            )}
          </div>
        </div>

        {nodosParaRequisicion.length === 0 ? (
          <div className="text-xs text-slate-400 italic bg-slate-900/40 p-3 rounded-xl border border-slate-700/60">
            No hay componentes que alcancen el umbral de 5 reportes Centinela en un mismo nodo actualmente.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {nodosParaRequisicion.map((item, idx) => (
              <div key={idx} className="bg-slate-900/90 border border-purple-500/30 p-4 rounded-xl flex justify-between items-center shadow-md">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="bg-purple-500/20 text-purple-300 text-[11px] font-extrabold px-2 py-0.5 rounded border border-purple-500/30">
                      {item.periférico}
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400 block font-bold">Nodo:</span>
                    <span className="text-sm font-mono font-extrabold text-white">{item.nodo}</span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="bg-purple-600 text-white px-2.5 py-1 rounded-lg text-xs font-bold shadow">
                    {item.count} Reportes
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      </>
      )}

      <div className="bg-slate-800 p-5 rounded-xl border border-slate-700 grid grid-cols-1 md:grid-cols-3 gap-4 shadow-lg print:hidden">
        <div>
          <label htmlFor="supervisorpanel-campo-1" className="block text-xs font-medium text-slate-300 mb-1">Filtrar por Campaña:</label>
          <select id="supervisorpanel-campo-1" 
            value={filtroCampana} 
            onChange={(e) => setFiltroCampana(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500"
          >
            <option value="TODAS">Todas las campañas</option>
            {campanas.map((c, idx) => (
              <option key={idx} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="supervisorpanel-campo-2" className="block text-xs font-medium text-slate-300 mb-1">Filtrar por Técnico / Asesor:</label>
          <select id="supervisorpanel-campo-2" 
            value={filtroTecnico} 
            onChange={(e) => setFiltroTecnico(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500"
          >
            <option value="TODOS">Todos los técnicos</option>
            {tecnicos.map((t, idx) => (
              <option key={idx} value={t.username}>{t.nombre} {t.paterno} ({t.username})</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="supervisorpanel-campo-3" className="block text-xs font-medium text-slate-300 mb-1">Buscar por Folio o Asunto:</label>
          <input id="supervisorpanel-campo-3" 
            type="text" 
            placeholder="Ej. TICKET-001 o impresora…" 
            value={busquedaFolio}
            onChange={(e) => setBusquedaFolio(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-4 print:*:break-inside-avoid ${embebido ? '[&>*:nth-child(1)]:hidden [&>*:nth-child(3)]:hidden' : 'lg:grid-cols-4'}`}>
        <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-400">Total Tickets Filtrados</span>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-3xl font-extrabold text-white">{totalTickets}</span>
            <span className="text-xs text-indigo-400 font-semibold">{abiertosCount} abiertos</span>
          </div>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-400">Tiempo Promedio Resolución</span>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-3xl font-extrabold text-green-400 font-mono">
              {tiempoPromedioMinutos} <span className="text-sm font-normal text-slate-400">min</span>
            </span>
            <span className="text-xs text-slate-400">({(tiempoPromedioMinutos / 60).toFixed(1)} hrs aprox)</span>
          </div>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-400">Tickets Cerrados</span>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-3xl font-extrabold text-blue-400">{cerradosCount}</span>
            <span className="text-xs text-slate-400">{totalTickets > 0 ? Math.round((cerradosCount / totalTickets) * 100) : 0}% del total</span>
          </div>
        </div>

        <div className="bg-slate-800 border border-slate-700 rounded-xl p-5 shadow-lg flex flex-col justify-between">
          <span className="text-xs font-medium text-slate-400">Satisfacción Cliente (CSAT)</span>
          <div className="flex items-baseline justify-between mt-3">
            <span className="text-3xl font-extrabold text-yellow-400">
              {promedioCSAT ?? '—'} {promedioCSAT !== null && <span className="text-lg text-slate-400">/ 5.0</span>}
            </span>
            <span className="text-xs text-slate-400">{historialEncuestasFiltrado.length} encuestas</span>
          </div>
        </div>
      </div>

      <div className="bg-slate-800 rounded-xl shadow-lg border border-slate-700 p-6 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-700 pb-3">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Auditoría de Tickets y Resultados de Encuestas
          </h2>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer print:hidden">
              <input type="checkbox" checked={soloConEncuesta} onChange={(e) => setSoloConEncuesta(e.target.checked)} className="accent-indigo-500" />
              Solo con encuesta respondida
            </label>
            <span className="text-xs text-slate-400">Mostrando {filas.length} registros</span>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-700 rounded-lg">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-700 text-slate-200 text-xs">
              <tr>
                <th className="px-4 py-3">Folio</th>
                <th className="px-4 py-3">Asunto</th>
                <th className="px-4 py-3">Campaña / Grupo</th>
                <th className="px-4 py-3">Técnico</th>
                <th className="px-4 py-3">Estatus</th>
                <th className="px-4 py-3 text-center">Calificación CSAT</th>
                <th className="px-4 py-3 text-center print:hidden">Encuesta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700">
              {filas.length === 0 ? (
                <tr>
                  <td colSpan="7" className="px-4 py-8 text-center text-slate-500 italic">
                    No se encontraron tickets con los filtros seleccionados.{soloConEncuesta ? ' Quita «Solo con encuesta respondida» para ver también los tickets sin encuesta.' : ''}
                  </td>
                </tr>
              ) : (
                filas.map((t) => {
                  const encuestaAsociada = encuestasData.historial.find(e => e.ticket_id === t.id || e.folio === t.folio);
                  const califTicket = encuestaAsociada ? (Number(encuestaAsociada.promedio) || Number(encuestaAsociada.calificacion) || 0).toFixed(1) : null;

                  return (
                    <tr key={t.id} className="hover:bg-slate-700/50 transition-colors">
                      <td className="px-4 py-3 font-mono font-bold text-indigo-300">{t.folio}</td>
                      <td className="px-4 py-3 text-white font-medium">{t.asunto}</td>
                      <td className="px-4 py-3 text-slate-300">
                        <span className="bg-slate-900 px-2 py-1 rounded text-xs border border-slate-700">{t.campana || 'N/D'}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{nombrePresentable(t.tecnico) || 'Sin asignar'}</td>
                      <td className="px-4 py-3">
                        <EtiquetaEstatus estatus={t.estatus} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        {encuestaAsociada ? (
                          <span className="font-extrabold text-yellow-400 bg-yellow-400/10 px-2.5 py-1 rounded-full border border-yellow-400/30">
                            ★ {califTicket} / 5
                          </span>
                        ) : (
                          <span className="text-slate-500 text-xs italic">Pendiente / Sin responder</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center print:hidden">
                        {encuestaAsociada ? (
                          <button
                            onClick={() => abrirEncuesta(encuestaAsociada, t)}
                            className="px-3 py-1 bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white rounded-lg text-xs font-bold transition-colors border border-indigo-500/40"
                          >
                            Ver encuesta{(encuestaAsociada.feedback_supervisor || []).length > 0 ? ' · con feedback' : ''}
                          </button>
                        ) : (
                          <span className="text-slate-600 text-xs">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {encuestaModal && (
        <div className="fixed inset-0 bg-slate-950/80 flex justify-center items-center z-50 p-4 print:hidden">
          <div role="dialog" aria-modal="true" aria-labelledby="titulo-encuesta" className="bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto text-slate-200 p-6 space-y-4 animate-fade-in">
            <EscCierra onCerrar={() => setEncuestaModal(null)} />
            <div className="flex justify-between items-center border-b border-slate-700 pb-3">
              <h3 id="titulo-encuesta" className="text-lg font-semibold text-white flex items-center gap-2 tracking-tight">
                Resultados de Encuesta - {encuestaModal.folio}
              </h3>
              <button onClick={() => setEncuestaModal(null)} aria-label="Cerrar" className="text-slate-400 hover:text-white transition-colors cursor-pointer p-1.5 -m-1.5 rounded-lg"><X size={18} strokeWidth={1.75} aria-hidden="true" /></button>
            </div>

            <div className="space-y-3 text-sm">
              <div className="bg-slate-900/60 p-3 rounded-lg border border-slate-700/60 space-y-1">
                <p><strong className="text-slate-400">Cliente:</strong> {encuestaModal.cliente_username}</p>
                <p><strong className="text-slate-400">Técnico Atendió:</strong> {encuestaModal.tecnico || 'N/D'}</p>
                <p><strong className="text-slate-400">Categoría:</strong> {encuestaModal.categoria || 'N/D'}</p>
                <p><strong className="text-slate-400">Calificación Asignada:</strong> <span className="text-yellow-400 font-bold text-base">★ {(Number(encuestaModal.promedio) || Number(encuestaModal.calificacion) || 0).toFixed(1)} de 5</span></p>
                <p><strong className="text-slate-400">Fecha de Respuesta:</strong> {new Date(encuestaModal.fecha_respuesta).toLocaleString()}</p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Comentarios o Nota del Ticket:</label>
                <div className="bg-slate-900 p-4 rounded-xl border border-slate-700 text-slate-200 italic min-h-[80px]">
                  {encuestaModal.comentarios && encuestaModal.comentarios.trim() !== '' 
                    ? `"${encuestaModal.comentarios}"` 
                    : (encuestaModal.ticketActual?.resolucion 
                        ? `"${encuestaModal.ticketActual.resolucion}"` 
                        : <span className="text-slate-500 not-italic">El cliente no dejó comentarios escritos.</span>)}
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-700 pt-3">
              <label htmlFor="feedback-supervisor" className="block text-xs font-medium text-slate-400">Feedback del supervisor sobre esta encuesta:</label>
              {(encuestaModal.feedback_supervisor || []).length > 0 && (
                <ul className="space-y-2 max-h-40 overflow-y-auto">
                  {encuestaModal.feedback_supervisor.map(f => (
                    <li key={f.id} className="bg-indigo-950/40 border border-indigo-500/30 rounded-lg p-3 text-xs">
                      <p className="text-slate-200 whitespace-pre-line">{f.feedback}</p>
                      <p className="text-slate-500 mt-1">{f.autor || 'Supervisor'}{f.created_at ? ` · ${new Date(f.created_at).toLocaleString()}` : ''}</p>
                    </li>
                  ))}
                </ul>
              )}
              <textarea
                id="feedback-supervisor"
                rows="3"
                maxLength={2000}
                value={feedbackTexto}
                onChange={(e) => setFeedbackTexto(e.target.value)}
                placeholder="Ej.: Se platicó con el técnico; se reforzará el seguimiento al cliente."
                className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 resize-none"
              />
              <div className="flex justify-end">
                <button
                  onClick={guardarFeedback}
                  disabled={!feedbackTexto.trim() || guardandoFeedback}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {guardandoFeedback ? 'Guardando…' : 'Guardar feedback'}
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-700">
              <button 
                onClick={() => setEncuestaModal(null)}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2 rounded-xl text-xs font-bold transition-colors"
              >
                Cerrar ventana
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SupervisorPanel;
