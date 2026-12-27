import React, { useState, lazy, Suspense } from 'react';
import { nombrePresentable, normalizarTexto, perteneceAGrupo, textoDeCatalogo } from '../utils/texto';
import { tipoEstatus } from '../utils/estatus';
import { esPrioritaria, pesoPrioridad } from '../utils/prioridad';
import EtiquetaPrioridad from '../components/EtiquetaPrioridad';
import { fechaDeTicket } from '../utils/fechas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '../utils/estilos';
import { EstadoVacio, Esqueleto } from '../components/Estados';
import InicioCliente from './InicioCliente';
import { Plus, CheckCircle2, AlertOctagon, Clock } from 'lucide-react';
import { calcularSLA, describirSla, parsearFechaLocal, META_SLA, semaforoCumplimiento, ESTILOS_SEMAFORO } from '../utils/sla';
import useContarHasta from '../hooks/useContarHasta';
import { claveFecha, ticketsPorDia } from '../utils/metricas';
import AvisoHistorial from '../components/AvisoHistorial';
import TarjetaCifra from '../components/TarjetaCifra';
import ZonaSegura from '../components/ZonaSegura';
import HoyPorHora from '../components/analitica/HoyPorHora';
const GraficaGrupos = lazy(() => import('../components/GraficaGrupos'));
const Sparkline = lazy(() => import('../components/analitica/Sparkline'));
const PanelAnalitica = lazy(() => import('../components/analitica/PanelAnalitica'));

const MAX_SIN_ASIGNAR = 6; // las más urgentes; el resto se ve en el listado

// Cifra que "cuenta" hasta su valor al cargar (respeta "reducir movimiento")
function Numero({ valor, sufijo = '' }) {
  const mostrado = useContarHasta(valor);
  return <>{mostrado}{sufijo}</>;
}

function Dashboard({ historial, user, tickets = [], categorias = [], onIrASolicitudes, grupos = [], onIrANuevaSolicitud, onIrAEncuesta, onIrABuzon, articulos = [], onAbrirArticulo, onIrAAyuda, estadisticasEncuestas = [], onTomarTicket, onAbrirChat, onAbrirTicket }) {
  const safeTickets = Array.isArray(tickets) ? tickets : [];
  const [soloHoyGrafica, setSoloHoyGrafica] = useState(false);

  // Las fechas ya vienen en hora de México («YYYY-MM-DD HH:mm:ss»): basta comparar el día
  const hoy = claveFecha(new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' })));
  const esTicketDeHoy = (t) => {
    const fecha = parsearFechaLocal(t.created_at || t.fecha);
    return !!fecha && claveFecha(fecha) === hoy;
  };

  const rolUsuario = (user?.role || user?.nivel || '').toLowerCase();
  const esCliente = rolUsuario === 'client' || rolUsuario === 'cliente';

  if (esCliente) {
    return (
      <InicioCliente
        user={user}
        tickets={safeTickets}
        encuestas={estadisticasEncuestas}
        onNuevaSolicitud={onIrANuevaSolicitud}
        onAbrirTicket={onAbrirTicket}
        onAbrirChat={onAbrirChat}
        onVerSolicitudes={onIrASolicitudes}
        onCalificar={onIrAEncuesta}
        onIrABuzon={onIrABuzon}
        articulos={articulos}
        onAbrirArticulo={onAbrirArticulo}
        onIrAAyuda={onIrAAyuda}
      />
    );
  }

  // ========================================================================
  // VISTA DE SOPORTE / ADMINISTRADORES
  // ========================================================================
  const totalAbiertas = safeTickets.filter(t => tipoEstatus(t.estatus) === 'abierto').length;
  const totalEnProceso = safeTickets.filter(t => tipoEstatus(t.estatus) === 'proceso').length;
  const ticketsDeHoy = safeTickets.filter(esTicketDeHoy);

  // Primero las urgentes; después, las que tienen menos tiempo antes de vencer
  const urgente = (t) => (pesoPrioridad(t) === 4 ? 0 : 1);
  const ticketsSinAsignar = safeTickets
    .filter(t => tipoEstatus(t.estatus) !== 'cerrado' && ['', 'SIN ASIGNAR'].includes(normalizarTexto(t.tecnico)))
    .map(t => ({ ticket: t, sla: calcularSLA(t, categorias) }))
    .sort((a, b) => urgente(a.ticket) - urgente(b.ticket) || a.sla.restanteMin - b.sla.restanteMin);

  const baseTicketsGrafica = soloHoyGrafica ? ticketsDeHoy : safeTickets;

  const datosGrupos = grupos.map(nombreGrupo => {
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
    const val = Number(curr.promedio) || Number(curr.calificacion) || 0;
    if (!val) return acc; // una encuesta sin calificación válida no cuenta
    if (!acc[curr.tecnico]) acc[curr.tecnico] = { suma: 0, cantidad: 0 };
    acc[curr.tecnico].suma += val;
    acc[curr.tecnico].cantidad += 1;
    return acc;
  }, {});

  const listaTecnicosRendimiento = Object.keys(encuestasPorTecnico).map(tec => {
    const datos = encuestasPorTecnico[tec];
    return { nombre: tec, promedio: (datos.suma / datos.cantidad).toFixed(1), evaluaciones: datos.cantidad };
  }).sort((a, b) => Number(b.promedio) - Number(a.promedio) || b.evaluaciones - a.evaluaciones);

  return (
    <div className="animate-fade-in space-y-6">
      <AvisoHistorial historial={historial} />
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Panel de control</h1>
        <button onClick={onIrANuevaSolicitud} className={BOTON_PRIMARIO}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" /> Nueva solicitud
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
        <section className="bg-slate-800 rounded-2xl p-5 sm:p-6 border border-slate-700">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div>
              <h2 className="text-base font-semibold text-white tracking-tight">Solicitudes sin asignar</h2>
              <p className="text-xs text-slate-400 mt-0.5">Primero las urgentes y las que vencen antes.</p>
            </div>
            <button type="button" onClick={() => onIrASolicitudes('sin_asignar')} className={`${BOTON_SECUNDARIO} !px-3 !py-2`}>
              {ticketsSinAsignar.length > MAX_SIN_ASIGNAR ? `Ver las ${ticketsSinAsignar.length}` : 'Ver en el listado'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {ticketsSinAsignar.slice(0, MAX_SIN_ASIGNAR).map(({ ticket: t, sla }) => {
              const tiempo = describirSla(sla);
              return (
                <article key={t.folio} className="bg-slate-900/60 p-4 rounded-xl border border-slate-700 flex flex-col gap-3">
                  <button type="button" onClick={() => onAbrirTicket(t)} className="group text-left min-w-0 cursor-pointer">
                    <span className="flex justify-between items-center gap-2 text-xs">
                      <span className="flex items-center gap-2.5"><span className="font-mono text-indigo-300">#{t.folio}</span>{esPrioritaria(t) && <EtiquetaPrioridad ticket={t} />}</span>
                      <span className={`flex items-center gap-1.5 ${tiempo.texto}`}><span className={`w-1.5 h-1.5 rounded-full ${tiempo.punto}`} />{tiempo.mensaje}</span>
                    </span>
                    <span className="block font-medium text-white text-sm truncate mt-2 group-hover:text-indigo-300 transition-colors">{t.asunto || textoDeCatalogo(t.subcategoria)}</span>
                    <span className="block text-xs text-slate-400 mt-1 truncate">
                      {[nombrePresentable(t.creador), t.equipo && t.equipo !== 'Ninguno' ? t.equipo : null, fechaDeTicket(t, { hora: true })].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 mt-auto">
                    <button type="button" onClick={() => onTomarTicket(t.folio)} className={`${BOTON_PRIMARIO} flex-1 !py-2`}>Tomar ticket</button>
                    <button type="button" onClick={() => onAbrirChat(t.folio)} className={`${BOTON_SECUNDARIO} !px-3 !py-2`}>Chat</button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <ZonaSegura nombre="Tickets por hora">
        <HoyPorHora tickets={safeTickets} diasCerrados={historial?.parcial ? historial.dias : null} />
      </ZonaSegura>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-800 rounded-2xl p-5 sm:p-6 border border-slate-700">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-4">
            <div>
              <h2 className="text-base font-semibold text-white tracking-tight">Tickets por grupo</h2>
              <p className="text-xs text-slate-400">{soloHoyGrafica ? 'Creados hoy' : historial?.parcial ? `Activos y cerrados de los últimos ${historial.dias} días` : 'Todo el historial'}</p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Periodo">
              <button type="button" onClick={() => setSoloHoyGrafica(true)} className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${soloHoyGrafica ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}>
                Hoy ({ticketsDeHoy.length})
              </button>
              <button type="button" onClick={() => setSoloHoyGrafica(false)} className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${!soloHoyGrafica ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}>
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
        
        <div className="bg-slate-800 rounded-2xl p-5 sm:p-6 border border-slate-700">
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
