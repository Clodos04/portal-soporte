import React, { useState, useEffect, useMemo } from 'react';
import { ArrowDown, ArrowUp, Columns3, Copy, Download, Inbox, List, ListFilter, Plus, Search, SlidersHorizontal, Star, Trash2, X } from 'lucide-react';
import { nombrePresentable, normalizarTexto, perteneceAGrupo, listaDeGrupos, textoDeCatalogo } from '../utils/texto';
import { fechaDeTicket } from '../utils/fechas';
import { calcularSLA, describirSla, esTicketCerrado, parsearFechaLocal } from '../utils/sla';
import { NOMBRE_FILTRO, tipoEstatus } from '../utils/estatus';
import { exportarCSV } from '../utils/exportar';
import { PRIORIDADES, esPrioritaria, pesoPrioridad, textoPrioridad } from '../utils/prioridad';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, BOTON_ICONO, BOTON_ICONO_PELIGRO } from '../utils/estilos';
import usePantallaChica from '../hooks/usePantallaChica';
import { useAvisos } from '../components/Avisos';
import AvisoHistorial from '../components/AvisoHistorial';
import Encabezado from '../components/Encabezado';
import { EstadoVacio } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import EtiquetaPrioridad from '../components/EtiquetaPrioridad';
import TableroTickets from '../components/TableroTickets';
import VistasGuardadas from '../components/VistasGuardadas';

const LOTE_FILAS = 50;
const ORDEN_ESTATUS = { abierto: 0, proceso: 1, otro: 2, cerrado: 3 };
const BOTON_BARRA = 'inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition-colors cursor-pointer';
const BOTON_BARRA_NORMAL = `${BOTON_BARRA} bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700`;
const BOTON_BARRA_ACTIVO = `${BOTON_BARRA} bg-indigo-600/20 text-indigo-300 border-indigo-500/40`;
const FILTRO_COLUMNA = 'bg-slate-900 border border-slate-700 text-slate-200 text-xs font-normal rounded-md px-2 py-1.5 outline-none focus:border-indigo-500';

const estaSinAsignar = (t) => ['', 'SIN ASIGNAR', 'PENDIENTE', 'NINGUNO', '—'].includes(normalizarTexto(t.tecnico));

// Lo que se lee en cada celda de las columnas que elige el usuario
const textoCelda = (ticket, columna) => {
  const valor = ticket[columna];
  if (columna === 'fecha') return fechaDeTicket(ticket, { hora: true });
  if (columna === 'tecnico') return estaSinAsignar(ticket) ? 'Sin asignar' : nombrePresentable(valor);
  if (columna === 'creador') return nombrePresentable(valor);
  if (columna === 'prioridad') return textoPrioridad(ticket);
  if (['grupo', 'categoria', 'subcategoria', 'elemento'].includes(columna)) return textoDeCatalogo(valor);
  return valor;
};

function Pestana({ activa, texto, cantidad, tono = 'text-slate-300', titulo, onClick }) {
  return (
    <button
      type="button" onClick={onClick} aria-pressed={activa} title={titulo}
      className={`shrink-0 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors cursor-pointer flex items-center gap-2 ${activa ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-700/60'}`}
    >
      {texto}
      <span className={`text-xs tabular-nums ${activa ? 'text-white opacity-80' : cantidad > 0 ? tono : 'text-slate-500'}`}>{cantidad}</span>
    </button>
  );
}

function OpcionVista({ activa, icono: Icono, texto, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={activa}
      className={`px-3 py-1.5 rounded-md text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${activa ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
      <Icono size={15} strokeWidth={1.75} aria-hidden="true" /> {texto}
    </button>
  );
}

function EtiquetaSla({ ticket, categorias }) {
  const sla = describirSla(calcularSLA(ticket, categorias));
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border whitespace-nowrap ${sla.caja}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${sla.punto}`} />{sla.mensaje}
    </span>
  );
}

function SolicitudesView({
  historial,
  tickets = [],
  categorias = [],
  activeColumns = [],
  columnLabels = {},
  user,
  onOpenCustomizer,
  onNuevaSolicitud,
  onEditarTicket,
  onAbrirChat,
  onIrAEncuestaSpecific,
  filtroInicial,
  usuarios = [],
  grupos = [],
  foliosNuevos,
  onCambiarEstatus,
  onRecargar = () => {},
  onFiltroConsumido,
  estadisticasEncuestas = []
}) {
  const { avisar, confirmar } = useAvisos();
  const enCelular = usePantallaChica();
  // El panel de inicio puede mandar un filtro (texto) o un filtro con búsqueda ({ filtro, busqueda })
  const inicial = typeof filtroInicial === 'object' && filtroInicial ? filtroInicial : { filtro: filtroInicial, busqueda: '', grupo: '' };
  const [busqueda, setBusqueda] = useState(inicial.busqueda || '');
  const [grupo, setGrupo] = useState(inicial.grupo || '');
  const [vista, setVista] = useState('lista');
  const [filtroEstatus, setFiltroEstatus] = useState(inicial.filtro || 'activos');
  // Dentro de «Mis tickets» y «Mis grupos»: ver los abiertos/en proceso, los cerrados o todos
  const [subEstado, setSubEstado] = useState('activos');
  const [, setTick] = useState(0);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [filtrosCol, setFiltrosCol] = useState({});
  const [orden, setOrden] = useState(null); // { columna, descendente }; null = las más nuevas primero
  const [seleccion, setSeleccion] = useState(() => new Set());
  const [limiteFilas, setLimiteFilas] = useState(LOTE_FILAS);
  const [masivo, setMasivo] = useState({ grupo: '', tecnico: '', prioridad: '', estatus: '' });
  const [enviando, setEnviando] = useState(false);

  // El filtro que llegó desde el panel de inicio se usa una sola vez
  useEffect(() => { if (filtroInicial && onFiltroConsumido) onFiltroConsumido(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Actualizar el semáforo de SLA cada minuto automáticamente
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 60000);
    return () => clearInterval(interval);
  }, []);

  const rolUsuario = (user?.role || user?.nivel || '').toLowerCase();
  const esCliente = rolUsuario === 'client' || rolUsuario === 'cliente';
  const esAdmin = !esCliente;

  const ticketsBase = esCliente ? tickets.filter(t => t.creador && user?.name && normalizarTexto(t.creador) === normalizarTexto(user.name)) : tickets;

  // Es mío si el técnico es mi nombre (con o sin segundo apellido) o mi usuario
  const miNombre = normalizarTexto(user?.name);
  const miUsuario = normalizarTexto(user?.username);
  const esMiTicket = (t) => {
    const asignado = normalizarTexto(t.tecnico);
    return !!asignado && ((!!miNombre && (asignado === miNombre || asignado.startsWith(`${miNombre} `))) || asignado === miUsuario);
  };
  const misGrupos = listaDeGrupos(user?.gruposAsignados);
  const esDeMisGrupos = (t) => misGrupos.some(g => perteneceAGrupo(t, g));
  const nivelSLA = (t) => calcularSLA(t, categorias).nivel;

  const abiertos = ticketsBase.filter(t => !esTicketCerrado(t));
  const contar = (condicion) => abiertos.filter(condicion).length;
  const pestanas = [
    { clave: 'activos', cantidad: abiertos.length },
    ...(esAdmin ? [
      { clave: 'sin_asignar', cantidad: contar(estaSinAsignar), tono: 'text-amber-400' },
      { clave: 'mios', cantidad: contar(esMiTicket), tono: 'text-indigo-300', titulo: 'Donde tú eres el técnico' },
      ...(misGrupos.length > 0 ? [{ clave: 'mis_grupos', cantidad: contar(esDeMisGrupos), tono: 'text-indigo-300', titulo: misGrupos.map(textoDeCatalogo).join(', ') }] : []),
      { clave: 'vencidos', cantidad: contar(t => nivelSLA(t) === 'vencido'), tono: 'text-red-400' },
      { clave: 'por_vencer', cantidad: contar(t => nivelSLA(t) === 'riesgo'), tono: 'text-amber-400' }
    ] : []),
    { clave: 'cerrados', cantidad: ticketsBase.length - abiertos.length },
    { clave: 'todos', cantidad: ticketsBase.length }
  ];

  const conSubEstado = filtroEstatus === 'mios' || filtroEstatus === 'mis_grupos';
  const enPestana = conSubEstado ? ticketsBase.filter(filtroEstatus === 'mios' ? esMiTicket : esDeMisGrupos) : [];
  const cerradosEnPestana = enPestana.filter(esTicketCerrado).length;
  const conteoSub = { activos: enPestana.length - cerradosEnPestana, cerrados: cerradosEnPestana, todos: enPestana.length };

  const hayFiltrosCol = Object.values(filtrosCol).some(Boolean);
  const hayFiltros = !!busqueda || !!grupo || hayFiltrosCol;
  const cambiarFiltroCol = (clave, valor) => setFiltrosCol(prev => ({ ...prev, [clave]: valor }));
  const limpiarFiltros = () => { setFiltrosCol({}); setBusqueda(''); setGrupo(''); };

  const coincideBusqueda = (t) => {
    if (grupo && !perteneceAGrupo(t, grupo)) return false;
    for (const [clave, valor] of Object.entries(filtrosCol)) {
      // Se busca en el dato guardado y en lo que se lee en pantalla («22 dic» o «2026-12-22»)
      if (valor && !normalizarTexto(`${t[clave] ?? ''} ${textoCelda(t, clave) ?? ''}`).includes(normalizarTexto(valor))) return false;
    }
    const query = normalizarTexto(busqueda).replace(/^#/, '');
    if (!query) return true;
    return [t.folio, t.asunto, t.creador, t.estatus, t.equipo, t.campana, t.categoria, t.grupo, t.subcategoria, t.tecnico]
      .some(campo => campo && normalizarTexto(campo).includes(query));
  };

  const pasaPestana = (t) => {
    const cerrado = esTicketCerrado(t);
    const pasaSubEstado = cerrado ? subEstado !== 'activos' : subEstado !== 'cerrados';
    switch (filtroEstatus) {
      case 'activos': return !cerrado;
      case 'cerrados': return cerrado;
      case 'sin_asignar': return !cerrado && estaSinAsignar(t);
      case 'mios': return pasaSubEstado && esMiTicket(t);
      case 'mis_grupos': return pasaSubEstado && esDeMisGrupos(t);
      case 'vencidos': return nivelSLA(t) === 'vencido';
      case 'por_vencer': return nivelSLA(t) === 'riesgo';
      default: return true; // 'todos': útil cuando se llega desde una gráfica
    }
  };

  const valorOrden = (t, columna) => {
    if (columna === 'estatus') return ORDEN_ESTATUS[tipoEstatus(t.estatus)];
    // Primero el que menos tiempo tiene; los cerrados van al final
    if (columna === 'sla') return esTicketCerrado(t) ? Number.MAX_SAFE_INTEGER : calcularSLA(t, categorias).restanteMin;
    if (columna === 'prioridad') return -pesoPrioridad(t); // el primer clic pone arriba lo más urgente
    if (columna === 'fecha' || columna === 'folio') return parsearFechaLocal(t.created_at || t.fecha)?.getTime() || 0;
    return normalizarTexto(textoCelda(t, columna));
  };
  const ordenar = (lista) => {
    if (!orden) return lista;
    const signo = orden.descendente ? -1 : 1;
    return lista.map(t => [valorOrden(t, orden.columna), t])
      .sort(([a], [b]) => signo * (typeof a === 'number' ? a - b : a.localeCompare(b, 'es', { numeric: true })))
      .map(([, t]) => t);
  };
  // Primer clic ordena, el segundo invierte y el tercero vuelve al orden normal
  const alternarOrden = (columna) => setOrden(prev => (prev?.columna !== columna ? { columna, descendente: false } : prev.descendente ? null : { columna, descendente: true }));

  const ticketsFiltrados = ordenar(ticketsBase.filter(t => pasaPestana(t) && coincideBusqueda(t)));
  const ticketsTablero = vista === 'tablero' ? ticketsBase.filter(coincideBusqueda) : [];

  // Cada filtro nuevo vuelve a mostrar solo el primer lote; así la tabla no pinta cientos de filas de golpe
  useEffect(() => { setLimiteFilas(LOTE_FILAS); }, [busqueda, grupo, filtroEstatus, subEstado, filtrosCol]);
  const filasVisibles = ticketsFiltrados.length > limiteFilas ? ticketsFiltrados.slice(0, limiteFilas) : ticketsFiltrados;

  // Folios e ids ya calificados, para no recorrer toda la lista de encuestas por cada fila
  const encuestados = useMemo(() => {
    const folios = new Set(), ids = new Set();
    estadisticasEncuestas.forEach(e => {
      if (e.folio) folios.add(String(e.folio).trim());
      if (e.ticket_id) ids.add(Number(e.ticket_id));
    });
    return { folios, ids };
  }, [estadisticasEncuestas]);
  const yaCalificado = (t) => (!!t.folio && encuestados.folios.has(String(t.folio).trim())) || (!!t.id && encuestados.ids.has(Number(t.id)));

  const folioClave = (t) => String(t.folio);
  const alternarSeleccion = (t) => setSeleccion(prev => {
    const nuevo = new Set(prev);
    if (nuevo.has(folioClave(t))) nuevo.delete(folioClave(t)); else nuevo.add(folioClave(t));
    return nuevo;
  });
  const todosMarcados = ticketsFiltrados.length > 0 && ticketsFiltrados.every(t => seleccion.has(folioClave(t)));
  const alternarTodos = () => setSeleccion(prev => {
    const nuevo = new Set(prev);
    ticketsFiltrados.forEach(t => { if (todosMarcados) nuevo.delete(folioClave(t)); else nuevo.add(folioClave(t)); });
    return nuevo;
  });

  const tecnicos = usuarios
    .filter(u => String(u.nivel || '').toUpperCase().includes('ADMIN') && String(u.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO')
    .map(u => `${u.nombre || ''} ${u.paterno || ''}`.trim())
    .filter(Boolean);
  const nombresGrupos = grupos.map(g => (typeof g === 'string' ? g : g?.nombre)).filter(Boolean);

  const pedirAlServidor = async (url, opciones) => {
    const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opciones })
      .catch(() => { throw new Error('No hay conexión con el servidor. Intenta de nuevo.'); });
    const datos = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(datos.error || 'No se pudo completar la acción.');
    return datos;
  };

  const aplicarMasivo = async () => {
    const cambios = Object.fromEntries(Object.entries(masivo).filter(([, v]) => v));
    if (Object.keys(cambios).length === 0) { avisar('Elige qué cambiar: grupo, técnico, prioridad o estado.', 'info'); return; }
    const folios = [...seleccion];
    const detalle = cambios.estatus === 'Cerrado' ? ' Quedarán cerradas sin explicar cómo se resolvieron.' : '';
    if (!(await confirmar(`Se actualizarán ${folios.length} solicitudes.${detalle} ¿Continuar?`, { textoConfirmar: 'Aplicar', peligro: false }))) return;
    setEnviando(true);
    try {
      const datos = await pedirAlServidor('/api/tickets/masivo', { method: 'POST', body: JSON.stringify({ folios, ...cambios }) });
      avisar(`${datos.actualizados.length} solicitudes actualizadas.`, 'exito');
      setSeleccion(new Set());
      setMasivo({ grupo: '', tecnico: '', prioridad: '', estatus: '' });
      onRecargar();
    } catch (e) { avisar(e.message, 'error'); } finally { setEnviando(false); }
  };

  const copiarTicket = async (ticket) => {
    if (!(await confirmar(`Se creará una solicitud nueva y abierta con los mismos datos del folio #${ticket.folio}.`, { textoConfirmar: 'Duplicar', peligro: false }))) return;
    try {
      const datos = await pedirAlServidor(`/api/tickets/${encodeURIComponent(ticket.folio)}/copiar`, { method: 'POST', body: JSON.stringify({ copias: 1 }) });
      avisar(`Se creó la solicitud #${datos.folios[0]}.`, 'exito');
      onRecargar();
    } catch (e) { avisar(e.message, 'error'); }
  };

  const eliminarTicket = async (ticket) => {
    if (!(await confirmar(`¿Eliminar el folio #${ticket.folio}? No se puede deshacer; quedará registrado en la auditoría.`))) return;
    try {
      await pedirAlServidor(`/api/tickets/${encodeURIComponent(ticket.folio)}`, { method: 'DELETE' });
      setSeleccion(prev => { const nuevo = new Set(prev); nuevo.delete(folioClave(ticket)); return nuevo; });
      avisar(`Folio #${ticket.folio} eliminado.`, 'exito');
      onRecargar();
    } catch (e) { avisar(e.message, 'error'); }
  };

  const exportarListado = () => {
    if (ticketsFiltrados.length === 0) { avisar('No hay solicitudes para exportar con el filtro actual.', 'info'); return; }
    const textoNivel = { ok: 'En tiempo', riesgo: 'Por vencer', vencido: 'Vencido', sin_fecha: '—' };
    exportarCSV(ticketsFiltrados, [
      { titulo: 'Folio', valor: t => t.folio },
      { titulo: 'Fecha', valor: t => t.fecha },
      { titulo: 'Estatus', valor: t => t.estatus },
      { titulo: 'Prioridad', valor: textoPrioridad },
      { titulo: 'Solicitante', valor: t => t.creador },
      { titulo: 'Técnico', valor: t => t.tecnico },
      { titulo: 'Campaña', valor: t => t.campana },
      { titulo: 'Categoría', valor: t => t.categoria },
      { titulo: 'Subcategoría', valor: t => t.subcategoria },
      { titulo: 'Equipo / Nodo', valor: t => t.equipo },
      { titulo: 'Asunto', valor: t => t.asunto },
      { titulo: 'SLA (horas)', valor: t => calcularSLA(t, categorias).limiteMin / 60 },
      { titulo: 'Estado SLA', valor: t => {
        const sla = calcularSLA(t, categorias);
        return sla.nivel === 'cerrado' ? (sla.cumplido ? 'Resuelto en SLA' : 'Resuelto fuera de SLA') : textoNivel[sla.nivel];
      } },
      { titulo: 'Tiempo transcurrido (min)', valor: t => calcularSLA(t, categorias).transcurridoMin }
    ], 'solicitudes');
  };

  // Botones que van junto al folio, en la tabla y en las tarjetas
  const accionesPrincipales = (ticket) => (
    <>
      <button type="button" onClick={() => onEditarTicket(ticket)}
        className="px-3 py-1.5 bg-indigo-600/20 text-indigo-300 hover:bg-indigo-600 hover:text-white rounded-lg font-medium text-xs transition-colors border border-indigo-500/30 cursor-pointer">
        {esCliente ? 'Ver' : 'Gestionar'}
      </button>
      {!esTicketCerrado(ticket) && onAbrirChat && (
        <button type="button" onClick={() => onAbrirChat(ticket.folio)}
          className="px-3 py-1.5 bg-emerald-600/15 text-emerald-400 hover:bg-emerald-600 hover:text-white rounded-lg font-medium text-xs transition-colors border border-emerald-500/30 cursor-pointer">
          Chat
        </button>
      )}
      {esCliente && esTicketCerrado(ticket) && (yaCalificado(ticket) ? (
        <span className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs text-slate-400"><Star size={13} strokeWidth={2} className="text-amber-400" aria-hidden="true" /> Calificada</span>
      ) : (
        <button type="button" onClick={() => onIrAEncuestaSpecific(ticket)}
          className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition-colors cursor-pointer">
          Calificar
        </button>
      ))}
    </>
  );
  const accionesAdmin = (ticket) => (
    <>
      <button type="button" onClick={() => copiarTicket(ticket)} title="Duplicar solicitud" aria-label={`Duplicar el folio ${ticket.folio}`} className={BOTON_ICONO}><Copy size={15} strokeWidth={1.75} /></button>
      <button type="button" onClick={() => eliminarTicket(ticket)} title="Eliminar solicitud" aria-label={`Eliminar el folio ${ticket.folio}`} className={BOTON_ICONO_PELIGRO}><Trash2 size={15} strokeWidth={1.75} /></button>
    </>
  );
  const claseFila = (ticket) => `${seleccion.has(folioClave(ticket)) ? 'bg-indigo-500/10' : ''} ${foliosNuevos?.has(folioClave(ticket)) ? 'animate-resaltar' : ''}`;

  const columnaOrdenable = (columna, texto) => {
    const activa = orden?.columna === columna;
    const Flecha = orden?.descendente ? ArrowDown : ArrowUp;
    return (
      <th key={columna} scope="col" className="px-3 py-1" aria-sort={activa ? (orden.descendente ? 'descending' : 'ascending') : 'none'}>
        <button type="button" onClick={() => alternarOrden(columna)} title={`Ordenar por ${texto.toLowerCase()}`}
          className={`group inline-flex items-center gap-1 py-2 px-1 font-medium cursor-pointer transition-colors ${activa ? 'text-indigo-300' : 'hover:text-white'}`}>
          {texto}
          <Flecha size={12} strokeWidth={2.25} aria-hidden="true" className={activa ? '' : 'opacity-0 group-hover:opacity-60'} />
        </button>
      </th>
    );
  };

  const vacio = (
    <EstadoVacio
      icono={Inbox}
      titulo="No hay solicitudes en esta vista"
      descripcion={hayFiltros ? 'Prueba con otra búsqueda o quita los filtros.' : 'Cuando se registre una solicitud aparecerá aquí.'}
      accion={hayFiltros ? 'Quitar filtros' : (esCliente ? 'Crear solicitud' : undefined)}
      onAccion={hayFiltros ? limpiarFiltros : onNuevaSolicitud}
    />
  );

  return (
    <div className="animate-fade-in max-w-7xl mx-auto space-y-5 text-slate-200">
      <AvisoHistorial historial={historial} />
      <Encabezado
        titulo={esCliente ? 'Mis solicitudes' : 'Solicitudes'}
        descripcion={esCliente ? 'Sigue el avance de lo que has reportado y habla con el técnico por chat.' : 'Atiende, asigna y da seguimiento a los tickets.'}
      >
        {esAdmin && <button type="button" onClick={exportarListado} className={BOTON_SECUNDARIO}><Download size={16} strokeWidth={1.75} aria-hidden="true" /> Exportar</button>}
        <button type="button" onClick={onNuevaSolicitud} className={BOTON_PRIMARIO}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Nueva solicitud</button>
      </Encabezado>

      <div className="bg-slate-800 rounded-2xl border border-slate-700 p-4 sm:p-5 space-y-4">
        {vista === 'lista' && (
          <div className="flex items-center gap-1 overflow-x-auto sm:flex-wrap -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 sm:pb-0 [scrollbar-width:none]" role="group" aria-label="Filtrar por estado">
            {pestanas.map(p => <Pestana key={p.clave} activa={filtroEstatus === p.clave} texto={NOMBRE_FILTRO[p.clave]} cantidad={p.cantidad} tono={p.tono} titulo={p.titulo} onClick={() => setFiltroEstatus(p.clave)} />)}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 basis-full sm:basis-64 min-w-0">
            <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true" />
            <input
              type="text" aria-label="Buscar solicitudes" autoComplete="off"
              placeholder={esCliente ? 'Buscar por folio, asunto o equipo…' : 'Buscar por folio, asunto, equipo, campaña o persona…'}
              value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
              className="w-full pl-9 pr-9 py-2 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 placeholder-slate-500 text-sm outline-none focus:border-indigo-500 transition-colors"
            />
            {busqueda && (
              <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar la búsqueda" className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-white cursor-pointer"><X size={15} strokeWidth={1.75} /></button>
            )}
          </div>
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Tipo de vista">
            <OpcionVista activa={vista === 'lista'} icono={List} texto="Lista" onClick={() => setVista('lista')} />
            <OpcionVista activa={vista === 'tablero'} icono={Columns3} texto="Tablero" onClick={() => setVista('tablero')} />
          </div>
          <VistasGuardadas
            usuario={user?.username}
            actual={{ filtroEstatus, busqueda, vista }}
            onAplicar={(v) => { setGrupo(''); setFiltroEstatus(v.filtroEstatus || 'activos'); setBusqueda(v.busqueda || ''); setVista(v.vista || 'lista'); }}
          />
          {vista === 'lista' && !enCelular && (
            <>
              <button type="button" onClick={() => setMostrarFiltros(v => !v)} aria-pressed={mostrarFiltros} className={mostrarFiltros || hayFiltrosCol ? BOTON_BARRA_ACTIVO : BOTON_BARRA_NORMAL}>
                <ListFilter size={15} strokeWidth={1.75} aria-hidden="true" /> Filtros
              </button>
              <button type="button" onClick={onOpenCustomizer} className={BOTON_BARRA_NORMAL}><SlidersHorizontal size={15} strokeWidth={1.75} aria-hidden="true" /> Columnas</button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
          {vista === 'lista' && conSubEstado && (
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Estado de los tickets">
              {[['activos', 'Sin cerrar'], ['cerrados', 'Cerradas'], ['todos', 'Todas']].map(([clave, texto]) => (
                <button key={clave} type="button" onClick={() => setSubEstado(clave)} aria-pressed={subEstado === clave}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${subEstado === clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
                  {texto} <span className="tabular-nums text-slate-300">{conteoSub[clave]}</span>
                </button>
              ))}
            </div>
          )}
          <span aria-live="polite">{(() => { const n = vista === 'tablero' ? ticketsTablero.length : ticketsFiltrados.length; return n === 1 ? '1 solicitud' : `${n} solicitudes`; })()}</span>
          {grupo && (
            <span className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-indigo-600/20 text-indigo-300">
              Grupo: {textoDeCatalogo(grupo)}
              <button type="button" onClick={() => setGrupo('')} aria-label="Quitar el filtro de grupo" className="p-1 hover:text-white cursor-pointer"><X size={12} strokeWidth={2.25} /></button>
            </span>
          )}
          {hayFiltros && <button type="button" onClick={limpiarFiltros} className="font-medium text-indigo-300 hover:text-white cursor-pointer">Quitar filtros</button>}
        </div>

        {vista === 'tablero' && (
          <TableroTickets
            tickets={ticketsTablero}
            categorias={categorias}
            puedeMover={esAdmin && !!onCambiarEstatus}
            onAbrir={onEditarTicket}
            onMover={onCambiarEstatus}
            foliosNuevos={foliosNuevos}
            mostrarSla={esAdmin}
          />
        )}

        {esAdmin && vista === 'lista' && seleccion.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-indigo-500/10 border border-indigo-500/30 rounded-xl px-4 py-3 animate-entrada">
            <span className="text-sm font-medium text-white mr-1">{seleccion.size === 1 ? '1 elegida' : `${seleccion.size} elegidas`}</span>
            <select value={masivo.grupo} onChange={(e) => setMasivo(m => ({ ...m, grupo: e.target.value }))} aria-label="Asignar a grupo" className={`${FILTRO_COLUMNA} !py-2`}>
              <option value="">Grupo: sin cambio</option>
              {nombresGrupos.map(g => <option key={g} value={g}>{textoDeCatalogo(g)}</option>)}
            </select>
            <select value={masivo.tecnico} onChange={(e) => setMasivo(m => ({ ...m, tecnico: e.target.value }))} aria-label="Asignar a técnico" className={`${FILTRO_COLUMNA} !py-2`}>
              <option value="">Técnico: sin cambio</option>
              {tecnicos.map(t => <option key={t} value={t}>{nombrePresentable(t)}</option>)}
            </select>
            <select value={masivo.prioridad} onChange={(e) => setMasivo(m => ({ ...m, prioridad: e.target.value }))} aria-label="Cambiar prioridad" className={`${FILTRO_COLUMNA} !py-2`}>
              <option value="">Prioridad: sin cambio</option>
              {PRIORIDADES.map(p => <option key={p.clave} value={p.clave}>{p.texto}</option>)}
            </select>
            <select value={masivo.estatus} onChange={(e) => setMasivo(m => ({ ...m, estatus: e.target.value }))} aria-label="Cambiar estado" className={`${FILTRO_COLUMNA} !py-2`}>
              <option value="">Estado: sin cambio</option>
              <option value="Abierto">Abierto</option>
              <option value="En Proceso">En proceso</option>
              <option value="Cerrado">Cerrado</option>
            </select>
            <button type="button" onClick={aplicarMasivo} disabled={enviando} className={`${BOTON_PRIMARIO} !px-3 !py-2 !text-xs`}>{enviando ? 'Aplicando…' : 'Aplicar'}</button>
            <button type="button" onClick={() => setSeleccion(new Set())} className="sm:ml-auto px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer flex items-center gap-1.5">
              <X size={14} strokeWidth={1.75} aria-hidden="true" /> Quitar selección
            </button>
          </div>
        )}

        {vista === 'lista' && enCelular && (ticketsFiltrados.length === 0 ? vacio : (
          <ul className="space-y-2.5">
            {filasVisibles.map(ticket => (
              <li key={ticket.folio} className={`rounded-xl border border-slate-700 bg-slate-900/60 p-3.5 ${claseFila(ticket)}`}>
                <div className="flex items-center gap-2.5">
                  {esAdmin && <input type="checkbox" checked={seleccion.has(folioClave(ticket))} onChange={() => alternarSeleccion(ticket)} aria-label={`Seleccionar folio ${ticket.folio}`} className="w-4 h-4 cursor-pointer accent-indigo-500" />}
                  <span className="font-mono text-xs text-indigo-300">#{ticket.folio}</span>
                  <span className="ml-auto"><EtiquetaEstatus estatus={ticket.estatus} /></span>
                </div>
                <p className="text-sm font-medium text-white mt-2 line-clamp-2">{ticket.asunto || textoDeCatalogo(ticket.subcategoria) || 'Sin asunto'}</p>
                <p className="text-xs text-slate-400 mt-1">
                  {esCliente ? '' : `${nombrePresentable(ticket.creador)} · `}{fechaDeTicket(ticket, { hora: true })} · {estaSinAsignar(ticket) ? 'Sin técnico' : `Atiende ${nombrePresentable(ticket.tecnico)}`}
                </p>
                {esAdmin && <div className="mt-2.5 flex flex-wrap items-center gap-3"><EtiquetaSla ticket={ticket} categorias={categorias} />{esPrioritaria(ticket) && <EtiquetaPrioridad ticket={ticket} />}</div>}
                <div className="flex items-center gap-2 mt-3">
                  {accionesPrincipales(ticket)}
                  {esAdmin && <span className="ml-auto flex">{accionesAdmin(ticket)}</span>}
                </div>
              </li>
            ))}
          </ul>
        ))}

        {vista === 'lista' && !enCelular && (
          <div className="relative overflow-x-auto border border-slate-700 rounded-xl">
            <table className="w-full text-left text-sm text-slate-300 whitespace-nowrap">
              <thead className="bg-slate-700/60 text-slate-300 text-xs">
                <tr>
                  {esAdmin && (
                    <th scope="col" className="pl-4 pr-1 py-3 w-9">
                      <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} aria-label="Seleccionar todas las solicitudes de esta vista" className="cursor-pointer accent-indigo-500 align-middle" />
                    </th>
                  )}
                  {columnaOrdenable('folio', 'Folio')}
                  <th scope="col" className="px-3 py-3 font-medium">{esCliente ? 'Abrir' : 'Atender'}</th>
                  {columnaOrdenable('estatus', 'Estado')}
                  {esAdmin && columnaOrdenable('sla', 'SLA')}
                  {activeColumns.map(c => columnaOrdenable(c, columnLabels[c] || c))}
                  {esAdmin && <th scope="col" className="px-3 py-3"><span className="sr-only">Duplicar o eliminar</span></th>}
                </tr>
                {mostrarFiltros && (
                  <tr className="bg-slate-800/80">
                    {esAdmin && <th />}
                    <th className="px-2 py-2"><input value={filtrosCol.folio || ''} onChange={(e) => cambiarFiltroCol('folio', e.target.value)} placeholder="Folio" aria-label="Filtrar por folio" className={`${FILTRO_COLUMNA} w-24`} /></th>
                    <th />
                    <th className="px-2 py-2">
                      <select value={filtrosCol.estatus || ''} onChange={(e) => cambiarFiltroCol('estatus', e.target.value)} aria-label="Filtrar por estado" className={FILTRO_COLUMNA}>
                        <option value="">Estado</option>
                        <option value="Abierto">Abierto</option>
                        <option value="En Proceso">En proceso</option>
                        <option value="Cerrado">Cerrado</option>
                      </select>
                    </th>
                    {esAdmin && <th />}
                    {activeColumns.map(c => (
                      <th key={c} className="px-2 py-2">
                        <input value={filtrosCol[c] || ''} onChange={(e) => cambiarFiltroCol(c, e.target.value)} placeholder={columnLabels[c] || c} aria-label={`Filtrar por ${columnLabels[c] || c}`} className={`${FILTRO_COLUMNA} w-full min-w-28`} />
                      </th>
                    ))}
                    {esAdmin && <th />}
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-700">
                {ticketsFiltrados.length === 0 ? (
                  <tr><td colSpan={activeColumns.length + (esAdmin ? 6 : 3)}>{vacio}</td></tr>
                ) : filasVisibles.map(ticket => (
                  <tr key={ticket.folio} className={`hover:bg-slate-700/40 transition-colors ${claseFila(ticket)}`}>
                    {esAdmin && (
                      <td className="pl-4 pr-1 py-2.5">
                        <input type="checkbox" checked={seleccion.has(folioClave(ticket))} onChange={() => alternarSeleccion(ticket)} aria-label={`Seleccionar folio ${ticket.folio}`} className="cursor-pointer accent-indigo-500 align-middle" />
                      </td>
                    )}
                    <td className="px-3 py-2.5 font-medium text-white tabular-nums">#{ticket.folio}</td>
                    <td className="px-3 py-2.5"><div className="flex items-center gap-2">{accionesPrincipales(ticket)}</div></td>
                    <td className="px-3 py-2.5"><EtiquetaEstatus estatus={ticket.estatus} /></td>
                    {esAdmin && <td className="px-3 py-2.5"><EtiquetaSla ticket={ticket} categorias={categorias} /></td>}
                    {activeColumns.map(c => {
                      if (c === 'prioridad') return <td key={c} className="px-3 py-2.5"><EtiquetaPrioridad ticket={ticket} /></td>;
                      const texto = textoCelda(ticket, c) || '—';
                      return <td key={c} title={c === 'asunto' ? texto : undefined} className={`px-3 py-2.5 truncate ${c === 'asunto' ? 'max-w-64 text-slate-100' : 'max-w-48'}`}>{texto}</td>;
                    })}
                    {esAdmin && <td className="px-2 py-1.5"><div className="flex justify-end">{accionesAdmin(ticket)}</div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {vista === 'lista' && ticketsFiltrados.length > filasVisibles.length && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-sm text-slate-300">
            <span className="tabular-nums">Mostrando {filasVisibles.length} de {ticketsFiltrados.length}</span>
            <button type="button" onClick={() => setLimiteFilas(l => l + LOTE_FILAS)} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}>Mostrar {Math.min(LOTE_FILAS, ticketsFiltrados.length - filasVisibles.length)} más</button>
            <button type="button" onClick={() => setLimiteFilas(ticketsFiltrados.length)} className="px-3 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer">Mostrar todas</button>
          </div>
        )}
      </div>
    </div>
  );
}

export default SolicitudesView;
