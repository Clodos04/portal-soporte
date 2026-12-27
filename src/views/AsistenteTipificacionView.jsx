import React, { useState } from 'react';
import { ArrowLeft, ChevronRight, LifeBuoy, Cable, X } from 'lucide-react';
import { subirAdjunto } from '../utils/adjuntos';
import { textoDeCatalogo, nombrePresentable } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, BOTON_ICONO, CAMPO, ETIQUETA } from '../utils/estilos';
import { SelectorEquipos, CampoArchivo } from '../components/CamposSolicitud';
import { useAvisos } from '../components/Avisos';
import EscCierra from '../components/EscCierra';
import ArticulosSugeridos from '../components/ArticulosSugeridos';

// Fallas que se ofrecen en un reporte Centinela según el componente. El texto se guarda tal cual en el ticket.
const DANIO_FISICO = 'Daño Físico';
const FALLAS_CENTINELA = {
  TECLADO: ['Falso contacto / Falla intermitente', 'Sin teclas (Desgaste visual / No se ven)', 'Teclas duras / Trabajo pesado'],
  MOUSE: ['Falso contacto / Cable dañado', 'Clicks ya no responden / Fallan', 'Scroll (Ruedita) no responde'],
  DIADEMA: ['Falso contacto', 'Volumen bajo', 'Cable pelado', DANIO_FISICO],
  MONITOR: ['No prende / Sin energía', 'Daño físico (Pantalla rota o golpeada)', 'Líneas en la pantalla', 'Manchas en la pantalla']
};
const DANIOS_DIADEMA = ['Sin almohadilla', 'Micrófono roto (Pero lo demás sirve)', 'Diadema rota / Bocina zafada'];

const activos = (lista) => (lista || []).filter(x => (x.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO');
const esDeDispositivos = (categoria) => /DISPOSITIVO|HARDWARE/.test(String(categoria.nombre || '').toUpperCase());

const TITULOS = {
  tipo: '¿Qué quieres reportar?',
  categoria: '¿Qué servicio o equipo tiene el problema?',
  subcategoria: '¿En qué parte ocurre?',
  componente: '¿Qué le pasa?',
  danio: '¿Qué daño tiene la diadema?',
  elemento: '¿Qué es lo que pasa?',
  detalles: 'Últimos datos'
};
// Avance aproximado de la barra: no todos los caminos tienen los mismos pasos
const AVANCE = { tipo: 10, categoria: 30, subcategoria: 50, componente: 65, danio: 75, elemento: 75, detalles: 100 };

function Opcion({ titulo, descripcion, icono: Icono, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full p-4 rounded-xl bg-slate-800 border border-slate-700 hover:border-indigo-500/60 hover:bg-slate-700/40 text-left flex items-center gap-3 transition-colors cursor-pointer"
    >
      {Icono && (
        <span className="w-10 h-10 rounded-lg bg-indigo-600/20 text-indigo-300 flex items-center justify-center shrink-0"><Icono size={19} strokeWidth={1.75} aria-hidden="true" /></span>
      )}
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium text-white">{titulo}</span>
        {descripcion && <span className="block text-xs text-slate-400 mt-1 leading-relaxed">{descripcion}</span>}
      </span>
      <ChevronRight size={17} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-indigo-300" aria-hidden="true" />
    </button>
  );
}

function AsistenteTipificacionView({ categorias = [], campanas = [], equipos = [], user, articulos = [], onVotarArticulo, onResuelto, onGuardarTicket, onCancelar }) {
  const { avisar, confirmar } = useAvisos();
  const [pasos, setPasos] = useState(['tipo']); // recorrido hecho: «Atrás» regresa un paso
  const paso = pasos[pasos.length - 1];
  const avanzar = (siguiente) => { setError(''); setPasos(prev => [...prev, siguiente]); };
  const regresar = () => { setError(''); setPasos(prev => (prev.length > 1 ? prev.slice(0, -1) : prev)); };

  const [tipo, setTipo] = useState('REPORTE'); // 'REPORTE' o 'CENTINELA'
  const [categoria, setCategoria] = useState(null);
  const [subcategoria, setSubcategoria] = useState(null);
  const [elemento, setElemento] = useState(null);
  const [falla, setFalla] = useState(''); // solo Centinela

  const [asunto, setAsunto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [campanaId, setCampanaId] = useState('');
  const [elegidos, setElegidos] = useState([]);
  const [archivo, setArchivo] = useState(null);
  const [error, setError] = useState('');
  const [errorEquipos, setErrorEquipos] = useState('');
  const [enviando, setEnviando] = useState(false); // evita el doble clic

  const esCentinela = tipo === 'CENTINELA';
  const categoriasActivas = activos(categorias);
  const opcionesCategoria = esCentinela ? categoriasActivas.filter(esDeDispositivos) : categoriasActivas;
  const campana = campanas.find(c => String(c.idcamp) === String(campanaId));
  const equiposDeCampana = equipos.filter(e => String(e.idcamp) === String(campanaId)).map(e => e.equipo);

  // Teclado, mouse, diadema y monitor tienen su propia lista de fallas en Centinela
  const nombreSub = String(subcategoria?.nombre || '').toUpperCase();
  const componente = esCentinela ? Object.keys(FALLAS_CENTINELA).find(c => nombreSub.includes(c)) || '' : '';
  const resumen = [textoDeCatalogo(subcategoria?.nombre || categoria?.nombre), falla || elemento?.nombre].filter(Boolean).join(': ');

  const elegirTipo = (nuevo) => {
    setTipo(nuevo);
    setCategoria(null); setSubcategoria(null); setElemento(null); setFalla('');
    const dispositivos = nuevo === 'CENTINELA' ? categoriasActivas.find(esDeDispositivos) : null;
    if (dispositivos && activos(dispositivos.subcategorias).length > 0) { setCategoria(dispositivos); avanzar('subcategoria'); } else avanzar('categoria');
  };

  const elegirCategoria = (nueva) => {
    setCategoria(nueva);
    setSubcategoria(null); setElemento(null); setFalla('');
    avanzar(activos(nueva.subcategorias).length > 0 ? 'subcategoria' : 'detalles');
  };

  const elegirSubcategoria = (nueva) => {
    setSubcategoria(nueva);
    setElemento(null); setFalla('');
    const conLista = esCentinela && Object.keys(FALLAS_CENTINELA).some(c => String(nueva.nombre || '').toUpperCase().includes(c));
    avanzar(conLista ? 'componente' : activos(nueva.elementos).length > 0 ? 'elemento' : 'detalles');
  };

  const elegirFalla = (nueva) => {
    if (nueva === DANIO_FISICO && componente === 'DIADEMA') { avanzar('danio'); return; }
    setFalla(nueva);
    avanzar('detalles');
  };

  const crearTicket = async (datos) => {
    const res = await fetch('/api/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
    const respuesta = await res.json().catch(() => ({}));
    if (!res.ok || !respuesta.folio) throw new Error(respuesta.error || 'El servidor no pudo guardar la solicitud. Intenta de nuevo.');
    if (archivo) {
      const subida = await subirAdjunto(respuesta.folio, archivo);
      if (!subida.ok) avisar(`El ticket #${respuesta.folio} se creó, pero el archivo no se adjuntó: ${subida.error}`, 'error');
    }
    const cerrado = respuesta.fueraDeHorario || respuesta.esSubsecuente; // el servidor lo dejó cerrado desde el inicio
    return {
      ...datos,
      folio: respuesta.folio,
      id: respuesta.id,
      fecha: respuesta.fecha,
      ...(cerrado ? { estatus: 'Cerrado', colorEstatus: 'bg-red-600' } : {}),
      yaGuardadoEnBD: true
    };
  };

  const guardar = async () => {
    if (enviando) return;
    setError(''); setErrorEquipos('');
    if (esCentinela && elegidos.length === 0) {
      setErrorEquipos(campanaId ? 'Marca al menos un equipo: se crea un reporte por cada uno.' : 'Elige la campaña y marca al menos un equipo.');
      return;
    }

    // Folio, fecha y creador los pone el servidor
    const comunes = {
      notas: [], estatus: 'Abierto', tecnico: 'Sin Asignar', creador: user?.name || '', campana: campana ? campana.nombre : 'General', modo: 'WEB', resolucion: ''
    };
    const datosReporte = {
      ...comunes,
      colorEstatus: 'bg-green-500',
      asunto: asunto.trim() || resumen || 'Sin asunto',
      descripcion: descripcion.trim() || 'Sin descripción',
      equipo: elegidos.length > 0 ? elegidos.join(', ') : 'Ninguno',
      nivel: 'Bajo',
      grupo: 'Soporte Técnico',
      categoria: categoria?.nombre || 'GENERAL',
      subcategoria: subcategoria?.nombre || '',
      elemento: elemento?.nombre || '',
      tipo_solicitud: 'REPORTE'
    };
    const datosCentinela = (equipo) => {
      const pieza = componente || subcategoria?.nombre || 'DISPOSITIVO';
      const detalle = falla || elemento?.nombre || 'Falla general de dispositivo';
      return {
        ...comunes,
        colorEstatus: 'bg-purple-500',
        asunto: `[CENTINELA] ${pieza}: ${detalle}`,
        descripcion: `Reporte automático de componente dañado. Componente: ${pieza}, Falla: ${detalle}, Nodo: ${equipo}.`,
        equipo,
        nivel: 'Medio',
        grupo: 'CENTINELA',
        categoria: categoria?.nombre || 'DISPOSITIVOS',
        subcategoria: pieza,
        elemento: detalle,
        tipo_solicitud: 'CENTINELA'
      };
    };

    setEnviando(true);
    const creados = [];
    try {
      if (!esCentinela) creados.push(await crearTicket(datosReporte));
      else for (const equipo of elegidos) creados.push(await crearTicket(datosCentinela(equipo)));
    } catch (e) {
      const motivo = e instanceof TypeError ? 'No hay conexión con el servidor.' : e.message;
      // Los equipos que sí se guardaron salen de la lista: al reintentar solo se crean los que faltan
      if (creados.length > 0) {
        setElegidos(prev => prev.filter(eq => !creados.some(c => c.equipo === eq)));
        setError(`Se guardaron ${creados.map(c => `#${c.folio} (${c.equipo})`).join(', ')}. Faltan los equipos que siguen marcados: ${motivo}`);
      } else setError(motivo);
      setEnviando(false);
      return;
    }
    setEnviando(false);
    if (creados.length > 1) avisar(`Se crearon ${creados.length} reportes: ${creados.map(c => `#${c.folio}`).join(', ')}.`, 'exito');
    creados.forEach(t => onGuardarTicket(t));
  };

  const cerrar = async () => {
    const hayTexto = asunto.trim() || descripcion.trim() || archivo || elegidos.length > 0;
    if (hayTexto && !(await confirmar('Se perderá lo que escribiste en el asistente. ¿Cerrarlo?', { textoConfirmar: 'Cerrar y descartar' }))) return;
    onCancelar();
  };

  const camino = [
    paso !== 'tipo' && (esCentinela ? 'Reporte Centinela' : 'Falla o soporte'),
    categoria && !(esCentinela && componente) && textoDeCatalogo(categoria.nombre),
    ['componente', 'danio', 'elemento', 'detalles'].includes(paso) && subcategoria && textoDeCatalogo(subcategoria.nombre),
    paso === 'detalles' && (falla || elemento?.nombre)
  ].filter(Boolean);

  return (
    <div className="w-full max-w-2xl bg-slate-900 rounded-2xl shadow-2xl border border-slate-700 text-slate-200 overflow-hidden flex flex-col max-h-[88dvh]">
      <EscCierra onCerrar={cerrar} />
      <header className="bg-slate-800 border-b border-slate-700 shrink-0">
        <div className="flex items-center gap-2 px-3 sm:px-4 py-3">
          <button type="button" onClick={regresar} disabled={pasos.length === 1} aria-label="Atrás" className={`${BOTON_ICONO} disabled:opacity-0`}>
            <ArrowLeft size={18} strokeWidth={1.75} />
          </button>
          <div className="flex-1 min-w-0 text-center">
            <h2 className="text-base font-semibold text-white tracking-tight">Asistente guiado</h2>
            {camino.length > 0 && <p className="text-xs text-slate-400 mt-0.5 truncate" title={camino.join(' › ')}>{camino.join(' › ')}</p>}
          </div>
          <button type="button" onClick={cerrar} aria-label="Cerrar" className={BOTON_ICONO}><X size={18} strokeWidth={1.75} /></button>
        </div>
        <div className="h-1 bg-slate-700" aria-hidden="true">
          <div className="h-full bg-indigo-500 origin-left transition-transform duration-300 ease-out" style={{ transform: `scaleX(${AVANCE[paso] / 100})` }} />
        </div>
      </header>

      <div key={paso} className="p-4 sm:p-6 overflow-y-auto flex-1 animate-fade-in">
        <h3 className="text-base sm:text-lg font-semibold text-white mb-4">{TITULOS[paso]}</h3>

        {paso === 'tipo' && (
          <div className="grid gap-3">
            <Opcion icono={LifeBuoy} titulo="Una falla o un problema" descripcion="Algo no funciona o necesitas ayuda de Soporte Técnico." onClick={() => elegirTipo('REPORTE')} />
            <Opcion icono={Cable} titulo="Una pieza dañada (Centinela)" descripcion="Teclado, mouse, diadema o monitor que hay que cambiar. Se cuenta por equipo para pedir el reemplazo." onClick={() => elegirTipo('CENTINELA')} />
          </div>
        )}

        {paso === 'categoria' && (opcionesCategoria.length === 0 ? (
          <div className="text-center py-6">
            <p className="text-sm text-slate-400 mb-4">Todavía no hay categorías registradas. Puedes enviar tu solicitud de todos modos.</p>
            <button type="button" onClick={() => avanzar('detalles')} className={BOTON_PRIMARIO}>Continuar</button>
          </div>
        ) : (
          <div className="grid gap-3">
            {opcionesCategoria.map(c => <Opcion key={c.id || c.nombre} titulo={textoDeCatalogo(c.nombre)} descripcion={c.descripcion} onClick={() => elegirCategoria(c)} />)}
          </div>
        ))}

        {paso === 'subcategoria' && (
          <div className="grid sm:grid-cols-2 gap-3">
            {activos(categoria?.subcategorias).map(s => <Opcion key={s.id || s.nombre} titulo={textoDeCatalogo(s.nombre)} descripcion={s.descripcion} onClick={() => elegirSubcategoria(s)} />)}
          </div>
        )}

        {paso === 'componente' && (
          <div className="grid gap-3">
            {FALLAS_CENTINELA[componente].map(f => <Opcion key={f} titulo={f === DANIO_FISICO ? 'Daño físico' : f} descripcion={f === DANIO_FISICO ? 'Almohadilla, micrófono o diadema rota.' : ''} onClick={() => elegirFalla(f)} />)}
          </div>
        )}

        {paso === 'danio' && (
          <div className="grid gap-3">
            {DANIOS_DIADEMA.map(d => <Opcion key={d} titulo={d} onClick={() => elegirFalla(`${DANIO_FISICO}: ${d}`)} />)}
          </div>
        )}

        {paso === 'elemento' && (
          <div className="grid sm:grid-cols-2 gap-3">
            {activos(subcategoria?.elementos).map(e => <Opcion key={e.id || e.nombre} titulo={textoDeCatalogo(e.nombre)} descripcion={e.descripcion} onClick={() => { setElemento(e); avanzar('detalles'); }} />)}
          </div>
        )}

        {paso === 'detalles' && (
          <div className="space-y-4">
            {!esCentinela && <ArticulosSugeridos articulos={articulos} texto={`${categoria?.nombre || ''} ${subcategoria?.nombre || ''} ${elemento?.nombre || ''} ${asunto} ${descripcion}`} onVotar={onVotarArticulo} onResuelto={onResuelto} />}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="asistente-campana" className={ETIQUETA}>Campaña</label>
                <select id="asistente-campana" value={campanaId} onChange={(e) => { setCampanaId(e.target.value); setElegidos([]); setErrorEquipos(''); }} className={CAMPO}>
                  <option value="">Elige tu campaña</option>
                  {campanas.map(c => <option key={c.idcamp} value={c.idcamp}>{c.nombre}</option>)}
                </select>
              </div>
              <div>
                <p className={ETIQUETA}>Reporta</p>
                <p className="px-3 py-2.5 rounded-lg border border-slate-700 text-sm text-slate-300 truncate">{nombrePresentable(user?.name)}</p>
              </div>
            </div>

            {!esCentinela && (
              <>
                <div>
                  <label htmlFor="asistente-asunto" className={ETIQUETA}>Asunto</label>
                  <input id="asistente-asunto" type="text" maxLength={200} autoComplete="off" value={asunto} onChange={(e) => setAsunto(e.target.value)} placeholder={resumen || 'Breve resumen del problema…'} className={CAMPO} />
                  {resumen && !asunto.trim() && <p className="mt-1.5 text-xs text-slate-500">Si lo dejas vacío se guarda como «{resumen}».</p>}
                </div>
                <div>
                  <label htmlFor="asistente-descripcion" className={ETIQUETA}>¿Qué pasó? (opcional, ayuda a resolverlo más rápido)</label>
                  <textarea id="asistente-descripcion" rows="3" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Desde cuándo ocurre, qué mensaje aparece, qué estabas haciendo…" className={`${CAMPO} resize-none`} />
                </div>
              </>
            )}

            <SelectorEquipos
              equipos={equiposDeCampana} elegidos={elegidos} hayCampana={!!campanaId} error={errorEquipos} className="h-32"
              onCambiar={(lista) => { setElegidos(lista); setErrorEquipos(''); }}
            />
            <CampoArchivo id="asistente-archivo" onCambiar={setArchivo} onError={setError} />
          </div>
        )}
      </div>

      {paso === 'detalles' && (
        <footer className="px-4 sm:px-6 py-4 bg-slate-800 border-t border-slate-700 shrink-0">
          {error && <p role="alert" className="mb-3 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2.5">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={cerrar} className={BOTON_SECUNDARIO}>Cancelar</button>
            <button type="button" onClick={guardar} disabled={enviando} className={BOTON_PRIMARIO}>
              {enviando ? 'Guardando…' : esCentinela && elegidos.length > 1 ? `Enviar ${elegidos.length} reportes` : esCentinela ? 'Enviar reporte' : 'Enviar solicitud'}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
}

export default AsistenteTipificacionView;
