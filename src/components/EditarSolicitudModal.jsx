import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, History, MessageSquare, Repeat2, RotateCcw, Search, X } from 'lucide-react';
import { useAvisos } from './Avisos';
import EscCierra from './EscCierra';
import EtiquetaEstatus from './EtiquetaEstatus';
import EtiquetaPrioridad from './EtiquetaPrioridad';
import AvanceSolicitud from './AvanceSolicitud';
import NotasInternas from './NotasInternas';
import { EstadoVacio, Esqueleto } from './Estados';
import { calcularSLA, describirSla, parsearFechaLocal } from '../utils/sla';
import { tipoEstatus } from '../utils/estatus';
import { PRIORIDADES, esPrioritaria, prioridadDe } from '../utils/prioridad';
import { puedeReabrir } from '../utils/seguimiento';
import { fechaLegible, fechaDeTicket } from '../utils/fechas';
import { nombrePresentable, nombreSiEstaEnMayusculas, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, BOTON_ICONO, CAMPO, ETIQUETA } from '../utils/estilos';

const ESTATUS = { abierto: 'Abierto', proceso: 'En Proceso', cerrado: 'Cerrado' };
const COLOR_ESTATUS = { Abierto: 'bg-green-500', 'En Proceso': 'bg-orange-500', Cerrado: 'bg-red-500' };
const ACCIONES = {
  CREADO: 'Ticket creado', CAMBIO_ESTATUS: 'Cambio de estado', ASIGNACION: 'Asignación', EDICION: 'Edición', EDICION_MASIVA: 'Edición en grupo', CIERRE_AUTOMATICO: 'Cierre automático', REABIERTO: 'Reabierto por quien reportó', ELIMINADO: 'Eliminado',
  ADJUNTO: 'Archivo agregado', ADJUNTO_ELIMINADO: 'Archivo eliminado', URGENTE_FUERA_HORARIO: 'Urgente fuera de horario'
};
// Al guardar varias cosas juntas, el servidor las registra con la acción principal; aquí cada renglón dice lo suyo
const tituloDeCambio = ({ accion, campo }) => {
  const deCampo = campo === 'tecnico' ? 'ASIGNACION' : 'EDICION';
  return ACCIONES[['CAMBIO_ESTATUS', 'ASIGNACION'].includes(accion) && campo && campo !== 'estatus' ? deCampo : accion === 'ASIGNACION' && campo === 'estatus' ? 'CAMBIO_ESTATUS' : accion] || accion;
};
const CAMPOS = {
  estatus: 'Estado', tecnico: 'Técnico', grupo: 'Grupo', categoria: 'Categoría', subcategoria: 'Subcategoría', elemento: 'Elemento', equipo: 'Equipo',
  resolucion: 'Resolución', notas: 'Notas', asunto: 'Asunto', campana: 'Campaña', creador: 'Reportó', descripcion: 'Descripción', prioridad: 'Prioridad', motivo: 'Motivo'
};
const DIAS_HISTORIAL = 90;

const activos = (lista) => (Array.isArray(lista) ? lista : []).filter(x => (x?.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO');
const buscarPorNombre = (lista, nombre) => lista.find(x => normalizarTexto(x?.nombre) === normalizarTexto(nombre));
// Un ticket puede traer varios equipos separados por comas
const equiposDe = (texto) => String(texto || '').split(',').map(e => e.trim().toUpperCase()).filter(e => e && e !== 'NINGUNO');
// La opción actual se conserva aunque ya no esté en el catálogo, para no cambiarla sin querer
const conActual = (opciones, actual) => (!actual || opciones.includes(actual) ? opciones : [actual, ...opciones]);

function Dato({ titulo, children, clase = 'text-slate-200' }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-400">{titulo}</dt>
      <dd className={`text-sm mt-0.5 break-words ${clase}`}>{children || '—'}</dd>
    </div>
  );
}

function Selector({ id, etiqueta, valor, onCambiar, opciones, vacio, presentar = textoDeCatalogo, disabled }) {
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      <select id={id} value={valor} disabled={disabled} onChange={(e) => onCambiar(e.target.value)} className={CAMPO}>
        {vacio !== undefined && <option value="">{vacio}</option>}
        {conActual(opciones, valor).map(o => <option key={o} value={o}>{presentar(o)}</option>)}
      </select>
    </div>
  );
}

function EditarSolicitudModal({ ticket = {}, tickets = [], user, grupos = [], usuariosPorGrupo = {}, categorias = [], cerrarAlAbrir = false, onClose, onActualizar, onAbrirChat, onReabrir, onNotas }) {
  const { avisar, confirmar } = useAvisos();
  const esCliente = user?.role === 'client';
  const esCentinela = ticket.tipo_solicitud === 'CENTINELA' || normalizarTexto(ticket.categoria).includes('CENTINELA') || normalizarTexto(ticket.asunto).includes('[CENTINELA]');

  // Lo que dice el ticket en este momento. Llega en vivo: si otro técnico cambia algo con la ventana abierta, aquí se ve.
  const grupoTicket = esCentinela ? 'CENTINELA' : (ticket.grupo || '');
  const inicial = {
    estatus: ESTATUS[tipoEstatus(ticket.estatus)] || ticket.estatus || 'Abierto',
    // «Soporte Técnico» y «SOPORTE TECNICO» son el mismo grupo: así aparecen sus técnicos
    grupo: grupos.find(g => normalizarTexto(g) === normalizarTexto(grupoTicket)) || grupoTicket,
    tecnico: ticket.tecnico || 'Sin Asignar',
    categoria: ticket.categoria || '',
    subcategoria: ticket.subcategoria || '',
    elemento: ticket.elemento || '',
    equipo: ticket.equipo || 'Ninguno',
    prioridad: prioridadDe(ticket)?.clave || '',
    resolucion: ticket.resolucion || ''
  };
  // Aparte, solo lo que se tocó en esta ventana. Al guardar se manda nada más eso, así no se pisa lo que cambió alguien más.
  const [tocado, setTocado] = useState(() => (cerrarAlAbrir ? { estatus: 'Cerrado' } : {}));
  const cambiar = (nuevos) => setTocado(prev => ({ ...prev, ...nuevos }));
  const datos = { ...inicial, ...tocado };
  const cambios = Object.fromEntries(Object.entries(tocado).filter(([campo, valor]) => valor !== inicial[campo]));
  const [guardando, setGuardando] = useState(false);
  const resolucionRef = useRef(null);

  const [panel, setPanel] = useState(null); // 'nodo' | 'cambios' | 'equipo'
  const [auditoria, setAuditoria] = useState(null); // null mientras carga
  const [nodos, setNodos] = useState(null);
  const [nodoBuscado, setNodoBuscado] = useState('');

  const subcategorias = activos(buscarPorNombre(categorias, datos.categoria)?.subcategorias);
  const elementos = activos(buscarPorNombre(subcategorias, datos.subcategoria)?.elementos);
  const tecnicos = usuariosPorGrupo[datos.grupo] || [];
  const misEquipos = equiposDe(datos.equipo);
  const nombreGrupos = esCentinela && !grupos.includes('CENTINELA') ? ['CENTINELA', ...grupos] : grupos;
  const sla = esCliente ? null : describirSla(calcularSLA(ticket, categorias));

  const cerrar = async () => {
    if (panel) { setPanel(null); return; }
    const sinTocar = Object.keys(cambios).length === 0 || (cerrarAlAbrir && Object.keys(cambios).join() === 'estatus');
    if (!esCliente && !sinTocar && !(await confirmar('Hay cambios sin guardar en este ticket. ¿Salir y descartarlos?', { textoConfirmar: 'Descartar' }))) return;
    onClose();
  };

  const abrirCambios = async () => {
    setPanel('cambios');
    setAuditoria(null);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticket.folio)}/historial`);
      const lista = await res.json();
      setAuditoria(Array.isArray(lista) ? lista : []);
    } catch (error) {
      console.error('Error al cargar el historial de cambios:', error);
      setAuditoria([]);
      avisar('No se pudo cargar el historial de cambios.', 'error');
    }
  };

  const abrirNodos = async () => {
    setPanel('nodo');
    if (nodos) return;
    try {
      const res = await fetch('/api/centinela/datos');
      const respuesta = await res.json();
      setNodos(Array.isArray(respuesta?.equipos) ? respuesta.equipos : []);
    } catch (error) {
      console.error('Error al cargar los equipos de Centinela:', error);
      setPanel(null);
      avisar('No se pudo cargar la lista de equipos.', 'error');
    }
  };

  // Otros tickets del mismo equipo en los últimos meses (sale de lo que ya está cargado, sin volver a pedirlo)
  const historialEquipo = useMemo(() => {
    if (panel !== 'equipo') return [];
    const desde = Date.now() - DIAS_HISTORIAL * 24 * 60 * 60 * 1000;
    return tickets.filter(t => {
      if (String(t.folio) === String(ticket.folio) || !equiposDe(t.equipo).some(e => misEquipos.includes(e))) return false;
      const fecha = parsearFechaLocal(t.created_at || t.fecha);
      return fecha && fecha.getTime() >= desde;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, tickets, datos.equipo]);

  const asignarTecnico = (tecnico) => cambiar({
    tecnico,
    // Con técnico asignado deja de estar «abierto» sin atender
    ...(tecnico !== 'Sin Asignar' && datos.estatus === 'Abierto' ? { estatus: 'En Proceso' } : {})
  });

  const guardar = async (e) => {
    e.preventDefault();
    if (guardando) return;
    if (Object.keys(cambios).length === 0) { onClose(); return; }
    if (cambios.estatus === 'Cerrado' && !datos.resolucion.trim()) {
      const seguir = await confirmar('Vas a cerrar el ticket sin escribir cómo se resolvió. El cliente lo verá vacío y no servirá de referencia para el siguiente reporte.', { textoConfirmar: 'Cerrar sin resolución', peligro: false });
      if (!seguir) { resolucionRef.current?.focus(); return; }
    }
    const envio = { ...cambios, ...(cambios.estatus ? { colorEstatus: COLOR_ESTATUS[cambios.estatus] || 'bg-green-500' } : {}) };
    setGuardando(true);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticket.folio)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envio)
      });
      const respuesta = await res.json().catch(() => ({}));
      if (!res.ok) { avisar(respuesta.error || 'No se pudo guardar el cambio.', 'error'); return; }
      avisar(cambios.estatus === 'Cerrado' ? `Ticket #${ticket.folio} cerrado.` : `Ticket #${ticket.folio} actualizado.`, 'exito');
      onActualizar({ ...ticket, ...envio });
    } catch (error) {
      console.error('Error al guardar:', error);
      avisar('No se pudo guardar el cambio. Revisa tu conexión.', 'error');
    } finally {
      setGuardando(false);
    }
  };

  const titulosPanel = {
    nodo: 'Elegir el equipo correcto',
    cambios: 'Historial de cambios',
    equipo: `Otros reportes de ${datos.equipo}`
  };
  const nodosVisibles = (nodos || []).filter(n => normalizarTexto(n.equipo).includes(normalizarTexto(nodoBuscado))).slice(0, 60);

  return (
    <div className="fixed inset-0 bg-slate-950/80 flex justify-center items-center z-50 p-3 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-editar-solicitud" className="relative bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden text-slate-200 animate-fade-in max-h-[92dvh] flex flex-col">
        <EscCierra onCerrar={cerrar} />

        <header className="px-5 sm:px-6 py-4 border-b border-slate-700 shrink-0">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 text-sm">
                <span className="font-mono text-indigo-300">#{ticket.folio}</span>
                <EtiquetaEstatus estatus={ticket.estatus} />
                {!esCliente && esPrioritaria(ticket) && <EtiquetaPrioridad ticket={ticket} />}
                {!esCliente && Number(ticket.reaperturas) > 0 && <span className="text-xs text-slate-400 inline-flex items-center gap-1"><RotateCcw size={12} strokeWidth={2} aria-hidden="true" />{Number(ticket.reaperturas) === 1 ? 'Reabierta' : `Reabierta ${ticket.reaperturas} veces`}</span>}
              </div>
              <h2 id="titulo-editar-solicitud" className="text-lg font-semibold text-white tracking-tight mt-1.5 break-words">{ticket.asunto || textoDeCatalogo(ticket.subcategoria) || 'Sin asunto'}</h2>
            </div>
            <button type="button" onClick={cerrar} aria-label="Cerrar" className={`${BOTON_ICONO} -mr-2`}><X size={18} strokeWidth={1.75} /></button>
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            {onAbrirChat && (
              <button type="button" onClick={() => { onClose(); onAbrirChat(ticket.folio); }} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}><MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" /> Abrir chat</button>
            )}
            {!esCliente && (
              <>
                <button type="button" onClick={abrirCambios} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}><History size={15} strokeWidth={1.75} aria-hidden="true" /> Historial de cambios</button>
                {misEquipos.length > 0 && (
                  <button type="button" onClick={() => setPanel('equipo')} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}><Repeat2 size={15} strokeWidth={1.75} aria-hidden="true" /> Historial del equipo</button>
                )}
              </>
            )}
          </div>
        </header>

        <form onSubmit={guardar} className="flex flex-col min-h-0 flex-1">
          <div className="px-5 sm:px-6 py-5 space-y-6 overflow-y-auto flex-1">
            {esCliente && <AvanceSolicitud ticket={ticket} />}

            <section className={`space-y-4 ${esCliente ? 'pt-5 border-t border-slate-700' : ''}`}>
              {ticket.descripcion && <p className="text-sm text-slate-200 whitespace-pre-line break-words leading-relaxed">{ticket.descripcion}</p>}
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
                <Dato titulo="Reportó">{nombrePresentable(ticket.creador)}</Dato>
                <Dato titulo="Campaña">{ticket.campana}</Dato>
                <Dato titulo="Creado">{fechaDeTicket(ticket, { hora: true })}</Dato>
                {sla
                  ? <Dato titulo="SLA" clase={sla.texto}>{sla.mensaje}</Dato>
                  : <Dato titulo="Equipo">{ticket.equipo}</Dato>}
                {esCliente && (
                  <>
                    <Dato titulo="Categoría">{textoDeCatalogo(ticket.categoria)}</Dato>
                    <Dato titulo="Subcategoría">{textoDeCatalogo(ticket.subcategoria)}</Dato>
                    <Dato titulo="Falla">{textoDeCatalogo(ticket.elemento)}</Dato>
                  </>
                )}
              </dl>
            </section>

            {esCliente && (
              <section className="rounded-xl bg-slate-900 border border-slate-700 px-4 py-3">
                <h3 className="text-xs text-slate-400">Cómo se resolvió</h3>
                <p className="text-sm text-slate-200 mt-1 whitespace-pre-line">{ticket.resolucion || (tipoEstatus(ticket.estatus) === 'cerrado' ? 'El técnico no dejó un comentario.' : 'Aquí verás la solución cuando se cierre tu solicitud.')}</p>
              </section>
            )}

            {!esCliente && (
              <>
                <section className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-slate-700">
                  <Selector id="editar-estatus" etiqueta="Estado" valor={datos.estatus} opciones={Object.values(ESTATUS)} presentar={(o) => (o === 'En Proceso' ? 'En proceso' : o)} onCambiar={(estatus) => cambiar({ estatus })} />
                  <Selector id="editar-grupo" etiqueta="Grupo" valor={datos.grupo} opciones={nombreGrupos} vacio="Elige un grupo" onCambiar={(grupo) => cambiar({ grupo })} />
                  <Selector id="editar-tecnico" etiqueta="Técnico" valor={datos.tecnico} opciones={['Sin Asignar', ...tecnicos]} presentar={(o) => (o === 'Sin Asignar' ? 'Sin asignar' : nombrePresentable(o))} onCambiar={asignarTecnico} />
                  <Selector id="editar-prioridad" etiqueta="Prioridad" valor={datos.prioridad} opciones={PRIORIDADES.map(p => p.clave)} vacio={inicial.prioridad ? undefined : 'Sin definir'} presentar={(o) => PRIORIDADES.find(p => p.clave === o)?.texto || o} onCambiar={(prioridad) => cambiar({ prioridad })} />
                  {!esCentinela && (
                    <>
                      <Selector id="editar-categoria" etiqueta="Categoría" valor={datos.categoria} opciones={activos(categorias).map(c => c.nombre)} vacio="Elige una categoría" onCambiar={(categoria) => cambiar({ categoria, subcategoria: '', elemento: '' })} />
                      <Selector id="editar-subcategoria" etiqueta="Subcategoría" valor={datos.subcategoria} opciones={subcategorias.map(s => s.nombre)} vacio="Elige una subcategoría" onCambiar={(subcategoria) => cambiar({ subcategoria, elemento: '' })} />
                      <Selector id="editar-elemento" etiqueta="Elemento" valor={datos.elemento} opciones={elementos.map(el => el.nombre)} vacio="Elige un elemento" onCambiar={(elemento) => cambiar({ elemento })} />
                    </>
                  )}
                </section>

                {esCentinela && (
                  <dl className="grid grid-cols-2 gap-4 rounded-xl bg-slate-900 border border-slate-700 px-4 py-3">
                    <Dato titulo="Componente (Centinela)">{textoDeCatalogo(ticket.subcategoria) || 'Periférico'}</Dato>
                    <Dato titulo="Falla reportada">{ticket.elemento || 'Daño reportado'}</Dato>
                  </dl>
                )}

                <div>
                  <p className={ETIQUETA}>Equipo o nodo</p>
                  <div className="flex items-center gap-2">
                    <p className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-slate-700 text-sm font-mono text-slate-200 break-words">{datos.equipo}</p>
                    <button type="button" onClick={abrirNodos} className={BOTON_SECUNDARIO}>Cambiar</button>
                  </div>
                </div>

                <div>
                  <label htmlFor="editar-resolucion" className={ETIQUETA}>Cómo se resolvió</label>
                  <textarea id="editar-resolucion" ref={resolucionRef} rows="3" value={datos.resolucion} autoFocus={cerrarAlAbrir} onChange={(e) => cambiar({ resolucion: e.target.value })}
                    placeholder="Qué se hizo para dejarlo funcionando. El cliente también lo ve." className={`${CAMPO} resize-none`} />
                </div>

                <NotasInternas folio={ticket.folio} notas={Array.isArray(ticket.notas) ? ticket.notas : []} user={user} onCambiar={(notas) => onNotas(ticket.folio, notas)} />
              </>
            )}
          </div>

          <footer className="flex justify-end gap-2 px-5 sm:px-6 py-4 border-t border-slate-700 shrink-0">
            <button type="button" onClick={cerrar} className={BOTON_SECUNDARIO}>{esCliente ? 'Cerrar' : 'Cancelar'}</button>
            {esCliente && onReabrir && puedeReabrir(ticket) && (
              <button type="button" onClick={() => onReabrir(ticket)} className={BOTON_PRIMARIO}><RotateCcw size={15} strokeWidth={2} aria-hidden="true" /> Reabrir</button>
            )}
            {!esCliente && (
              <button type="submit" disabled={guardando || Object.keys(cambios).length === 0} className={BOTON_PRIMARIO}>
                {guardando ? 'Guardando…' : cambios.estatus === 'Cerrado' ? 'Cerrar ticket' : 'Guardar cambios'}
              </button>
            )}
          </footer>
        </form>

        {panel && (
          <div className="absolute inset-0 bg-slate-800 z-10 flex flex-col animate-fade-in">
            <div className="flex items-center gap-2 px-3 sm:px-4 py-3 border-b border-slate-700 shrink-0">
              <button type="button" onClick={() => setPanel(null)} aria-label="Regresar al ticket" className={BOTON_ICONO}><ArrowLeft size={18} strokeWidth={1.75} /></button>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white tracking-tight truncate">{titulosPanel[panel]}</h3>
                <p className="text-xs text-slate-400">Ticket #{ticket.folio}{panel === 'equipo' ? ` · últimos ${DIAS_HISTORIAL} días` : ''}</p>
              </div>
            </div>

            {panel === 'nodo' && (
              <div className="relative px-5 pt-4 shrink-0">
                <Search size={15} strokeWidth={1.75} className="absolute left-8 top-[1.85rem] text-slate-500 pointer-events-none" aria-hidden="true" />
                <input type="text" autoFocus aria-label="Buscar equipo" placeholder="Buscar equipo, por ejemplo B-02-250…" value={nodoBuscado} onChange={(e) => setNodoBuscado(e.target.value)} className={`${CAMPO} !pl-9`} />
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-2">
              {panel === 'nodo' && (nodos === null ? <Esqueleto className="h-40" /> : nodosVisibles.length === 0 ? (
                <EstadoVacio icono={Search} titulo="Ningún equipo coincide" />
              ) : nodosVisibles.map(n => (
                <button key={`${n.equipo}-${n.ip}`} type="button" onClick={() => { cambiar({ equipo: n.equipo }); setPanel(null); }}
                  className="group w-full px-4 py-3 bg-slate-900 hover:bg-indigo-600/15 border border-slate-700 hover:border-indigo-500/60 rounded-xl flex items-center gap-4 text-left cursor-pointer transition-colors">
                  <span className="font-mono text-sm text-white">{n.equipo}</span>
                  <span className="text-xs text-slate-400">IP {n.ip || 'sin dato'}</span>
                  <ChevronRight size={16} strokeWidth={2} className="ml-auto text-slate-500 group-hover:text-indigo-300" aria-hidden="true" />
                </button>
              )))}

              {panel === 'cambios' && (auditoria === null ? <Esqueleto className="h-40" /> : auditoria.length === 0 ? (
                <EstadoVacio icono={History} titulo="Sin cambios registrados" descripcion="Aquí aparece quién cambió qué y cuándo." />
              ) : (
                <ol className="relative border-l border-slate-700 ml-1.5 space-y-5">
                  {auditoria.map(a => (
                    <li key={a.id} className="relative pl-5">
                      <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-indigo-500 ring-4 ring-slate-800" aria-hidden="true" />
                      <p className="text-sm text-white">
                        {tituloDeCambio(a)}
                        <span className="text-xs text-slate-400 ml-2">{nombreSiEstaEnMayusculas(a.usuario)} · {fechaLegible(a.fecha, { hora: true })}</span>
                      </p>
                      {a.campo && (
                        <p className="text-sm text-slate-400 mt-0.5 break-words">
                          {CAMPOS[a.campo] || a.campo}: {a.valor_anterior && <><span className="line-through">{nombreSiEstaEnMayusculas(a.valor_anterior)}</span> → </>}
                          <span className="text-slate-200">{a.valor_nuevo ? nombreSiEstaEnMayusculas(a.valor_nuevo) : 'vacío'}</span>
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              ))}

              {panel === 'equipo' && (historialEquipo.length === 0 ? (
                <EstadoVacio icono={Repeat2} titulo="Es el primer reporte de este equipo" descripcion={`No hay otros tickets suyos en los últimos ${DIAS_HISTORIAL} días.`} />
              ) : historialEquipo.map(t => (
                <article key={t.folio} className="bg-slate-900 px-4 py-3 rounded-xl border border-slate-700">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="font-mono text-indigo-300">#{t.folio}</span>
                    <EtiquetaEstatus estatus={t.estatus} />
                    <span className="ml-auto text-slate-400">{fechaDeTicket(t, { hora: true })}</span>
                  </div>
                  <p className="text-sm font-medium text-white mt-2">{t.asunto || textoDeCatalogo(t.subcategoria)}</p>
                  <p className="text-xs text-slate-400 mt-0.5">Reportó {nombrePresentable(t.creador)} · {normalizarTexto(t.tecnico) === 'SIN ASIGNAR' || !t.tecnico ? 'sin técnico' : `atendió ${nombrePresentable(t.tecnico)}`}</p>
                  {t.resolucion && <p className="text-sm text-slate-300 mt-2">{t.resolucion}</p>}
                </article>
              )))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default EditarSolicitudModal;
