import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import AsistenteTipificacionView from './AsistenteTipificacionView';
import { useAvisos } from '../components/Avisos';
import EscCierra from '../components/EscCierra';
import { validarAdjunto, TIPOS_ADJUNTO } from '../utils/adjuntos';

function NuevaSolicitudView({ user, usuarios = [], grupos = [], usuariosPorGrupo = {}, categorias = [], onVolver, onGuardar }) {
  const rolUsuarioForm = (user?.role || user?.nivel || '').toLowerCase();
  const esClienteForm = rolUsuarioForm === 'client' || rolUsuarioForm === 'cliente';
  const [estado, setEstado] = useState('ABIERTO');
  const [grupo, setGrupo] = useState('');
  const [usuarioAsignado, setUsuarioAsignado] = useState('Sin Asignar');
  
  // 1. Filtrado seguro de Categorías, Subcategorías y Elementos activos
  const categoriasActivas = (categorias || []).filter(
    c => (c.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO'
  );
  const [categoria, setCategoria] = useState('');
  
  const categoriaObj = categoriasActivas.find(c => c.nombre === categoria);
  const subcategoriasDisponibles = categoriaObj 
    ? (categoriaObj.subcategorias || []).filter(s => (s.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO') 
    : [];
  const [subCategoria, setSubCategoria] = useState('');

  const subcategoriaObj = subcategoriasDisponibles.find(s => s.nombre === subCategoria);
  const elementosDisponibles = subcategoriaObj 
    ? (subcategoriaObj.elementos || []).filter(el => (el.estatus || 'ACTIVO').toUpperCase() === 'ACTIVO') 
    : [];
  const [elemento, setElemento] = useState('');

  const [isAsistenteOpen, setIsAsistenteOpen] = useState(true);

  // Estados dinámicos para Campañas y Equipos desde MySQL (Centinela)
  const [campanasBD, setCampanasBD] = useState([]);
  const [equiposBD, setEquiposBD] = useState([]);

  const [areaCliente, setAreaCliente] = useState('');
  const [campanaSeleccionadaId, setCampanaSeleccionadaId] = useState('');
  const [nombreCliente, setNombreCliente] = useState('');
  const [asunto, setAsunto] = useState('');
  const [descripcion, setDescripcion] = useState('');

  const [equiposSeleccionados, setEquiposSeleccionados] = useState([]);
  // Valores internos por defecto para MySQL (sin mostrar selectores en pantalla)
  const [nivel] = useState('Bajo');
  const [modo] = useState('WEB');
  const [archivo, setArchivo] = useState(null);
  const [enviando, setEnviando] = useState(false); // <--- Candado anti-doble clic
  const { avisar, confirmar } = useAvisos();
  const [errores, setErrores] = useState({});
  const asuntoRef = useRef(null);
  const descripcionRef = useRef(null);

  // Hay datos escritos que se perderían al salir
  const hayCambiosSinGuardar = !enviando && (asunto.trim() !== '' || descripcion.trim() !== '' || equiposSeleccionados.length > 0 || !!archivo);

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

  const tecnicosDisponibles = usuariosPorGrupo[grupo] || [];

  const cargarDatosCentinela = async () => {
    try {
      const res = await fetch('/api/centinela/datos');
      const data = await res.json();
      if (data.campanas) setCampanasBD(data.campanas);
      if (data.equipos) setEquiposBD(data.equipos);
    } catch (err) {
      console.error("Error al cargar datos de centinela:", err);
    }
  };

  useEffect(() => {
    cargarDatosCentinela();
  }, []);

  const listaEquiposActuales = equiposBD
    .filter(eq => String(eq.idcamp) === String(campanaSeleccionadaId))
    .map(eq => eq.equipo);

  useEffect(() => {
    if (user && user.name) {
      const usuarioEnBD = usuarios.find(
        u => `${u.nombre || ''} ${u.paterno || ''}`.trim().toLowerCase() === user.name.toLowerCase() || u.username === user.username
      );
      if (usuarioEnBD) {
        setNombreCliente(`${usuarioEnBD.nombre || ''} ${usuarioEnBD.paterno || ''}`.trim());
      } else {
        setNombreCliente(user.name);
      }
    }
  }, [user, usuarios, campanasBD]);

  const handleCambioCampana = (e) => {
    const idCamp = e.target.value;
    setCampanaSeleccionadaId(idCamp);
    const campObj = campanasBD.find(c => String(c.idcamp) === String(idCamp));
    setAreaCliente(campObj ? campObj.nombre : '');
    setEquiposSeleccionados([]);
  };

  const handleCambioCategoria = (e) => {
    setCategoria(e.target.value);
    setSubCategoria('');
    setElemento('');
  };

  const handleCambioSubcategoria = (e) => {
    setSubCategoria(e.target.value);
    setElemento('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (enviando) return; // Bloquear si ya se está enviando
    if (!validar()) return;
    setEnviando(true);

    try {
      // Consultar el total de tickets de hoy para asignar el consecutivo correcto (#DDMMYYNN)
      const resContar = await fetch('/api/tickets/contar-hoy');
      const dataContar = await resContar.json();
      const totalHoy = (dataContar.totalHoy || 0) + 1;

      const ahora = new Date();
      const dd = String(ahora.getDate()).padStart(2, '0');
      const mm = String(ahora.getMonth() + 1).padStart(2, '0');
      const yy = String(ahora.getFullYear()).slice(-2);
      
      const nuevoFolio = `${dd}${mm}${yy}${String(totalHoy).padStart(2, '0')}`;
      const fechaHoy = dataContar.fechaHoy || ahora.toISOString().split('T')[0];

      let colorEstatus = 'bg-green-500';
      if (estado === 'EN PROCESO') colorEstatus = 'bg-orange-500';
      if (estado === 'CERRADO') colorEstatus = 'bg-red-500';

      const campObj = campanasBD.find(c => String(c.idcamp) === String(campanaSeleccionadaId));

      const ticketNuevo = {
        folio: nuevoFolio,
        notas: [],
        estatus: estado === 'ABIERTO' ? 'Abierto' : (estado === 'EN PROCESO' ? 'En Proceso' : 'Cerrado'),
        colorEstatus: colorEstatus,
        tecnico: usuarioAsignado,
        creador: nombreCliente || user?.name || 'VALERIA GOMEZ',
        asunto: asunto,
        descripcion: descripcion,
        campana: campObj ? campObj.nombre : (areaCliente || 'General'),
        equipo: equiposSeleccionados.length > 0 ? equiposSeleccionados.join(', ') : 'Ninguno',
        nivel: nivel,
        modo: modo,
        fecha: fechaHoy,
        grupo: grupo || 'Soporte Técnico',
        categoria: categoria || 'GENERAL',
        subcategoria: subCategoria || '',
        elemento: elemento || '',
        resolucion: '',
        archivo: archivo || null,
        tipo_solicitud: 'REPORTE'
      };

      onGuardar(ticketNuevo);
    } catch (error) {
      console.error("Error al generar folio:", error);
      setEnviando(false);
    }
  };

  return (
    <div className="animate-fade-in max-w-7xl mx-auto space-y-6 text-slate-200">
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-slate-800 p-6 rounded-2xl border border-slate-700 shadow-xl">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Asistente de Solicitud Nueva</h1>
          <p className="text-slate-400 text-sm mt-1">Registro guiado de incidencias y soporte técnico</p>
        </div>

        <div className="flex items-center gap-3">
          <button 
            type="button" 
            onClick={() => { cargarDatosCentinela(); setIsAsistenteOpen(true); }} 
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2.5 rounded-xl font-medium text-xs transition-colors flex items-center gap-2 cursor-pointer"
          >
            Abrir asistente guiado
          </button>
          <button 
            type="button" 
            onClick={onVolver} 
            className="bg-slate-700 hover:bg-slate-600 text-slate-200 px-4 py-2.5 rounded-xl font-medium text-xs shadow transition-colors border border-slate-600 cursor-pointer"
          >
            Regresar
          </button>
        </div>
      </div>

      {isAsistenteOpen && createPortal(
        <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex justify-center items-center z-50 p-4 animate-fade-in">
          <div role="dialog" aria-modal="true" aria-label="Asistente guiado de solicitud" className="max-w-4xl w-full flex justify-center">
            <EscCierra onCerrar={() => setIsAsistenteOpen(false)} />
            <AsistenteTipificacionView
              categorias={categoriasActivas}
              campanas={campanasBD}
              equipos={equiposBD}
              user={user}
              usuarios={usuarios}
              onGuardarTicket={(ticketNuevo) => {
                setIsAsistenteOpen(false);
                onGuardar(ticketNuevo);
              }}
              onCancelar={() => {
                setIsAsistenteOpen(false);
              }}
            />
          </div>
        </div>,
        document.body
      )}

      <div className="bg-slate-800 rounded-2xl shadow-xl border border-slate-700 p-6">
        <form onSubmit={handleSubmit} noValidate className="space-y-6">
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-slate-900/60 p-6 rounded-xl border border-slate-700">
            {!esClienteForm && (
            <div className="space-y-4">
              <div>
                <label htmlFor="nuevasolicitud-campo-1" className="block text-xs font-medium text-slate-300 mb-1.5">Estado:</label>
                <select id="nuevasolicitud-campo-1" value={estado} onChange={(e) => setEstado(e.target.value)} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="ABIERTO">ABIERTO</option>
                  <option value="EN PROCESO">EN PROCESO</option>
                  <option value="CERRADO">CERRADO</option>
                </select>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-2" className="block text-xs font-medium text-slate-300 mb-1.5">Grupo Asignado:</label>
                <select id="nuevasolicitud-campo-2" value={grupo} onChange={(e) => { setGrupo(e.target.value); setUsuarioAsignado('Sin Asignar'); }} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="">Seleccione Grupo</option>
                  {grupos.map((g, idx) => (
                    <option key={idx} value={g}>{g}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-3" className="block text-xs font-medium text-slate-300 mb-1.5">Técnico / Usuario asignado:</label>
                <select id="nuevasolicitud-campo-3" value={usuarioAsignado} onChange={(e) => setUsuarioAsignado(e.target.value)} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="Sin Asignar">Sin Asignar</option>
                  {tecnicosDisponibles.map((tec, idx) => (
                    <option key={idx} value={tec}>{tec}</option>
                  ))}
                </select>
              </div>
            </div>
            )}

            <div className="space-y-4">
              <div className="flex justify-between items-center mb-1">
                <label className="block text-xs font-medium text-slate-300">Categorización del Ticket:</label>
                <button
                  type="button"
                  onClick={() => { cargarDatosCentinela(); setIsAsistenteOpen(true); }}
                  className="bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-colors border border-indigo-500/40 flex items-center gap-1.5 shadow cursor-pointer"
                >
                  Abrir asistente guiado
                </button>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-4" className="block text-xs font-medium text-slate-400 mb-1">Categoría:</label>
                <select id="nuevasolicitud-campo-4" value={categoria} onChange={handleCambioCategoria} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="">Seleccione Categoría</option>
                  {categoriasActivas.map((cat, idx) => (
                    <option key={cat.id || idx} value={cat.nombre}>{cat.nombre}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-5" className="block text-xs font-medium text-slate-400 mb-1">Sub-Categoría:</label>
                <select id="nuevasolicitud-campo-5" value={subCategoria} onChange={handleCambioSubcategoria} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="">Seleccione Sub-Categoría</option>
                  {subcategoriasDisponibles.map((sub, idx) => (
                    <option key={sub.id || idx} value={sub.nombre}>{sub.nombre}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-6" className="block text-xs font-medium text-slate-400 mb-1">Elemento:</label>
                <select id="nuevasolicitud-campo-6" value={elemento} onChange={(e) => setElemento(e.target.value)} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="">Seleccione Elemento</option>
                  {elementosDisponibles.map((elem, idx) => (
                    <option key={elem.id || idx} value={elem.nombre}>{elem.nombre}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <h2 className="text-lg font-semibold text-white border-b border-slate-700 pb-2">Información del Cliente</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label htmlFor="nuevasolicitud-campo-7" className="block text-xs font-medium text-slate-300 mb-1.5">Área (Campaña):</label>
                <select id="nuevasolicitud-campo-7" value={campanaSeleccionadaId} onChange={handleCambioCampana} className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors">
                  <option value="">Seleccione Campaña</option>
                  {campanasBD.map((camp) => (
                    <option key={camp.idcamp} value={camp.idcamp}>{camp.nombre}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nuevasolicitud-campo-8" className="block text-xs font-medium text-slate-300 mb-1.5">Nombre (Usuario Logueado):</label>
                <input id="nuevasolicitud-campo-8" 
                  type="text" 
                  value={nombreCliente} 
                  readOnly 
                  className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-indigo-300 font-medium text-sm outline-none cursor-not-allowed"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4 pt-2">
            <div>
              <label htmlFor="asunto" className="block text-xs font-medium text-slate-300 mb-1.5">Asunto:</label>
              <input 
                id="asunto"
                name="asunto"
                ref={asuntoRef}
                type="text" 
                autoComplete="off"
                aria-invalid={!!errores.asunto}
                aria-describedby={errores.asunto ? 'error-asunto' : undefined}
                placeholder="Breve resumen del problema…"
                value={asunto}
                onChange={(e) => { setAsunto(e.target.value); if (errores.asunto) setErrores(prev => ({ ...prev, asunto: undefined })); }}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 transition-colors aria-invalid:border-red-500"
              />
              {errores.asunto && <p id="error-asunto" role="alert" className="mt-1.5 text-xs text-red-400">{errores.asunto}</p>}
            </div>

            <div>
              <label htmlFor="descripcion" className="block text-xs font-medium text-slate-300 mb-1.5">Descripción:</label>
              <textarea 
                id="descripcion"
                name="descripcion"
                ref={descripcionRef}
                rows="3" 
                autoComplete="off"
                aria-invalid={!!errores.descripcion}
                aria-describedby={errores.descripcion ? 'error-descripcion' : undefined}
                placeholder="Detalla los síntomas o pasos para reproducir el fallo…"
                value={descripcion}
                onChange={(e) => { setDescripcion(e.target.value); if (errores.descripcion) setErrores(prev => ({ ...prev, descripcion: undefined })); }}
                className="w-full px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500 resize-none transition-colors aria-invalid:border-red-500"
              ></textarea>
              {errores.descripcion && <p id="error-descripcion" role="alert" className="mt-1.5 text-xs text-red-400">{errores.descripcion}</p>}
            </div>
          </div>

          <div className="pt-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Equipo / Nodo (Seleccione uno o más):</label>
            <div className="w-full h-36 overflow-y-auto px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm space-y-1.5">
              {listaEquiposActuales.length === 0 ? (
                <span className="text-slate-500 italic text-xs">Seleccione una campaña para ver los equipos disponibles</span>
              ) : (
                listaEquiposActuales.map((eq, idx) => {
                  const isSelected = equiposSeleccionados.includes(eq);
                  return (
                    <label key={idx} className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/80 p-1.5 rounded transition-colors">
                      <input 
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setEquiposSeleccionados([...equiposSeleccionados, eq]);
                          } else {
                            setEquiposSeleccionados(equiposSeleccionados.filter(item => item !== eq));
                          }
                        }}
                        className="rounded bg-slate-900 border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer w-4 h-4"
                      />
                      <span className="text-xs text-slate-200 font-mono">{eq}</span>
                    </label>
                  );
                })
              )}
            </div>
            <p className="text-xs text-indigo-400 mt-1 font-medium">
              Seleccionados ({equiposSeleccionados.length}): {equiposSeleccionados.length > 0 ? equiposSeleccionados.join(', ') : 'Ninguno'}
            </p>
          </div>

          <div className="pt-2">
            <label htmlFor="nuevasolicitud-campo-9" className="block text-xs font-medium text-slate-300 mb-1.5">Adjuntar Archivo:</label>
            <input id="nuevasolicitud-campo-9" 
              type="file" 
              accept={TIPOS_ADJUNTO}
              onChange={(e) => { const f = e.target.files[0]; const problema = validarAdjunto(f); if (problema) { avisar(problema, 'error'); e.target.value = ''; setArchivo(null); } else setArchivo(f || null); }}
              className="text-xs text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-bold file:bg-slate-700 file:text-slate-200 hover:file:bg-slate-600 cursor-pointer bg-slate-900/60 p-2 rounded-xl border border-slate-700 w-full" 
            />
          </div>

          <div className="flex justify-end gap-3 pt-6 border-t border-slate-700">
            <button 
              type="button" 
              onClick={cancelar} 
              className="bg-slate-700 hover:bg-slate-600 text-slate-200 px-5 py-2.5 rounded-xl font-bold text-sm transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button 
              type="submit" 
              disabled={enviando}
              className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-xl font-bold text-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {enviando ? 'Guardando…' : 'Guardar solicitud'}
            </button>
          </div>

        </form>
      </div>
    </div>
  );
}

export default NuevaSolicitudView;
