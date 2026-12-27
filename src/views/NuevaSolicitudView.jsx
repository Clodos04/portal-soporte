import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { WandSparkles } from 'lucide-react';
import AsistenteTipificacionView from './AsistenteTipificacionView';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import { SelectorEquipos, CampoArchivo } from '../components/CamposSolicitud';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';
import { nombrePresentable, textoDeCatalogo } from '../utils/texto';
import { PRIORIDADES } from '../utils/prioridad';
import ArticulosSugeridos from '../components/ArticulosSugeridos';

const COLOR_ESTATUS = { Abierto: 'bg-green-500', 'En Proceso': 'bg-orange-500', Cerrado: 'bg-red-500' };
const activos = (lista) => (lista || []).filter(x => (x.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO');

function Bloque({ titulo, children }) {
  return (
    <section className="space-y-4">
      <h2 className="text-sm font-semibold text-white">{titulo}</h2>
      {children}
    </section>
  );
}

// `onGuardar` devuelve true si la solicitud quedó creada; si no, el formulario conserva lo escrito.
function NuevaSolicitudView({ user, grupos = [], usuariosPorGrupo = {}, categorias = [], articulos = [], onVotarArticulo, onResuelto, onVolver, onGuardar }) {
  const esCliente = user?.role === 'client';
  const { avisar, confirmar } = useAvisos();
  const [asistenteAbierto, setAsistenteAbierto] = useState(true);

  const [estatus, setEstatus] = useState('Abierto');
  const [grupo, setGrupo] = useState('');
  const [tecnico, setTecnico] = useState('Sin Asignar');
  const [prioridad, setPrioridad] = useState(''); // vacía: la que tiene la falla en el catálogo
  const [categoria, setCategoria] = useState('');
  const [subcategoria, setSubcategoria] = useState('');
  const [elemento, setElemento] = useState('');
  const [campanaId, setCampanaId] = useState('');
  const [equipos, setEquipos] = useState([]);
  const [asunto, setAsunto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [archivo, setArchivo] = useState(null);
  const [errores, setErrores] = useState({});
  const [enviando, setEnviando] = useState(false); // evita el doble clic
  const asuntoRef = useRef(null);
  const descripcionRef = useRef(null);

  // Campañas y equipos de Centinela
  const [centinela, setCentinela] = useState({ campanas: [], equipos: [] });
  const cargarCentinela = async () => {
    try {
      const res = await fetch('/api/centinela/datos');
      const datos = await res.json();
      if (res.ok) setCentinela({ campanas: datos.campanas || [], equipos: datos.equipos || [] });
    } catch (err) {
      console.error('Error al cargar datos de Centinela:', err);
    }
  };
  useEffect(() => { cargarCentinela(); }, []);

  const categoriasActivas = activos(categorias);
  const subcategorias = activos(categoriasActivas.find(c => c.nombre === categoria)?.subcategorias);
  const elementos = activos(subcategorias.find(s => s.nombre === subcategoria)?.elementos);
  const campana = centinela.campanas.find(c => String(c.idcamp) === String(campanaId));
  const equiposDeCampana = centinela.equipos.filter(e => String(e.idcamp) === String(campanaId)).map(e => e.equipo);

  // Hay datos escritos que se perderían al salir
  const hayCambiosSinGuardar = !enviando && (asunto.trim() !== '' || descripcion.trim() !== '' || equipos.length > 0 || !!archivo);
  useEffect(() => {
    if (!hayCambiosSinGuardar) return;
    const avisarAlSalir = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', avisarAlSalir);
    return () => window.removeEventListener('beforeunload', avisarAlSalir);
  }, [hayCambiosSinGuardar]);

  const cancelar = async () => {
    if (hayCambiosSinGuardar && !(await confirmar('Tienes datos sin guardar. ¿Salir y descartarlos?', { textoConfirmar: 'Descartar y salir' }))) return;
    onVolver();
  };

  const validar = () => {
    const nuevos = {};
    if (asunto.trim().length < 5) nuevos.asunto = 'Escribe un asunto de al menos 5 caracteres.';
    if (descripcion.trim().length < 10) nuevos.descripcion = 'Describe el problema con al menos 10 caracteres para que el técnico pueda ayudarte.';
    setErrores(nuevos);
    if (nuevos.asunto) asuntoRef.current?.focus();
    else if (nuevos.descripcion) descripcionRef.current?.focus();
    return Object.keys(nuevos).length === 0;
  };
  const quitarError = (campo) => { if (errores[campo]) setErrores(prev => ({ ...prev, [campo]: undefined })); };

  const enviar = async (e) => {
    e.preventDefault();
    if (enviando || !validar()) return;
    setEnviando(true);
    // Folio y fecha los pone el servidor
    const guardada = await onGuardar({
      notas: [],
      estatus,
      colorEstatus: COLOR_ESTATUS[estatus],
      tecnico,
      ...(prioridad ? { prioridad } : {}),
      creador: user?.name || '',
      asunto: asunto.trim(),
      descripcion: descripcion.trim(),
      campana: campana ? campana.nombre : 'General',
      equipo: equipos.length > 0 ? equipos.join(', ') : 'Ninguno',
      nivel: 'Bajo',
      modo: 'WEB',
      grupo: grupo || 'Soporte Técnico',
      categoria: categoria || 'GENERAL',
      subcategoria,
      elemento,
      resolucion: '',
      archivo,
      tipo_solicitud: 'REPORTE'
    });
    if (!guardada) setEnviando(false); // si se guardó, esta pantalla ya se cerró
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Nueva solicitud" descripcion="Llena el formulario o deja que el asistente te lleve paso a paso.">
        <button type="button" onClick={() => { cargarCentinela(); setAsistenteAbierto(true); }} className={BOTON_SECUNDARIO}>
          <WandSparkles size={16} strokeWidth={1.75} aria-hidden="true" /> Abrir asistente guiado
        </button>
      </Encabezado>

      {asistenteAbierto && createPortal(
        <div className="fixed inset-0 bg-slate-950/80 flex justify-center items-center z-50 p-3 sm:p-4 animate-fade-in">
          <div role="dialog" aria-modal="true" aria-label="Asistente guiado de solicitud" className="w-full flex justify-center">
            <AsistenteTipificacionView
              categorias={categoriasActivas}
              campanas={centinela.campanas}
              equipos={centinela.equipos}
              user={user}
              onGuardarTicket={(ticket) => { setAsistenteAbierto(false); onGuardar(ticket); }}
              onCancelar={() => setAsistenteAbierto(false)}
              articulos={articulos}
              onVotarArticulo={onVotarArticulo}
              onResuelto={onResuelto}
            />
          </div>
        </div>,
        document.body
      )}

      <form onSubmit={enviar} noValidate className="bg-slate-800 rounded-2xl border border-slate-700 p-5 sm:p-6 space-y-7">
        <Bloque titulo="¿Qué pasa?">
          <div>
            <label htmlFor="asunto" className={ETIQUETA}>Asunto</label>
            <input
              id="asunto" name="asunto" ref={asuntoRef} type="text" maxLength={200} autoComplete="off" placeholder="Breve resumen del problema…"
              aria-invalid={!!errores.asunto} aria-describedby={errores.asunto ? 'error-asunto' : undefined}
              value={asunto} onChange={(e) => { setAsunto(e.target.value); quitarError('asunto'); }} className={`${CAMPO} aria-invalid:border-red-500`}
            />
            {errores.asunto && <p id="error-asunto" role="alert" className="mt-1.5 text-xs text-red-400">{errores.asunto}</p>}
          </div>
          <div>
            <label htmlFor="descripcion" className={ETIQUETA}>Descripción</label>
            <textarea
              id="descripcion" name="descripcion" ref={descripcionRef} rows="3" autoComplete="off" placeholder="Desde cuándo ocurre, qué mensaje aparece, qué estabas haciendo…"
              aria-invalid={!!errores.descripcion} aria-describedby={errores.descripcion ? 'error-descripcion' : undefined}
              value={descripcion} onChange={(e) => { setDescripcion(e.target.value); quitarError('descripcion'); }} className={`${CAMPO} resize-none aria-invalid:border-red-500`}
            />
            {errores.descripcion && <p id="error-descripcion" role="alert" className="mt-1.5 text-xs text-red-400">{errores.descripcion}</p>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="nueva-categoria" className={ETIQUETA}>Categoría</label>
              <select id="nueva-categoria" value={categoria} onChange={(e) => { setCategoria(e.target.value); setSubcategoria(''); setElemento(''); }} className={CAMPO}>
                <option value="">Elige una categoría</option>
                {categoriasActivas.map(c => <option key={c.id || c.nombre} value={c.nombre}>{textoDeCatalogo(c.nombre)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="nueva-subcategoria" className={ETIQUETA}>Subcategoría</label>
              <select id="nueva-subcategoria" value={subcategoria} disabled={subcategorias.length === 0} onChange={(e) => { setSubcategoria(e.target.value); setElemento(''); }} className={CAMPO}>
                <option value="">{categoria && subcategorias.length === 0 ? 'Sin subcategorías' : 'Elige una subcategoría'}</option>
                {subcategorias.map(s => <option key={s.id || s.nombre} value={s.nombre}>{textoDeCatalogo(s.nombre)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="nueva-elemento" className={ETIQUETA}>Elemento</label>
              <select id="nueva-elemento" value={elemento} disabled={elementos.length === 0} onChange={(e) => setElemento(e.target.value)} className={CAMPO}>
                <option value="">{subcategoria && elementos.length === 0 ? 'Sin elementos' : 'Elige un elemento'}</option>
                {elementos.map(el => <option key={el.id || el.nombre} value={el.nombre}>{textoDeCatalogo(el.nombre)}</option>)}
              </select>
            </div>
          </div>
          <ArticulosSugeridos articulos={articulos} texto={`${asunto} ${descripcion} ${subcategoria} ${elemento}`} onVotar={onVotarArticulo} onResuelto={onResuelto} />
        </Bloque>

        <Bloque titulo="¿Dónde ocurre?">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="nueva-campana" className={ETIQUETA}>Campaña</label>
              <select id="nueva-campana" value={campanaId} onChange={(e) => { setCampanaId(e.target.value); setEquipos([]); }} className={CAMPO}>
                <option value="">Elige una campaña</option>
                {centinela.campanas.map(c => <option key={c.idcamp} value={c.idcamp}>{c.nombre}</option>)}
              </select>
            </div>
            <div>
              <p className={ETIQUETA}>Reporta</p>
              <p className="px-3 py-2.5 rounded-lg border border-slate-700 text-sm text-slate-300 truncate">{nombrePresentable(user?.name)}</p>
            </div>
          </div>
          <SelectorEquipos equipos={equiposDeCampana} elegidos={equipos} onCambiar={setEquipos} hayCampana={!!campanaId} />
          <CampoArchivo id="nueva-archivo" onCambiar={setArchivo} onError={(problema) => problema && avisar(problema, 'error')} />
        </Bloque>

        {!esCliente && (
          <Bloque titulo="¿Quién la atiende?">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="nueva-grupo" className={ETIQUETA}>Grupo</label>
                <select id="nueva-grupo" value={grupo} onChange={(e) => { setGrupo(e.target.value); setTecnico('Sin Asignar'); }} className={CAMPO}>
                  <option value="">Soporte técnico (predeterminado)</option>
                  {grupos.map(g => <option key={g} value={g}>{textoDeCatalogo(g)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="nueva-tecnico" className={ETIQUETA}>Técnico</label>
                <select id="nueva-tecnico" value={tecnico} onChange={(e) => { setTecnico(e.target.value); if (e.target.value !== 'Sin Asignar' && estatus === 'Abierto') setEstatus('En Proceso'); }} className={CAMPO}>
                  <option value="Sin Asignar">Sin asignar</option>
                  {(usuariosPorGrupo[grupo] || []).map(t => <option key={t} value={t}>{nombrePresentable(t)}</option>)}
                </select>
                {!grupo && <p className="mt-1.5 text-xs text-slate-500">Elige un grupo para ver a sus técnicos.</p>}
              </div>
              <div>
                <label htmlFor="nueva-estatus" className={ETIQUETA}>Estado</label>
                <select id="nueva-estatus" value={estatus} onChange={(e) => setEstatus(e.target.value)} className={CAMPO}>
                  <option value="Abierto">Abierto</option>
                  <option value="En Proceso">En proceso</option>
                  <option value="Cerrado">Cerrado</option>
                </select>
              </div>
              <div>
                <label htmlFor="nueva-prioridad" className={ETIQUETA}>Prioridad</label>
                <select id="nueva-prioridad" value={prioridad} onChange={(e) => setPrioridad(e.target.value)} className={CAMPO}>
                  <option value="">Según la falla</option>
                  {PRIORIDADES.map(p => <option key={p.clave} value={p.clave}>{p.texto}</option>)}
                </select>
              </div>
            </div>
          </Bloque>
        )}

        <div className="flex justify-end gap-2 pt-5 border-t border-slate-700">
          <button type="button" onClick={cancelar} className={BOTON_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={enviando} className={BOTON_PRIMARIO}>{enviando ? 'Guardando…' : 'Guardar solicitud'}</button>
        </div>
      </form>
    </div>
  );
}

export default NuevaSolicitudView;
