import React, { useCallback, useEffect, useState } from 'react';
import { Bug, Lightbulb, MessageSquare, Reply, Trash2 } from 'lucide-react';
import { EstadoVacio, Esqueleto } from '../components/Estados';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import { fechaLegible } from '../utils/fechas';
import { nombrePresentable } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, BOTON_ICONO, BOTON_ICONO_PELIGRO, CAMPO, ETIQUETA } from '../utils/estilos';

const TIPOS = {
  SUGERENCIA: { texto: 'Sugerencia', icono: Lightbulb, color: 'text-amber-400', ejemplo: '¿Qué te gustaría ver o cambiar en el portal?' },
  ERROR: { texto: 'Error del portal', icono: Bug, color: 'text-red-400', ejemplo: '¿En qué pantalla estabas y qué pasó?' }
};
const ESTADOS = {
  PENDIENTE: { texto: 'Pendiente', clase: 'bg-slate-500/10 text-slate-300 border-slate-500/25' },
  REVISADO: { texto: 'En revisión', clase: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25' },
  APLICADO: { texto: 'Aplicado', clase: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' }
};

const pedir = async (url, opciones) => {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opciones }).catch(() => null);
  if (!res) throw new Error('No hay conexión con el servidor. Intenta de nuevo.');
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(datos.error || 'No se pudo completar la acción.');
  return datos;
};

function BuzonSugerenciasView({ user }) {
  const { avisar, confirmar } = useAvisos();
  const [registros, setRegistros] = useState(null); // null mientras carga
  const [tipo, setTipo] = useState('SUGERENCIA');
  const [mensaje, setMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [filtro, setFiltro] = useState('TODOS');
  const [respondiendo, setRespondiendo] = useState(null); // { id, texto, estatus }

  const rol = (user?.role || user?.nivel || '').toLowerCase();
  const esAdmin = rol === 'support' || rol === 'administrador' || rol === 'admin';

  // El servidor ya entrega solo lo que corresponde: a cada quien lo suyo y a soporte todo
  const cargar = useCallback(async () => {
    try {
      const datos = await pedir('/api/buzon');
      setRegistros(Array.isArray(datos) ? datos : []);
    } catch (e) {
      setRegistros(prev => prev || []);
      avisar('No se pudieron cargar los comentarios. Revisa tu conexión.', 'error');
    }
  }, [avisar]);
  useEffect(() => { cargar(); }, [cargar]);

  const enviar = async (e) => {
    e.preventDefault();
    if (!mensaje.trim() || enviando) return;
    setEnviando(true);
    try {
      await pedir('/api/buzon', { method: 'POST', body: JSON.stringify({ campana: user?.campana || 'General', tipo, mensaje: mensaje.trim() }) });
      setMensaje('');
      avisar('¡Gracias! Tu comentario ya le llegó al administrador.', 'exito');
      cargar();
    } catch (err) { avisar(err.message, 'error'); } finally { setEnviando(false); }
  };

  const guardarRespuesta = async (e) => {
    e.preventDefault();
    try {
      await pedir(`/api/buzon/${respondiendo.id}`, { method: 'PUT', body: JSON.stringify({ estatus: respondiendo.estatus, respuesta_admin: respondiendo.texto.trim() }) });
      setRespondiendo(null);
      avisar('Respuesta guardada.', 'exito');
      cargar();
    } catch (err) { avisar(err.message, 'error'); }
  };

  const eliminar = async (id) => {
    if (!(await confirmar('¿Eliminar este comentario del buzón?', { textoConfirmar: 'Eliminar' }))) return;
    try {
      await pedir(`/api/buzon/${id}`, { method: 'DELETE' });
      setRegistros(prev => prev.filter(r => r.id !== id));
    } catch (err) { avisar(err.message, 'error'); }
  };

  const lista = registros || [];
  const visibles = lista.filter(r => !esAdmin || filtro === 'TODOS' || r.tipo === filtro);

  return (
    <div className="animate-fade-in max-w-4xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Buzón" descripcion={esAdmin ? 'Ideas y errores del portal que reportan las personas. Cuando respondes, les llega un aviso.' : '¿Una idea para mejorar el portal o algo que no funcionó? Cuéntanos.'} />

      <form onSubmit={enviar} className="bg-slate-800 rounded-2xl border border-slate-700 p-5 sm:p-6 space-y-4">
        <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Tipo de comentario">
          {Object.entries(TIPOS).map(([clave, { texto, icono: Icono, color }]) => (
            <button key={clave} type="button" onClick={() => setTipo(clave)} aria-pressed={tipo === clave}
              className={`px-3.5 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer ${tipo === clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
              <Icono size={15} strokeWidth={1.75} className={tipo === clave ? color : ''} aria-hidden="true" /> {texto}
            </button>
          ))}
        </div>
        <textarea aria-label="Tu comentario" rows="3" required value={mensaje} onChange={(e) => setMensaje(e.target.value)} placeholder={TIPOS[tipo].ejemplo} className={`${CAMPO} resize-none`} />
        <div className="flex justify-end">
          <button type="submit" disabled={enviando || !mensaje.trim()} className={BOTON_PRIMARIO}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        </div>
      </form>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-white tracking-tight">{esAdmin ? 'Comentarios recibidos' : 'Lo que has enviado'}</h2>
          {esAdmin && (
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Filtrar comentarios">
              {[['TODOS', 'Todos'], ['SUGERENCIA', 'Sugerencias'], ['ERROR', 'Errores']].map(([clave, texto]) => (
                <button key={clave} type="button" onClick={() => setFiltro(clave)} aria-pressed={filtro === clave}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${filtro === clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
                  {texto} <span className="tabular-nums text-slate-400">{clave === 'TODOS' ? lista.length : lista.filter(r => r.tipo === clave).length}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {registros === null ? <Esqueleto className="h-28" /> : visibles.length === 0 ? (
          <div className="bg-slate-800 rounded-2xl border border-slate-700">
            <EstadoVacio compacto icono={MessageSquare} titulo="Aún no hay comentarios" descripcion={esAdmin ? 'Las sugerencias y los errores que reporten aparecerán aquí.' : 'Lo que envíes, y su respuesta, aparecerá aquí.'} />
          </div>
        ) : visibles.map(r => {
          const { texto, icono: Icono, color } = TIPOS[r.tipo] || { texto: 'Comentario', icono: MessageSquare, color: 'text-slate-400' };
          const estado = ESTADOS[r.estatus] || ESTADOS.PENDIENTE;
          const editando = respondiendo?.id === r.id;
          return (
            <article key={r.id} className="bg-slate-800 rounded-2xl border border-slate-700 p-5">
              <div className="flex items-start gap-3">
                <Icono size={18} strokeWidth={1.75} className={`mt-0.5 shrink-0 ${color}`} aria-label={texto} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-slate-100 whitespace-pre-line break-words leading-relaxed">{r.mensaje}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2.5 text-xs text-slate-400">
                    <span className={`px-2.5 py-0.5 rounded-full font-medium border ${estado.clase}`}>{estado.texto}</span>
                    {esAdmin && <span>{nombrePresentable(r.usuario)}{r.campana ? `, ${r.campana}` : ''}</span>}
                    <span>{fechaLegible(r.fecha_creacion, { hora: true })}</span>
                  </div>
                </div>
                {esAdmin && (
                  <div className="flex shrink-0 -mr-2 -mt-1">
                    <button type="button" title="Responder" aria-label="Responder o cambiar el estado" aria-expanded={editando} className={BOTON_ICONO}
                      onClick={() => setRespondiendo(editando ? null : { id: r.id, texto: r.respuesta_admin || '', estatus: !r.estatus || r.estatus === 'PENDIENTE' ? 'REVISADO' : r.estatus })}>
                      <Reply size={16} strokeWidth={1.75} />
                    </button>
                    <button type="button" onClick={() => eliminar(r.id)} title="Eliminar" aria-label="Eliminar comentario" className={BOTON_ICONO_PELIGRO}><Trash2 size={16} strokeWidth={1.75} /></button>
                  </div>
                )}
              </div>

              {r.respuesta_admin && !editando && (
                <div className="mt-4 sm:ml-[1.875rem] rounded-xl bg-slate-900 border border-slate-700 px-4 py-3">
                  <p className="text-xs text-slate-400">Respuesta del administrador</p>
                  <p className="text-sm text-slate-200 mt-1 whitespace-pre-line break-words">{r.respuesta_admin}</p>
                </div>
              )}

              {editando && (
                <form onSubmit={guardarRespuesta} className="mt-4 sm:ml-[1.875rem] space-y-3 animate-fade-in">
                  <div>
                    <label htmlFor="buzon-respuesta" className={ETIQUETA}>Respuesta</label>
                    <textarea id="buzon-respuesta" rows="2" autoFocus value={respondiendo.texto} onChange={(e) => setRespondiendo(prev => ({ ...prev, texto: e.target.value }))} className={`${CAMPO} resize-none`} />
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-40">
                      <label htmlFor="buzon-estatus" className={ETIQUETA}>Estado</label>
                      <select id="buzon-estatus" value={respondiendo.estatus} onChange={(e) => setRespondiendo(prev => ({ ...prev, estatus: e.target.value }))} className={CAMPO}>
                        {Object.entries(ESTADOS).map(([clave, e]) => <option key={clave} value={clave}>{e.texto}</option>)}
                      </select>
                    </div>
                    <button type="button" onClick={() => setRespondiendo(null)} className={`${BOTON_SECUNDARIO} ml-auto`}>Cancelar</button>
                    <button type="submit" className={BOTON_PRIMARIO}>Guardar</button>
                  </div>
                </form>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}

export default BuzonSugerenciasView;
