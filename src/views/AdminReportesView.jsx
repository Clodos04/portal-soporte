import React, { useState } from 'react';
import { FileSearch, FileSpreadsheet, FileText } from 'lucide-react';
import { useAvisos } from '../components/Avisos';
import { exportarCSV, imprimirComoPDF } from '../utils/exportar';
import AvisoHistorial from '../components/AvisoHistorial';
import EncabezadoImpresion from '../components/EncabezadoImpresion';
import ListaBarras from '../components/ListaBarras';
import ZonaSegura from '../components/ZonaSegura';
import CalendarioSemanas from '../components/analitica/CalendarioSemanas';
import SupervisorPanel from './SupervisorPanel';
import Encabezado from '../components/Encabezado';
import Ventana from '../components/Ventana';
import { EstadoVacio } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { parsearFechaLocal, calcularSLA, esTicketCerrado, META_SLA, semaforoCumplimiento, ESTILOS_SEMAFORO } from '../utils/sla';
import { claveFecha, formatearMinutos } from '../utils/metricas';
import { normalizarTexto, nombrePresentable, textoDeCatalogo } from '../utils/texto';
import { fechaDeTicket } from '../utils/fechas';
import { minutosPrimeraAtencion, promedioPrimeraAtencion } from '../utils/seguimiento';
import { textoPrioridad } from '../utils/prioridad';
import { resumenEncuestas } from '../utils/encuestas';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const DIA_MS = 24 * 60 * 60 * 1000;
const PERIODOS = [
  { clave: 'hoy', texto: 'Hoy' },
  { clave: 'semana', texto: 'Esta semana' },
  { clave: 'mes', texto: 'Este mes' },
  { clave: 'todo', texto: 'Todo' },
  { clave: 'rango', texto: 'Rango' }
];

const inicioDia = (f) => new Date(f.getFullYear(), f.getMonth(), f.getDate());
const finDia = (f) => new Date(f.getFullYear(), f.getMonth(), f.getDate(), 23, 59, 59, 999);
const aFecha = (texto, fin = false) => {
  if (!texto) return null;
  const [y, m, d] = texto.split('-').map(Number);
  return fin ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d);
};
const textoCorto = (f) => f.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '');
// Fechas completas para el PDF: "1–17 de diciembre de 2026" (el mes y el año no se repiten)
const FECHA_LARGA = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const rangoLargo = (d, h) => {
  try { return FECHA_LARGA.formatRange(d, h); } catch { return `${FECHA_LARGA.format(d)} – ${FECHA_LARGA.format(h)}`; }
};
const NOMBRE_PERIODO = { hoy: 'Hoy', semana: 'Esta semana', mes: 'Este mes' };

// Rango de fechas de cada periodo: semana = desde el lunes, mes = desde el día 1. null = sin límite.
function rangoDelPeriodo(periodo, desdeTexto, hastaTexto, ahora = new Date()) {
  if (periodo === 'hoy') return { desde: inicioDia(ahora), hasta: finDia(ahora) };
  if (periodo === 'semana') {
    const lunes = new Date(inicioDia(ahora).getTime() - ((ahora.getDay() + 6) % 7) * DIA_MS);
    return { desde: lunes, hasta: finDia(ahora) };
  }
  if (periodo === 'mes') return { desde: new Date(ahora.getFullYear(), ahora.getMonth(), 1), hasta: finDia(ahora) };
  if (periodo === 'rango') return { desde: aFecha(desdeTexto), hasta: aFecha(hastaTexto, true) };
  return { desde: null, hasta: null };
}

export default function AdminReportesView({ historial, categorias = [], tickets = [], campanas = [], estadisticasEncuestas = [], user, onIrACentinela }) {
  const { avisar } = useAvisos();
  const [filtroCampana, setFiltroCampana] = useState('Todas');
  const [filtroEstatus, setFiltroEstatus] = useState('Todos');
  
  const [pestana, setPestana] = useState('resumen'); // 'resumen' | 'satisfaccion'

  // Periodo del reporte: todo el resumen se calcula con los tickets creados dentro de ese periodo
  const [periodo, setPeriodo] = useState('mes');
  const [rangoDesde, setRangoDesde] = useState('');
  const [rangoHasta, setRangoHasta] = useState('');

  // Exportación a Excel con rango de fechas, categoría y subcategoría
  const [exportAbierto, setExportAbierto] = useState(false);
  const [expDesde, setExpDesde] = useState('');
  const [expHasta, setExpHasta] = useState('');
  const [expCategoria, setExpCategoria] = useState('');
  const [expSubcategoria, setExpSubcategoria] = useState('');

  // Estados para la consulta de Historial de Nodos
  const [nodoSeleccionadoHistorial, setNodoSeleccionadoHistorial] = useState('');
  const [busquedaNodoTexto, setBusquedaNodoTexto] = useState('');

  const rolUsuario = (user?.role || user?.nivel || '').toLowerCase();
  const esAdmin = rolUsuario === 'support' || rolUsuario === 'administrador' || rolUsuario === 'admin';

  // Filtros de campaña y estatus (sin periodo): sirven para el mapa de nodos y la exportación
  const ticketsSinPeriodo = tickets.filter(t => {
    const matchCampana = filtroCampana === 'Todas' || (t.campana || '').trim().toUpperCase() === filtroCampana.trim().toUpperCase();
    const matchEstatus = filtroEstatus === 'Todos' || (t.estatus || '').trim().toUpperCase() === filtroEstatus.trim().toUpperCase();
    return matchCampana && matchEstatus;
  });

  // Periodo elegido y el periodo anterior de la misma duración, para comparar
  const { desde, hasta } = rangoDelPeriodo(periodo, rangoDesde, rangoHasta);
  const dentro = (t, d, h) => {
    if (!d && !h) return true;
    const f = parsearFechaLocal(t.created_at || t.fecha);
    if (!f) return false;
    return (!d || f >= d) && (!h || f <= h);
  };
  const ticketsFiltrados = ticketsSinPeriodo.filter(t => dentro(t, desde, hasta));
  const rangoAnterior = desde && hasta ? { desde: new Date(desde.getTime() - (hasta.getTime() - desde.getTime() + 1)), hasta: new Date(desde.getTime() - 1) } : null;
  const totalAnterior = rangoAnterior ? ticketsSinPeriodo.filter(t => dentro(t, rangoAnterior.desde, rangoAnterior.hasta)).length : null;
  const variacionTotal = totalAnterior ? Math.round(((ticketsFiltrados.length - totalAnterior) / totalAnterior) * 100) : null;
  const etiquetaPeriodo = !desde && !hasta ? 'Todo el historial cargado'
    : periodo === 'hoy' ? `Hoy, ${textoCorto(desde)}`
    : `${desde ? textoCorto(desde) : 'inicio'} – ${hasta ? textoCorto(hasta) : 'hoy'}`;

  // Lo que el encabezado del PDF dice del reporte: periodo con fechas completas y filtros elegidos
  const fechasPeriodo = desde && hasta ? rangoLargo(desde, hasta)
    : desde ? `Desde el ${FECHA_LARGA.format(desde)}`
    : hasta ? `Hasta el ${FECHA_LARGA.format(hasta)}`
    : '';
  const filtrosImpresion = [
    { etiqueta: 'Periodo', valor: !fechasPeriodo ? 'Todo el historial cargado' : NOMBRE_PERIODO[periodo] ? `${NOMBRE_PERIODO[periodo]}, ${fechasPeriodo}` : fechasPeriodo },
    { etiqueta: 'Campaña', valor: filtroCampana === 'Todas' ? 'Todas las campañas' : filtroCampana },
    { etiqueta: 'Estado', valor: filtroEstatus === 'Todos' ? 'Todos los estados' : filtroEstatus === 'En Proceso' ? 'En proceso' : filtroEstatus }
  ];
  const notaImpresion = [
    fechasPeriodo && 'Las cifras cuentan los tickets creados en el periodo.',
    historial?.parcial && `Solo se incluyen los tickets activos y los cerrados de los últimos ${historial.dias} días (${historial.cargados} de ${historial.total}).`
  ].filter(Boolean).join(' ');

  // Métricas generales
  const totalTickets = ticketsFiltrados.length;
  const abiertos = ticketsFiltrados.filter(t => (t.estatus || '').toUpperCase() === 'ABIERTO').length;
  const enProceso = ticketsFiltrados.filter(t => (t.estatus || '').toUpperCase() === 'EN PROCESO').length;
  const cerrados = ticketsFiltrados.filter(t => {
    const est = (t.estatus || '').toUpperCase();
    return est === 'CERRADO' || est === 'RESUELTO';
  }).length;

  // 1. PRODUCTIVIDAD POR TÉCNICO (Normalizado)
  const productividadTecnicos = ticketsFiltrados.reduce((acc, t) => {
    const tecnicoCrudo = (t.tecnico || 'Sin asignar').trim();
    const tecnicoKey = tecnicoCrudo.toUpperCase() === 'SIN ASIGNAR' ? 'Sin Asignar' : tecnicoCrudo.toUpperCase();
    const tecnicoNombreReal = tecnicoCrudo.toUpperCase() === 'SIN ASIGNAR' ? 'Sin Asignar' : tecnicoCrudo;
    
    if (!acc[tecnicoKey]) {
      acc[tecnicoKey] = { nombre: tecnicoNombreReal, count: 0 };
    }
    acc[tecnicoKey].count += 1;
    return acc;
  }, {});

  // 2. TICKETS POR CATEGORÍA (Normalizado y limpio de duplicados por acentos)
  const porCategoria = ticketsFiltrados.reduce((acc, t) => {
    let catCruda = (t.categoria || 'Sin categoría').trim();
    let catKey = catCruda
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();

    if (catKey.includes('CENTINELA')) {
      catCruda = 'CENTINELA (PERIFÉRICO)';
      catKey = 'CENTINELA (PERIFÉRICO)';
    }

    if (!acc[catKey]) {
      acc[catKey] = { nombre: catCruda.toUpperCase(), count: 0 };
    }
    acc[catKey].count += 1;
    return acc;
  }, {});

  // 3. DISTRIBUCIÓN POR CAMPAÑA (Normalizado)
  const porCampana = ticketsFiltrados.reduce((acc, t) => {
    const campCruda = (t.campana || 'Sin campaña').trim();
    const campKey = campCruda.toUpperCase();

    if (!acc[campKey]) {
      acc[campKey] = { nombre: campCruda, count: 0 };
    }
    acc[campKey].count += 1;
    return acc;
  }, {});

  // 4. SATISFACCIÓN DEL CLIENTE
  const listaEncuestas = Array.isArray(estadisticasEncuestas) 
    ? estadisticasEncuestas 
    : (estadisticasEncuestas?.historial || []);

  // Encuestas respondidas dentro del periodo (por su fecha de respuesta)
  const encuestasPeriodo = periodo === 'todo' ? listaEncuestas : listaEncuestas.filter(e => {
    const f = parsearFechaLocal(e.fecha_respuesta || e.fecha);
    return f && (!desde || f >= desde) && (!hasta || f <= hasta);
  });
  const { promedio: promedioSatisfaccion } = resumenEncuestas(encuestasPeriodo);

  // Cumplimiento de SLA de los tickets cerrados del periodo (misma meta y colores que Inicio)
  const cerradosPeriodo = ticketsFiltrados.filter(esTicketCerrado);
  const cumplidosPeriodo = cerradosPeriodo.filter(t => calcularSLA(t, categorias).cumplido).length;
  const cumplimientoSla = cerradosPeriodo.length > 0 ? Math.round((cumplidosPeriodo / cerradosPeriodo.length) * 100) : null;
  const estiloSla = ESTILOS_SEMAFORO[semaforoCumplimiento(cumplimientoSla)];

  // Qué tan rápido se toman y cuántas regresan. Las dos se miden desde que existe el dato: las anteriores no lo tienen.
  const primeraAtencion = promedioPrimeraAtencion(ticketsFiltrados);
  const reabiertas = ticketsFiltrados.filter(t => Number(t.reaperturas) > 0).length;

  // Nodo activo a consultar (prioriza el input de texto libre si se escribió algo, de lo contrario usa el select)
  const nodoActivo = (busquedaNodoTexto.trim() !== '' ? busquedaNodoTexto.trim() : nodoSeleccionadoHistorial);

  // Historial de 90 días del equipo consultado
  const haceNoventaDias = new Date(Date.now() - 90 * DIA_MS);
  const enNoventaDias = (t) => { const f = parsearFechaLocal(t.created_at || t.fecha); return !!f && f >= haceNoventaDias; };

  const historialNodoReporte = nodoActivo
    ? tickets.filter(t => normalizarTexto(t.equipo) === normalizarTexto(nodoActivo) && enNoventaDias(t))
    : [];

  // Mapa de calor: cuántos reportes tuvo cada nodo en los últimos 90 días
  const UMBRAL_REQUISICION = 5;
  const reportesPorNodo = Object.entries(
    ticketsSinPeriodo.reduce((acc, t) => {
      const nodo = (t.equipo || '').trim();
      if (!nodo || nodo === 'Ninguno') return acc;
      if (!enNoventaDias(t)) return acc;
      acc[nodo] = (acc[nodo] || 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);
  // El color lleno empieza en el umbral de requisición: con pocos reportes el mapa no debe verse alarmante
  const maximoReportes = Math.max(UMBRAL_REQUISICION, reportesPorNodo.length ? reportesPorNodo[0][1] : 0);

  // Lista única de nodos con reportes previos
  const listaNodosConReportes = Array.from(
    new Set(tickets.map(t => t.equipo).filter(eq => eq && eq !== 'Ninguno' && eq.trim() !== ''))
  ).sort();

  // Categorías y subcategorías que aparecen en los tickets (sin duplicados por mayúsculas o acentos)
  const unicos = (valores) => {
    const mapa = new Map();
    valores.forEach(v => { const n = (v || '').trim(); if (n && !mapa.has(normalizarTexto(n))) mapa.set(normalizarTexto(n), n); });
    return [...mapa.values()].sort((a, b) => a.localeCompare(b, 'es'));
  };
  const categoriasExport = unicos(ticketsSinPeriodo.map(t => t.categoria));
  const subcategoriasExport = unicos(ticketsSinPeriodo
    .filter(t => !expCategoria || normalizarTexto(t.categoria) === normalizarTexto(expCategoria))
    .map(t => t.subcategoria));

  // Los filtros de arriba (campaña y estatus) también aplican; aquí se afina por fechas, categoría y subcategoría
  const ticketsAExportar = ticketsSinPeriodo.filter(t => {
    if (expCategoria && normalizarTexto(t.categoria) !== normalizarTexto(expCategoria)) return false;
    if (expSubcategoria && normalizarTexto(t.subcategoria) !== normalizarTexto(expSubcategoria)) return false;
    if (expDesde || expHasta) {
      const f = parsearFechaLocal(t.created_at || t.fecha);
      if (!f) return false;
      const dia = claveFecha(f);
      if (expDesde && dia < expDesde) return false;
      if (expHasta && dia > expHasta) return false;
    }
    return true;
  });

  const exportarExcel = () => {
    if (ticketsAExportar.length === 0) { avisar('No hay tickets para exportar con esos filtros.', 'info'); return; }
    exportarCSV(ticketsAExportar, [
      { titulo: 'Folio', valor: t => t.folio },
      { titulo: 'Fecha', valor: t => t.fecha },
      { titulo: 'Estatus', valor: t => t.estatus },
      { titulo: 'Prioridad', valor: textoPrioridad },
      { titulo: 'Campaña', valor: t => t.campana },
      { titulo: 'Categoría', valor: t => t.categoria },
      { titulo: 'Subcategoría', valor: t => t.subcategoria },
      { titulo: 'Equipo / Nodo', valor: t => t.equipo },
      { titulo: 'Solicitante', valor: t => t.creador },
      { titulo: 'Técnico', valor: t => t.tecnico },
      { titulo: 'Asunto', valor: t => t.asunto },
      { titulo: 'Resolución', valor: t => t.resolucion },
      { titulo: 'Creado', valor: t => t.created_at },
      { titulo: 'Cerrado / Actualizado', valor: t => t.updated_at },
      { titulo: 'Primera atención (min)', valor: t => minutosPrimeraAtencion(t) ?? '' },
      { titulo: 'Veces reabierta', valor: t => Number(t.reaperturas) || 0 }
    ], 'reporte_tickets');
    setExportAbierto(false);
  };

  // PDF de la pestaña visible: la hoja @media print de index.css deja solo .zona-impresion, en papel blanco
  const exportarPDF = () => {
    if (!imprimirComoPDF()) avisar('Este navegador no permite imprimir. Abre el portal en Chrome o Edge para guardar el PDF.', 'error');
  };

  const botonPDF = (
    <button type="button" onClick={exportarPDF} title="Abre la ventana de impresión: en «Destino» elige «Guardar como PDF»" className={BOTON_SECUNDARIO}>
      <FileText size={16} strokeWidth={1.75} aria-hidden="true" /> PDF
    </button>
  );
  const abrirExportacion = () => {
    // La exportación arranca con las fechas del periodo elegido (se pueden cambiar en la ventana)
    setExpDesde(desde ? claveFecha(desde) : '');
    setExpHasta(hasta ? claveFecha(hasta) : '');
    setExportAbierto(true);
  };

  return (
    <div className="zona-impresion space-y-6 animate-fade-in">
      {historial?.parcial && (
        <div className="print:hidden"><AvisoHistorial historial={historial} /></div>
      )}
      <div className="print:hidden">
        <Encabezado titulo="Reportes" descripcion="Cuántas solicitudes llegan, de qué son, quién las atiende y qué opinan las personas.">
          {pestana === 'resumen' && esAdmin && onIrACentinela && <button type="button" onClick={onIrACentinela} className={BOTON_SECUNDARIO}>Piezas por reemplazar</button>}
          {botonPDF}
          {pestana === 'resumen' && <button type="button" onClick={abrirExportacion} className={BOTON_PRIMARIO}><FileSpreadsheet size={16} strokeWidth={1.75} aria-hidden="true" /> Exportar a Excel</button>}
        </Encabezado>
      </div>
      <div className="flex rounded-lg border border-slate-700 bg-slate-900 p-0.5 sm:inline-flex print:hidden" role="group" aria-label="Sección de reportes">
        {[{ clave: 'resumen', texto: 'Resumen' }, { clave: 'satisfaccion', texto: 'Satisfacción' }].map(o => (
          <button
            key={o.clave}
            type="button"
            onClick={() => setPestana(o.clave)}
            aria-pressed={pestana === o.clave}
            className={`flex-1 px-4 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer ${pestana === o.clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
          >
            {o.texto}
          </button>
        ))}
      </div>

      {pestana === 'satisfaccion' ? (
        <SupervisorPanel />
      ) : (
      <>
      <EncabezadoImpresion seccion="Resumen" filtros={filtrosImpresion} nota={notaImpresion} nombreArchivo="reporte_resumen" />

      {/* PERIODO Y FILTROS (al imprimir los reemplaza el encabezado del PDF) */}
      <div className="space-y-2.5 print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex w-full sm:w-auto rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Periodo del reporte">
            {PERIODOS.map(o => (
              <button
                key={o.clave}
                type="button"
                onClick={() => setPeriodo(o.clave)}
                aria-pressed={periodo === o.clave}
                className={`flex-1 px-2 sm:px-3.5 py-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${periodo === o.clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
              >
                {o.texto}
              </button>
            ))}
          </div>
          {periodo === 'rango' && (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <input aria-label="Desde" type="date" value={rangoDesde} max={rangoHasta || undefined} onChange={(e) => setRangoDesde(e.target.value)} className={`${CAMPO} !w-auto`} />
              a
              <input aria-label="Hasta" type="date" value={rangoHasta} min={rangoDesde || undefined} onChange={(e) => setRangoHasta(e.target.value)} className={`${CAMPO} !w-auto`} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 w-full sm:w-auto sm:flex sm:ml-auto">
            <select aria-label="Filtrar por campaña" value={filtroCampana} onChange={(e) => setFiltroCampana(e.target.value)} className={`${CAMPO} sm:!w-auto sm:max-w-56`}>
              <option value="Todas">Todas las campañas</option>
              {campanas.map(c => c.nombre || c).map(nombre => <option key={nombre} value={nombre}>{nombre}</option>)}
            </select>
            <select aria-label="Filtrar por estado" value={filtroEstatus} onChange={(e) => setFiltroEstatus(e.target.value)} className={`${CAMPO} sm:!w-auto`}>
              <option value="Todos">Todos los estados</option>
              <option value="Abierto">Abierto</option>
              <option value="En Proceso">En proceso</option>
              <option value="Cerrado">Cerrado</option>
            </select>
          </div>
        </div>
        <p className="text-xs text-slate-400">
          {etiquetaPeriodo}. Cuenta las solicitudes creadas en ese periodo.
          {periodo !== 'todo' && historial && historial.parcial && ` Hay ${historial.dias} días de historial cargados.`}
        </p>
      </div>

      {/* TARJETAS DE MÉTRICAS PRINCIPALES */}
      <div className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:*:break-inside-avoid gap-4">
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium">Creadas</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{totalTickets}</p>
          {totalAnterior > 0 && totalTickets === 0 && <p className="text-xs text-slate-400 mt-1">{totalAnterior} en el periodo anterior</p>}
          {variacionTotal !== null && totalTickets > 0 && (
            <p className="text-xs text-slate-400 mt-1">{variacionTotal > 0 ? '+' : ''}{variacionTotal}% vs. periodo anterior ({totalAnterior})</p>
          )}
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />Abiertas</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{abiertos}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />En proceso</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{enProceso}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-slate-500" aria-hidden="true" />Cerradas</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{cerrados}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium">Cumplimiento de SLA</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{cumplimientoSla === null ? '—' : `${cumplimientoSla}%`}</p>
          <p className="text-xs text-slate-400 mt-1">Meta {META_SLA}% · <span className={cumplimientoSla === null ? '' : estiloSla.texto}>{estiloSla.leyenda}</span></p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium">Primera atención</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{primeraAtencion.minutos === null ? '—' : formatearMinutos(primeraAtencion.minutos)}</p>
          <p className="text-xs text-slate-400 mt-1">{primeraAtencion.minutos === null ? 'Aún no hay datos en el periodo' : `En promedio, hasta que un técnico la toma (${primeraAtencion.tickets})`}</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium">Reabiertas</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{reabiertas}</p>
          <p className="text-xs text-slate-400 mt-1">Volvieron a fallar después de cerrarse</p>
        </div>
        <div className="bg-slate-800 border border-slate-700 p-4 sm:p-5 rounded-2xl">
          <p className="text-slate-400 text-xs font-medium">Satisfacción promedio</p>
          <p className="text-3xl font-semibold text-white mt-2 tabular-nums">{promedioSatisfaccion === null ? '—' : promedioSatisfaccion.toFixed(1)}{promedioSatisfaccion !== null && <span className="text-sm font-normal text-slate-400"> de 5</span>}</p>
          <p className="text-xs text-slate-400 mt-1">{encuestasPeriodo.length} {encuestasPeriodo.length === 1 ? 'encuesta' : 'encuestas'} en el periodo</p>
        </div>
      </div>

      {/* ANALÍTICAS DETALLADAS (al imprimir, las listas salen completas: ver index.css) */}
      {totalTickets === 0 ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl px-5 py-8 text-center">
          <p className="text-sm font-medium text-slate-200">No hay solicitudes con este periodo y estos filtros</p>
          {periodo !== 'todo' && ticketsSinPeriodo.length > 0 && (
            <button type="button" onClick={() => setPeriodo('todo')} className="mt-4 px-4 py-2 rounded-lg text-sm font-medium border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer print:hidden">
              Ver todo el historial cargado ({ticketsSinPeriodo.length})
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 print:grid-cols-3 print:*:break-inside-avoid gap-4">
          <ListaBarras titulo="Por técnico" datos={Object.values(productividadTecnicos)} total={totalTickets} formatearNombre={nombrePresentable} />
          <ListaBarras titulo="Por categoría" datos={Object.values(porCategoria)} total={totalTickets} formatearNombre={textoDeCatalogo} />
          <ListaBarras titulo="Por campaña" datos={Object.values(porCampana)} total={totalTickets} />
        </div>
      )}

      <ZonaSegura nombre="Tickets creados por día">
        <CalendarioSemanas tickets={ticketsSinPeriodo} categorias={categorias} />
      </ZonaSegura>

      {/* SECCIÓN ADICIONAL: CONSULTA DE HISTORIAL DE NODOS (SELECT NATIVO) */}
      <div className="bg-slate-800 border border-slate-700 p-5 sm:p-6 rounded-2xl space-y-4 print:break-inside-avoid">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white tracking-tight">Equipos con más reportes</h2>
            <p className="text-slate-400 text-sm mt-1">
              Últimos 90 días. Con {UMBRAL_REQUISICION} o más (borde rojo) conviene revisar si hay que reemplazar algo.
              <span className="print:hidden"> Elige un equipo para ver su historial.</span>
            </p>
          </div>
          {/* celda-calor + --intensidad: al imprimir, index.css aclara un poco el lavanda para que el número se lea en papel */}
          <div className="flex items-center gap-2 text-xs text-slate-400 shrink-0" aria-hidden="true">
            Menos
            {[0.15, 0.35, 0.55, 0.8, 1].map(n => (
              <span key={n} className="celda-calor w-4 h-4 rounded" style={{ '--intensidad': n, backgroundColor: `rgba(94, 106, 210, ${n})` }} />
            ))}
            Más
          </div>
        </div>

        {reportesPorNodo.length === 0 ? (
          <p className="text-slate-500 text-sm py-6 text-center">Ningún equipo tiene reportes en los últimos 90 días con estos filtros.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 print:grid-cols-8 gap-2">
            {reportesPorNodo.slice(0, 48).map(([nodo, cantidad]) => {
              const requiereCompra = cantidad >= UMBRAL_REQUISICION;
              const intensidad = 0.15 + 0.85 * (cantidad / maximoReportes);
              return (
                <button
                  key={nodo}
                  onClick={() => { setNodoSeleccionadoHistorial(nodo); setBusquedaNodoTexto(''); document.getElementById('historial-equipo')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }}
                  title={`${nodo}: ${cantidad} reporte${cantidad === 1 ? '' : 's'}${requiereCompra ? ', conviene revisarlo' : ''}`}
                  className={`celda-calor rounded-lg px-2.5 py-2 text-left border transition-colors cursor-pointer ${requiereCompra ? 'border-red-400/60 print:border-2 print:border-red-400' : 'border-transparent hover:border-slate-500'}`}
                  style={{ '--intensidad': intensidad, backgroundColor: `rgba(94, 106, 210, ${intensidad})` }}
                >
                  <span className="block font-mono text-xs text-white truncate">{nodo}</span>
                  <span className="block text-lg font-semibold text-white leading-tight">{cantidad}</span>
                </button>
              );
            })}
          </div>
        )}
        {reportesPorNodo.length > 48 && (
          <p className="text-xs text-slate-500">Se muestran los 48 equipos con más reportes, de {reportesPorNodo.length}.</p>
        )}
      </div>

      {/* En el PDF solo sale si hay un equipo consultado (sin él, solo quedarían los controles) */}
      <div id="historial-equipo" className={`bg-slate-800 border border-slate-700 p-5 sm:p-6 rounded-2xl space-y-4 scroll-mt-20 ${nodoActivo ? '' : 'print:hidden'}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white tracking-tight">Historial de un equipo{nodoActivo && <>: <span className="font-mono">{nodoActivo.toUpperCase()}</span></>}</h2>
            <p className="text-slate-400 text-sm mt-1">{nodoActivo ? `${historialNodoReporte.length === 1 ? '1 reporte' : `${historialNodoReporte.length} reportes`} en los últimos 90 días.` : 'Escribe el nombre del equipo o elígelo arriba.'}</p>
          </div>
          <div className="w-full sm:w-60 print:hidden">
            <input
              aria-label="Nombre del equipo" type="search" list="equipos-con-reportes" placeholder="Por ejemplo, B-02" autoComplete="off"
              value={busquedaNodoTexto || nodoSeleccionadoHistorial}
              onChange={(e) => { setBusquedaNodoTexto(e.target.value); setNodoSeleccionadoHistorial(''); }}
              className={`${CAMPO} font-mono`}
            />
            <datalist id="equipos-con-reportes">{listaNodosConReportes.map(nodo => <option key={nodo} value={nodo} />)}</datalist>
          </div>
        </div>

        {nodoActivo && (historialNodoReporte.length === 0 ? (
          <EstadoVacio compacto icono={FileSearch} titulo="Este equipo no tiene reportes" descripcion="No aparece ninguna solicitud suya en los últimos 90 días." />
        ) : (
          <ul className="divide-y divide-slate-700 border-t border-slate-700 max-h-96 overflow-y-auto">
            {historialNodoReporte.map(t => (
              <li key={t.folio} className="py-3">
                <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                  <span className="font-mono text-xs text-indigo-300">#{t.folio}</span>
                  <span className="text-slate-100 font-medium">{t.asunto || textoDeCatalogo(t.subcategoria)}</span>
                  <EtiquetaEstatus estatus={t.estatus} />
                </p>
                <p className="text-xs text-slate-400 mt-1">{fechaDeTicket(t)}. Reportó {nombrePresentable(t.creador)}, atendió {nombrePresentable(t.tecnico) || 'nadie todavía'}.</p>
                {t.resolucion && <p className="text-sm text-slate-300 mt-1.5">{t.resolucion}</p>}
              </li>
            ))}
          </ul>
        ))}
      </div>

      </>
      )}

      {exportAbierto && (
        <Ventana titulo="Exportar a Excel" descripcion="Se respetan también los filtros de campaña y estado de la pantalla." onCerrar={() => setExportAbierto(false)} ancho="max-w-lg">
          <div className="space-y-5">
            {historial && historial.parcial && (
              <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3.5 py-2.5">
                Solo están cargadas las solicitudes activas y las cerradas de los últimos {historial.dias} días.
                {' '}<button type="button" onClick={historial.cargarTodo} disabled={historial.cargando} className="underline font-medium cursor-pointer">{historial.cargando ? 'Cargando…' : 'Cargar todo el historial'}</button>
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="exp-desde" className={ETIQUETA}>Creadas desde</label>
                <input id="exp-desde" type="date" value={expDesde} max={expHasta || undefined} onChange={(e) => setExpDesde(e.target.value)} className={CAMPO} />
              </div>
              <div>
                <label htmlFor="exp-hasta" className={ETIQUETA}>Hasta</label>
                <input id="exp-hasta" type="date" value={expHasta} min={expDesde || undefined} onChange={(e) => setExpHasta(e.target.value)} className={CAMPO} />
              </div>
              <div>
                <label htmlFor="exp-categoria" className={ETIQUETA}>Categoría</label>
                <select id="exp-categoria" value={expCategoria} onChange={(e) => { setExpCategoria(e.target.value); setExpSubcategoria(''); }} className={CAMPO}>
                  <option value="">Todas</option>
                  {categoriasExport.map(c => <option key={c} value={c}>{textoDeCatalogo(c)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="exp-subcategoria" className={ETIQUETA}>Subcategoría</label>
                <select id="exp-subcategoria" value={expSubcategoria} onChange={(e) => setExpSubcategoria(e.target.value)} className={CAMPO}>
                  <option value="">Todas</option>
                  {subcategoriasExport.map(c => <option key={c} value={c}>{textoDeCatalogo(c)}</option>)}
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => { setExpDesde(''); setExpHasta(''); setExpCategoria(''); setExpSubcategoria(''); }} className="text-sm text-slate-400 hover:text-white cursor-pointer">Quitar filtros</button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setExportAbierto(false)} className={BOTON_SECUNDARIO}>Cancelar</button>
                <button type="button" onClick={exportarExcel} disabled={ticketsAExportar.length === 0} className={BOTON_PRIMARIO}>Exportar {ticketsAExportar.length} {ticketsAExportar.length === 1 ? 'solicitud' : 'solicitudes'}</button>
              </div>
            </div>
          </div>
        </Ventana>
      )}
    </div>
  );
}
