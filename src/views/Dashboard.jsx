import React, { useState, useEffect, lazy, Suspense } from 'react';
import { nombrePresentable, perteneceAGrupo } from '../utils/texto';
import { EstadoVacio, Esqueleto } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { Plus, CheckCircle2, AlertOctagon, Clock } from 'lucide-react';
import { calcularSLA, META_SLA, semaforoCumplimiento, ESTILOS_SEMAFORO } from '../utils/sla';
import useContarHasta from '../hooks/useContarHasta';
import { ticketsPorDia } from '../utils/metricas';
import AvisoHistorial from '../components/AvisoHistorial';
import TarjetaCifra from '../components/TarjetaCifra';
import ZonaSegura from '../components/ZonaSegura';
import HoyPorHora from '../components/analitica/HoyPorHora';
const GraficaGrupos = lazy(() => import('../components/GraficaGrupos'));
const Sparkline = lazy(() => import('../components/analitica/Sparkline'));
const PanelAnalitica = lazy(() => import('../components/analitica/PanelAnalitica'));

// Cifra que "cuenta" hasta su valor al cargar (respeta "reducir movimiento")
function Numero({ valor, sufijo = '' }) {
  const mostrado = useContarHasta(valor);
  return <>{mostrado}{sufijo}</>;
}

function Dashboard({ historial, user, tickets = [], categorias = [], onIrASolicitudes, grupos = [], onIrANuevaSolicitud, onIrAEncuesta, onIrABuzon, estadisticasEncuestas = [], onTomarTicket, onAbrirChat }) {
  const safeTickets = Array.isArray(tickets) ? tickets : [];
  const [gruposBD, setGruposBD] = useState(Array.isArray(grupos) ? grupos : []);
  const [soloHoyGrafica, setSoloHoyGrafica] = useState(false);

  // CORREGIDO: Evita bucles infinitos de red al comparar o inicializar grupos
  useEffect(() => {
    if (Array.isArray(grupos) && grupos.length > 0) {
      setGruposBD(grupos);
    }
  }, [grupos]);

  const obtenerFechaHoyMexico = () => {
    const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
    const yyyy = ahora.getFullYear();
    const mm = String(ahora.getMonth() + 1).padStart(2, '0');
    const dd = String(ahora.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const fechaHoyMX = obtenerFechaHoyMexico();

  const esTicketDeHoy = (t) => {
    if (t.created_at) {
      const fechaCreacion = new Date(t.created_at);
      if (!isNaN(fechaCreacion.getTime())) {
        const mxDate = new Date(fechaCreacion.toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
        const yyyy = mxDate.getFullYear();
        const mm = String(mxDate.getMonth() + 1).padStart(2, '0');
        const dd = String(mxDate.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}` === fechaHoyMX;
      }
    }
    return String(t.fecha || '').slice(0, 10) === fechaHoyMX;
  };

  const rolUsuario = (user?.role || user?.nivel || '').toLowerCase();
  const esCliente = rolUsuario === 'client' || rolUsuario === 'cliente';

  if (esCliente) {
    const misTickets = safeTickets.filter(t => 
      t.creador && user?.name && t.creador.toLowerCase() === user.name.toLowerCase()
    );

    const misTicketsAbiertos = misTickets.filter(t => t.estatus !== 'Cerrado' && t.estatus !== 'CERRADO');
    const ticketsCerradosCliente = misTickets.filter(t => t.estatus === 'Cerrado' || t.estatus === 'CERRADO');
    
    const ultimoTicketCerradoPendiente = ticketsCerradosCliente.slice().reverse().find(t => {
      return !estadisticasEncuestas.some(e => 
        (t.folio && e.folio && String(e.folio).trim() === String(t.folio).trim()) || 
        (t.id && e.ticket_id && Number(e.ticket_id) === Number(t.id))
      );
    });

    const ultimoTicketGeneral = misTickets.length > 0 ? misTickets[0] : null;
    const ultimaNota = ultimoTicketGeneral && Array.isArray(ultimoTicketGeneral.notas) && ultimoTicketGeneral.notas.length > 0  
      ? ultimoTicketGeneral.notas[ultimoTicketGeneral.notas.length - 1]  
      : null;

    return (
      <div className="animate-fade-in space-y-8">
        <div className="relative overflow-hidden bg-slate-900 p-8 rounded-2xl border border-slate-700 flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="absolute -right-10 -bottom-10 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="space-y-2 relative z-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-medium">
              Centro de Asistencia Inteligente
            </div>
            <h1 className="text-2xl font-semibold text-white tracking-tight">¡Hola, {nombrePresentable(user?.name) || 'Cliente'}! </h1>
            <p className="text-slate-300 text-sm max-w-xl">Utiliza nuestro asistente guiado para reportar tus incidencias rápidamente y recibir atención especializada en tiempo real.</p>
          </div>
          <div className="relative z-10 w-full md:w-auto">
            <button onClick={onIrANuevaSolicitud} className="w-full md:w-auto px-6 py-4 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer">
              Iniciar Solicitud / Reporte
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-slate-800/95 backdrop-blur-xl rounded-2xl shadow-xl p-6 border border-slate-700/80 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-base font-semibold text-white flex items-center gap-2 tracking-tight">Mis Tickets Abiertos</h2>
                <span className="bg-indigo-500/20 text-indigo-400 px-2.5 py-1 rounded-full text-xs font-bold border border-indigo-500/30">{misTicketsAbiertos?.length || 0} activos</span>
              </div>
              {misTicketsAbiertos.length === 0 ? (
                <EstadoVacio compacto icono={CheckCircle2} titulo="No tienes solicitudes abiertas" descripcion="Todo funciona con normalidad en tus servicios." />
              ) : (
                <div className="space-y-3">
                  {misTicketsAbiertos.map(t => (
                    <div key={t.folio} className="bg-slate-900/80 p-4 rounded-xl border border-slate-700 flex justify-between items-center">
                      <div>
                        <p className="font-mono text-xs text-indigo-400 font-bold">#{t.folio}</p>
                        <p className="font-bold text-white text-sm mt-0.5">{t.asunto}</p>
                        <p className="text-xs text-slate-400 mt-1">Fecha: {t.fecha}</p>
                      </div>
                      <EtiquetaEstatus estatus={t.estatus} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="bg-slate-800/95 backdrop-blur-xl rounded-2xl shadow-xl p-6 border border-slate-700/80 flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-base font-semibold text-white flex items-center gap-2 tracking-tight">Última Actualización</h2>
              </div>
              {!ultimoTicketGeneral ? (
                <div className="text-center py-8 border border-dashed border-slate-700 rounded-xl bg-slate-900/40">
                  <p className="text-slate-400 text-sm font-medium">Aún no has registrado ningún ticket.</p>
                </div>
              ) : (
                <div className="bg-slate-900/80 p-5 rounded-xl border border-slate-700 space-y-3">
                  <div className="flex justify-between text-xs text-slate-400 border-b border-slate-800 pb-2">
                    <span className="font-bold text-indigo-300 font-mono">Folio #{ultimoTicketGeneral.folio}: {ultimoTicketGeneral.asunto}</span>
                    <span className="text-slate-500">{ultimoTicketGeneral.fecha}</span>
                  </div>
                  {ultimaNota ? (
                    <div>
                      <p className="text-xs text-indigo-400 font-semibold mb-1">Nota de {ultimaNota.autor} ({ultimaNota.fecha}):</p>
                      <p className="text-sm text-slate-200">{ultimaNota.texto}</p>
                    </div>
                  ) : ultimoTicketGeneral.resolucion ? (
                    <div>
                      <p className="text-xs text-emerald-400 font-semibold mb-1">Resolución:</p>
                      <p className="text-sm text-slate-200">{ultimoTicketGeneral.resolucion}</p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-400 italic">Tu ticket ha sido creado y está en espera de revisión por el equipo técnico.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* TARJETA DIRECTA AL BUZÓN DE SUGERENCIAS Y REPORTE DE BUGS */}
        <div className="bg-slate-900 rounded-2xl p-6 border border-slate-700 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white flex items-center gap-2 tracking-tight">
              Buzón de Sugerencias y Reporte de Errores del Portal
            </h2>
            <p className="text-xs text-slate-300">
              ¿Notaste algún fallo en la página o tienes alguna idea para mejorar el sistema? Envíanos tu comentario directo.
            </p>
          </div>
          {onIrABuzon && (
            <button
              onClick={onIrABuzon}
              className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white font-medium px-5 py-3 rounded-xl shadow-lg transition-colors text-xs cursor-pointer whitespace-nowrap"
            >
              Abrir Buzón de Feedback
            </button>
          )}
        </div>

        {ultimoTicketCerradoPendiente && (
          <div className="bg-slate-900 rounded-2xl p-6 border border-slate-700 flex flex-col sm:flex-row justify-between items-center gap-4">
            <div>
              <h2 className="text-lg font-bold text-white">¿Tienes un momento?</h2>
              <p className="text-xs text-slate-300 mt-1">Comparte tu opinión sobre la atención recibida en tu ticket cerrado <strong className="text-indigo-300">#{ultimoTicketCerradoPendiente.folio}</strong>.</p>
            </div>
            <button onClick={() => onIrAEncuesta && onIrAEncuesta(ultimoTicketCerradoPendiente)} className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-6 py-3 rounded-xl shadow-lg transition-colors text-sm cursor-pointer whitespace-nowrap">
              Contestar Encuesta TI
            </button>
          </div>
        )}
      </div>
    );
  }

  // ========================================================================
  // VISTA DE SOPORTE / ADMINISTRADORES
  // ========================================================================
  const totalAbiertas = safeTickets.filter(t => t.estatus === 'Abierto' || t.estatus === 'ABIERTO').length;
  const totalEnProceso = safeTickets.filter(t => t.estatus === 'En Proceso' || t.estatus === 'EN PROCESO').length;
  const ticketsDeHoy = safeTickets.filter(esTicketDeHoy);

  const ticketsSinAsignar = safeTickets.filter(t => 
    (t.estatus !== 'Cerrado' && t.estatus !== 'CERRADO') && 
    (!t.tecnico || t.tecnico === 'Sin Asignar')
  );

  const listaNombresGrupos = gruposBD.length > 0 ? gruposBD : [
    'BASES E INFORMES', 'CENTINELA', 'CLAVES', 'CONTROL ESTADISTICO',
    'DESARROLLO DE SOFTWARE', 'FOLIOS BIT', 'MANTENIMIENTO',
    'SOPORTE TECNICO', 'TELEFONIA, COMUNICACIONES Y REDES', 'TI'
  ];

  const baseTicketsGrafica = soloHoyGrafica ? ticketsDeHoy : safeTickets;

  const datosGrupos = listaNombresGrupos.map(nombreGrupo => {
    const cantidad = baseTicketsGrafica.filter(t => perteneceAGrupo(t, nombreGrupo)).length;
    return { nombre: nombreGrupo, tickets: cantidad };
  });

  const tendenciaCreados = ticketsPorDia(safeTickets, 7);
  const creadosSemana = tendenciaCreados.reduce((suma, d) => suma + d.creados, 0);

  // SLA real: cerrados dentro de su tiempo / (cerrados + abiertos ya vencidos)
  const estadosSla = safeTickets.map(t => calcularSLA(t, categorias));
  const slaVencidos = estadosSla.filter(e => e.nivel === 'vencido').length;
  const slaPorVencer = estadosSla.filter(e => e.nivel === 'riesgo').length;
  const cerradosEnSla = estadosSla.filter(e => e.nivel === 'cerrado' && e.cumplido).length;
  const cerradosTotal = estadosSla.filter(e => e.nivel === 'cerrado').length;
  const baseCumplimiento = cerradosTotal + slaVencidos;
  const porcentajeSla = baseCumplimiento > 0 ? Math.round((cerradosEnSla / baseCumplimiento) * 100) : null;
  const estiloSla = ESTILOS_SEMAFORO[semaforoCumplimiento(porcentajeSla)];

  const encuestasPorTecnico = (estadisticasEncuestas || []).reduce((acc, curr) => {
    if (!curr.tecnico) return acc;
    if (!acc[curr.tecnico]) acc[curr.tecnico] = { suma: 0, cantidad: 0 };
    const val = Number(curr.promedio) || Number(curr.calificacion) || 0;
    if (!val) return acc; // una encuesta sin calificación válida no cuenta como un 5
    acc[curr.tecnico].suma += val;
    acc[curr.tecnico].cantidad += 1;
    return acc;
  }, {});

  const listaTecnicosRendimiento = Object.keys(encuestasPorTecnico).map(tec => {
    const datos = encuestasPorTecnico[tec];
    const prom = datos.cantidad > 0 ? (datos.suma / datos.cantidad).toFixed(1) : '5.0';
    return { nombre: tec, promedio: isNaN(prom) ? '5.0' : prom, evaluaciones: datos.cantidad };
  }).sort((a, b) => Number(b.promedio) - Number(a.promedio) || b.evaluaciones - a.evaluaciones);

  return (
    <div className="animate-fade-in space-y-6">
      <AvisoHistorial historial={historial} />
      <div className="flex flex-wrap gap-3 justify-between items-center mb-2">
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Panel de control</h1>
        <button onClick={onIrANuevaSolicitud} className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl shadow-lg font-bold text-sm transition-colors cursor-pointer flex items-center gap-2">
          <Plus size={16} strokeWidth={2} /> Nueva solicitud
        </button>
      </div>
      
      {(slaVencidos > 0 || slaPorVencer > 0) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            onClick={() => onIrASolicitudes && onIrASolicitudes('vencidos')}
            disabled={slaVencidos === 0}
            className="flex items-center gap-4 text-left bg-red-500/10 border border-red-500/25 rounded-2xl px-5 py-4 transition-colors enabled:hover:bg-red-500/15 enabled:cursor-pointer disabled:opacity-50"
          >
            <AlertOctagon size={22} strokeWidth={1.75} className="text-red-400 shrink-0" />
            <div>
              <p className="text-2xl font-semibold text-slate-50 leading-none">{slaVencidos}</p>
              <p className="text-xs text-red-300 mt-1">{slaVencidos === 1 ? 'ticket con SLA vencido' : 'tickets con SLA vencido'}</p>
            </div>
          </button>
          <button
            onClick={() => onIrASolicitudes && onIrASolicitudes('por_vencer')}
            disabled={slaPorVencer === 0}
            className="flex items-center gap-4 text-left bg-amber-500/10 border border-amber-500/25 rounded-2xl px-5 py-4 transition-colors enabled:hover:bg-amber-500/15 enabled:cursor-pointer disabled:opacity-50"
          >
            <Clock size={22} strokeWidth={1.75} className="text-amber-400 shrink-0" />
            <div>
              <p className="text-2xl font-semibold text-slate-50 leading-none">{slaPorVencer}</p>
              <p className="text-xs text-amber-300 mt-1">{slaPorVencer === 1 ? 'ticket por vencer (más de la mitad de su tiempo)' : 'tickets por vencer (más de la mitad de su tiempo)'}</p>
            </div>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-3 bg-slate-800 border border-slate-700 rounded-2xl px-5 py-3">
          <CheckCircle2 size={18} strokeWidth={1.75} className="text-emerald-400 shrink-0" />
          <p className="text-sm text-slate-300">{ticketsSinAsignar.length === 0 ? 'Todo en orden: ningún ticket en riesgo de SLA ni sin asignar.' : 'Sin tickets en riesgo de SLA en este momento.'}</p>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <TarjetaCifra
          titulo="Solicitudes abiertas"
          valor={<Numero valor={totalAbiertas} />}
          detalle={ticketsSinAsignar.length > 0 ? `${ticketsSinAsignar.length} sin asignar` : totalAbiertas > 0 ? 'Todas con técnico' : 'Ninguna pendiente'}
          onClick={onIrASolicitudes && (() => onIrASolicitudes('activos', 'abierto'))}
          ayuda="Ver las solicitudes abiertas"
        />
        <TarjetaCifra
          titulo="En proceso"
          valor={<Numero valor={totalEnProceso} />}
          detalle={totalEnProceso > 0 ? 'Con un técnico trabajando' : 'Ninguna en curso'}
          onClick={onIrASolicitudes && (() => onIrASolicitudes('activos', 'proceso'))}
          ayuda="Ver las solicitudes en proceso"
        />
        <TarjetaCifra
          titulo="Tickets de hoy"
          valor={<Numero valor={ticketsDeHoy.length} />}
          detalle={`${creadosSemana} en los últimos 7 días`}
          extra={creadosSemana > 0 && <Suspense fallback={<span className="block h-9" />}><Sparkline datos={tendenciaCreados} clave="creados" /></Suspense>}
        />
        <TarjetaCifra
          titulo="Cumplimiento de SLA"
          valor={porcentajeSla === null ? '—' : <Numero valor={porcentajeSla} sufijo="%" />}
          detalle={<><span className={estiloSla.texto}>{estiloSla.leyenda}</span> · {historial?.parcial ? `últimos ${historial.dias} días` : 'todo el historial'}</>}
          extra={porcentajeSla !== null && (
            <>
              {/* La marca vertical es la meta: se ve cuánto falta para llegar */}
              <span className="relative block h-2 rounded-full bg-slate-700">
                <span className={`absolute inset-y-0 left-0 rounded-full ${estiloSla.barra}`} style={{ width: `${porcentajeSla}%` }} />
                <span className="absolute -inset-y-1 w-0.5 rounded bg-slate-200" style={{ left: `${META_SLA}%` }} />
              </span>
              <span className="block text-[11px] text-slate-400 text-right mt-2">Meta {META_SLA}%</span>
            </>
          )}
        />
      </div>

      {ticketsSinAsignar.length > 0 && (
      <div className="bg-slate-800 rounded-2xl shadow-xl p-6 border border-slate-700">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-base font-semibold text-white flex items-center gap-2 tracking-tight">
            Solicitudes sin asignar
          </h2>
          <span className="bg-amber-500/20 text-amber-400 px-3 py-1 rounded-full text-xs font-bold border border-amber-500/30">
            {ticketsSinAsignar.length} {ticketsSinAsignar.length === 1 ? 'pendiente' : 'pendientes'}
          </span>
        </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 max-h-72 overflow-y-auto pr-2">
            {ticketsSinAsignar.map(t => (
              <div key={t.folio} className="bg-slate-900/90 p-4 rounded-xl border border-slate-700 flex flex-col justify-between gap-3 shadow-sm hover:border-indigo-500/50 transition-colors">
                <div>
                  <div className="flex justify-between items-center text-xs text-indigo-400 font-bold mb-1">
                    <span>Folio #{t.folio}</span>
                    <span className="text-[11px] text-slate-400 font-normal">{t.fecha}</span>
                  </div>
                  <p className="font-bold text-white text-sm line-clamp-1">{t.asunto || t.subcategoria}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{nombrePresentable(t.creador) || 'Cliente'} | {t.equipo || 'Nodo General'}</p>
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => onTomarTicket(t.folio)}
                    className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-md flex items-center justify-center gap-1"
                  >
                    Tomar ticket
                  </button>
                  <button
                    type="button"
                    onClick={() => onAbrirChat(t.folio)}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-xs font-bold transition-colors cursor-pointer border border-slate-700 flex items-center gap-1"
                  >
                    Chat
                  </button>
                </div>
              </div>
            ))}
          </div>
      </div>
      )}

      <ZonaSegura nombre="Tickets por hora">
        <HoyPorHora tickets={safeTickets} diasCerrados={historial?.parcial ? historial.dias : null} />
      </ZonaSegura>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-800 rounded-2xl shadow-lg p-6 border border-slate-700">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-white tracking-tight">Tickets por grupo</h2>
              <p className="text-xs text-slate-400">{soloHoyGrafica ? 'Creados hoy' : historial?.parcial ? `Activos y cerrados de los últimos ${historial.dias} días` : 'Todo el historial'}</p>
            </div>
            <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-700">
              <button type="button" onClick={() => setSoloHoyGrafica(true)} className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${soloHoyGrafica ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                Hoy ({ticketsDeHoy.length})
              </button>
              <button type="button" onClick={() => setSoloHoyGrafica(false)} className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${!soloHoyGrafica ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                Total ({safeTickets.length})
              </button>
            </div>
          </div>

          <div className="-mx-3 max-h-80 overflow-y-auto">
            <Suspense fallback={<Esqueleto className="h-40 w-full" />}>
              <GraficaGrupos datosGrupos={datosGrupos} onSeleccionar={(grupo) => onIrASolicitudes && onIrASolicitudes('todos', '', grupo)} />
            </Suspense>
          </div>
        </div>
        
        <div className="bg-slate-800 rounded-2xl shadow-lg p-6 border border-slate-700">
          <h2 className="text-base font-semibold text-white tracking-tight">Satisfacción por técnico</h2>
          <p className="text-xs text-slate-400 mb-4">Promedio de sus encuestas, de 1 a 5.</p>
          {listaTecnicosRendimiento.length === 0 ? (
            <p className="text-slate-500 text-sm text-center py-10">Aún no hay encuestas respondidas.</p>
          ) : (
            <ul className="space-y-4 overflow-y-auto max-h-72 pr-2">
              {listaTecnicosRendimiento.map(tec => (
                <li key={tec.nombre}>
                  <div className="flex items-baseline justify-between gap-3 mb-1.5">
                    <span className="text-sm text-slate-300 truncate">{nombrePresentable(tec.nombre)}</span>
                    <span className="shrink-0 tabular-nums">
                      <strong className="text-sm font-semibold text-white">{tec.promedio}</strong>
                      <span className="text-xs text-slate-400 ml-1.5">{tec.evaluaciones} {tec.evaluaciones === 1 ? 'encuesta' : 'encuestas'}</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-900/70 overflow-hidden">
                    <div className="h-full rounded-full bg-indigo-500 animate-crecer" style={{ width: `${(Number(tec.promedio) / 5) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <Suspense fallback={<div className="grid grid-cols-1 xl:grid-cols-3 gap-4"><Esqueleto className="h-72 xl:col-span-2" /><Esqueleto className="h-72" /></div>}>
        <ZonaSegura nombre="Analítica">
          <PanelAnalitica
            tickets={safeTickets}
            categorias={categorias}
            onFiltrar={(filtro, busqueda) => onIrASolicitudes && onIrASolicitudes(filtro, busqueda)}
          />
        </ZonaSegura>
      </Suspense>
    </div>
  );
}

export default Dashboard;
