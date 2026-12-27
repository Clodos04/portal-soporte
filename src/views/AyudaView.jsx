import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronRight, CloudOff, Pencil, Plus, Search, SearchX, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import Encabezado from '../components/Encabezado';
import Ventana from '../components/Ventana';
import TextoArticulo from '../components/TextoArticulo';
import { EstadoVacio, Esqueleto } from '../components/Estados';
import { useAvisos } from '../components/Avisos';
import { buscarArticulos, porCategoria } from '../utils/ayuda';
import { fechaLegible } from '../utils/fechas';
import { nombrePresentable } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const pedir = async (url, metodo, cuerpo) => {
  try {
    const res = await fetch(url, { method: metodo, ...(cuerpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {}) });
    const datos = await res.json().catch(() => ({}));
    return res.ok ? { ok: true, datos } : { ok: false, error: datos.error || 'No se pudo guardar el cambio.' };
  } catch { return { ok: false, error: 'No se pudo guardar el cambio. Revisa tu conexión.' }; }
};

function FormularioArticulo({ articulo, categorias, onGuardado, onCerrar }) {
  const { avisar, confirmar } = useAvisos();
  const inicial = { titulo: articulo?.titulo || '', categoria: articulo?.categoria || '', contenido: articulo?.contenido || '', palabras: articulo?.palabras || '', publicado: articulo ? articulo.publicado : true };
  const [datos, setDatos] = useState(inicial);
  const [verPrevia, setVerPrevia] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo) => (e) => setDatos(prev => ({ ...prev, [campo]: e.target.value }));
  const conCambios = Object.keys(inicial).some(c => datos[c] !== inicial[c]);
  const listo = datos.titulo.trim().length >= 4 && datos.contenido.trim().length >= 10;

  const cerrar = async () => {
    if (conCambios && !(await confirmar('Hay cambios sin guardar en este artículo. ¿Salir y descartarlos?', { textoConfirmar: 'Descartar' }))) return;
    onCerrar();
  };
  const guardar = async (e) => {
    e.preventDefault();
    if (guardando || !listo) return;
    setGuardando(true);
    const res = await pedir(articulo ? `/api/ayuda/${articulo.id}` : '/api/ayuda', articulo ? 'PUT' : 'POST', datos);
    setGuardando(false);
    if (!res.ok) { avisar(res.error, 'error'); return; }
    avisar(articulo ? 'Artículo actualizado.' : 'Artículo creado.', 'exito');
    onGuardado(articulo?.id || res.datos.id);
  };

  return (
    <Ventana titulo={articulo ? 'Editar artículo' : 'Nuevo artículo'} onCerrar={cerrar} ancho="max-w-2xl">
      <form onSubmit={guardar} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="articulo-titulo" className={ETIQUETA}>Título</label>
            <input id="articulo-titulo" type="text" maxLength={150} autoFocus autoComplete="off" value={datos.titulo} onChange={cambiar('titulo')} placeholder="Como lo preguntaría un asesor" className={CAMPO} />
          </div>
          <div>
            <label htmlFor="articulo-categoria" className={ETIQUETA}>Categoría</label>
            <input id="articulo-categoria" type="text" maxLength={60} list="articulo-categorias" autoComplete="off" value={datos.categoria} onChange={cambiar('categoria')} placeholder="General" className={CAMPO} />
            <datalist id="articulo-categorias">{categorias.map(c => <option key={c} value={c} />)}</datalist>
          </div>
        </div>
        <div>
          <div className="flex items-end justify-between gap-3 mb-1.5">
            <label htmlFor="articulo-contenido" className={`${ETIQUETA} !mb-0`}>Contenido</label>
            <button type="button" onClick={() => setVerPrevia(v => !v)} aria-pressed={verPrevia} className="text-xs font-medium text-indigo-300 hover:text-white cursor-pointer">{verPrevia ? 'Seguir escribiendo' : 'Ver cómo queda'}</button>
          </div>
          {verPrevia
            ? <div className="rounded-lg border border-slate-700 bg-slate-900 p-4 min-h-64 max-h-80 overflow-y-auto"><TextoArticulo contenido={datos.contenido || 'Todavía no hay nada escrito.'} /></div>
            : <textarea id="articulo-contenido" rows="12" maxLength={10000} value={datos.contenido} onChange={cambiar('contenido')} aria-describedby="articulo-formato" placeholder={'1. Primer paso\n2. Segundo paso'} className={`${CAMPO} leading-relaxed`} />}
          <p id="articulo-formato" className="mt-1.5 text-xs text-slate-400">Empieza una línea con «1.» para hacer pasos numerados o con «-» para una lista. Deja una línea en blanco entre párrafos.</p>
        </div>
        <div>
          <label htmlFor="articulo-palabras" className={ETIQUETA}>Palabras para encontrarlo (opcional)</label>
          <input id="articulo-palabras" type="text" maxLength={300} autoComplete="off" value={datos.palabras} onChange={cambiar('palabras')} placeholder="Otras formas en que lo dirían: audio, micrófono, bocina" className={CAMPO} />
        </div>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" checked={datos.publicado} onChange={(e) => setDatos(prev => ({ ...prev, publicado: e.target.checked }))} className="w-4 h-4 mt-0.5 accent-indigo-500 cursor-pointer" />
          <span className="text-sm text-slate-200">Publicado<span className="block text-xs text-slate-400 mt-0.5">Si lo desmarcas queda como borrador y solo lo ve soporte.</span></span>
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={cerrar} className={BOTON_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={guardando || !listo || (!!articulo && !conCambios)} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : articulo ? 'Guardar cambios' : 'Crear artículo'}</button>
        </div>
      </form>
    </Ventana>
  );
}

const Borrador = () => <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium border border-amber-500/30 bg-amber-500/10 text-amber-300">Borrador</span>;
const textoVotos = (a) => (a.votosSi + a.votosNo === 0 ? 'Sin votos' : `${a.votosSi} de ${a.votosSi + a.votosNo} dicen que les sirvió`);

function Renglon({ articulo, esAdmin, onAbrir, conCategoria }) {
  return (
    <li>
      <button type="button" onClick={() => onAbrir(articulo.id)} className="group w-full text-left px-5 py-3.5 flex items-center gap-3 hover:bg-slate-700/30 transition-colors cursor-pointer">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-slate-100 group-hover:text-indigo-300 transition-colors">{articulo.titulo}</span>
          {(conCategoria || esAdmin) && <span className="block text-xs text-slate-400 mt-0.5">{[conCategoria && articulo.categoria, esAdmin && textoVotos(articulo)].filter(Boolean).join(' · ')}</span>}
        </span>
        {esAdmin && !articulo.publicado && <Borrador />}
        <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-slate-200" aria-hidden="true" />
      </button>
    </li>
  );
}

function Articulo({ articulo, esAdmin, onRegresar, onVotar, onEditar, onEliminar, onNuevaSolicitud }) {
  const opcion = (activa) => `${BOTON_SECUNDARIO} !px-3 !py-2 ${activa ? '!bg-indigo-600/20 !text-indigo-300 !border-indigo-500/50' : ''}`;
  return (
    <article className="bg-slate-800 rounded-2xl border border-slate-700">
      <header className="px-5 sm:px-8 pt-5 sm:pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onRegresar} className="-ml-2 px-2 py-1.5 rounded-lg inline-flex items-center gap-2 text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-700 transition-colors cursor-pointer"><ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /> Todos los artículos</button>
          {esAdmin && (
            <div className="flex gap-2 ml-auto">
              <button type="button" onClick={onEditar} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}><Pencil size={14} strokeWidth={1.75} aria-hidden="true" /> Editar</button>
              <button type="button" onClick={onEliminar} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5 hover:!text-red-400`}><Trash2 size={14} strokeWidth={1.75} aria-hidden="true" /> Eliminar</button>
            </div>
          )}
        </div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight mt-5 text-balance">{articulo.titulo}</h1>
        <p className="flex flex-wrap items-center gap-2 text-sm text-slate-400 mt-1.5">
          {[articulo.categoria, articulo.updated_at && `actualizado: ${fechaLegible(articulo.updated_at).toLowerCase()}`, esAdmin && articulo.autor && `por ${nombrePresentable(articulo.autor)}`].filter(Boolean).join(' · ')}
          {esAdmin && !articulo.publicado && <Borrador />}
        </p>
      </header>
      <div className="px-5 sm:px-8 py-6"><TextoArticulo contenido={articulo.contenido} /></div>
      <footer className="px-5 sm:px-8 py-5 border-t border-slate-700 flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="¿Te sirvió este artículo?">
          <span className="text-sm text-slate-300 mr-1">¿Te sirvió?</span>
          <button type="button" onClick={() => onVotar(true)} aria-pressed={articulo.miVoto === true} className={opcion(articulo.miVoto === true)}><ThumbsUp size={15} strokeWidth={1.75} aria-hidden="true" /> Sí</button>
          <button type="button" onClick={() => onVotar(false)} aria-pressed={articulo.miVoto === false} className={opcion(articulo.miVoto === false)}><ThumbsDown size={15} strokeWidth={1.75} aria-hidden="true" /> No</button>
          {esAdmin && <span className="text-xs text-slate-400 ml-1">{textoVotos(articulo)}</span>}
        </div>
        <div className="sm:ml-auto flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-300">{articulo.miVoto === true ? '¡Qué bueno! Gracias por avisar.' : '¿Sigue igual?'}</span>
          {articulo.miVoto !== true && <button type="button" onClick={onNuevaSolicitud} className={BOTON_PRIMARIO}>Crear solicitud</button>}
        </div>
      </footer>
    </article>
  );
}

// Centro de ayuda: cualquiera busca y lee; soporte además escribe, edita y ve qué artículos sirven.
export default function AyudaView({ user, ayuda, articuloId, onAbrir, onNuevaSolicitud }) {
  const { avisar, confirmar } = useAvisos();
  const { articulos, estado, recargar, votar } = ayuda;
  const esAdmin = user?.role === 'support';
  const [consulta, setConsulta] = useState('');
  const [editando, setEditando] = useState(null); // null | 'nuevo' | artículo
  const buscadorRef = useRef(null);

  const abierto = articuloId ? articulos.find(a => String(a.id) === String(articuloId)) : null;
  const buscando = consulta.trim() !== '';
  const resultados = useMemo(() => (buscando ? buscarArticulos(articulos, consulta) : []), [articulos, consulta, buscando]);
  const grupos = useMemo(() => porCategoria(articulos), [articulos]);

  useEffect(() => { window.scrollTo(0, 0); }, [articuloId]);

  const alVotar = async (util) => { if (!(await votar(abierto.id, util))) avisar('No se pudo guardar tu respuesta. Revisa tu conexión.', 'error'); };
  const eliminar = async () => {
    if (!(await confirmar(`¿Eliminar el artículo «${abierto.titulo}»? No se puede deshacer. Si solo quieres ocultarlo, edítalo y desmarca «Publicado».`))) return;
    const res = await pedir(`/api/ayuda/${abierto.id}`, 'DELETE');
    if (!res.ok) { avisar(res.error, 'error'); return; }
    avisar('Artículo eliminado.', 'exito');
    onAbrir(null);
    recargar();
  };

  const formulario = editando && (
    <FormularioArticulo
      articulo={editando === 'nuevo' ? null : editando}
      categorias={grupos.map(g => g.nombre)}
      onCerrar={() => setEditando(null)}
      onGuardado={async (id) => { setEditando(null); await recargar(); onAbrir(id); }}
    />
  );

  if (abierto) {
    return (
      <div className="max-w-4xl mx-auto animate-fade-in">
        <Articulo articulo={abierto} esAdmin={esAdmin} onRegresar={() => onAbrir(null)} onVotar={alVotar} onEditar={() => setEditando(abierto)} onEliminar={eliminar} onNuevaSolicitud={onNuevaSolicitud} />
        {formulario}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5 animate-fade-in">
      <Encabezado titulo="Centro de ayuda" descripcion={esAdmin ? 'Lo que escribas aquí lo pueden consultar todos antes de crear una solicitud.' : 'Soluciones rápidas a lo que más se reporta. Si no te sirve, crea una solicitud.'}>
        {esAdmin && <button type="button" onClick={() => setEditando('nuevo')} className={BOTON_PRIMARIO}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Nuevo artículo</button>}
      </Encabezado>

      <div className="relative">
        <Search size={18} strokeWidth={1.75} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true" />
        <input ref={buscadorRef} type="text" value={consulta} onChange={(e) => setConsulta(e.target.value)} autoComplete="off" aria-label="Buscar en la ayuda" placeholder="¿Qué está fallando? Por ejemplo: no se escucha la diadema"
          className="w-full pl-11 pr-11 py-3.5 rounded-2xl bg-slate-800 border border-slate-700 text-slate-100 placeholder-slate-500 text-sm outline-none focus:border-indigo-500 transition-colors" />
        {buscando && <button type="button" onClick={() => { setConsulta(''); buscadorRef.current?.focus(); }} aria-label="Borrar la búsqueda" className="absolute inset-y-0 right-0 flex items-center px-4 text-slate-400 hover:text-white cursor-pointer"><X size={16} strokeWidth={1.75} /></button>}
      </div>

      {articuloId && estado === 'listo' && <p role="status" className="text-sm text-slate-300">Ese artículo ya no existe. Aquí están los demás.</p>}

      {estado === 'cargando' ? (
        <div role="status" aria-label="Cargando artículos" className="grid sm:grid-cols-2 gap-5"><Esqueleto className="h-56" /><Esqueleto className="h-56" /></div>
      ) : estado === 'error' ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl"><EstadoVacio icono={CloudOff} titulo="No se pudo cargar la ayuda" descripcion="Revisa tu conexión a la red." accion="Reintentar" onAccion={recargar} /></div>
      ) : buscando ? (
        <section className="bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden" aria-live="polite">
          {resultados.length === 0
            ? <EstadoVacio icono={SearchX} titulo="Ningún artículo habla de eso" descripcion="Prueba con otras palabras o crea una solicitud para que un técnico te ayude." accion="Crear solicitud" onAccion={onNuevaSolicitud} />
            : <ul className="divide-y divide-slate-700">{resultados.map(a => <Renglon key={a.id} articulo={a} esAdmin={esAdmin} onAbrir={onAbrir} conCategoria />)}</ul>}
        </section>
      ) : articulos.length === 0 ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl">
          <EstadoVacio icono={BookOpen} titulo="Todavía no hay artículos" descripcion={esAdmin ? 'Escribe el primero: por ejemplo, la falla que más se repite.' : 'Cuando soporte publique uno, aparecerá aquí.'} accion={esAdmin ? 'Escribir artículo' : undefined} onAccion={() => setEditando('nuevo')} />
        </div>
      ) : (
        <div className="md:columns-2 gap-5">
          {grupos.map(g => (
            <section key={g.nombre} className="mb-5 break-inside-avoid bg-slate-800 border border-slate-700 rounded-2xl overflow-hidden">
              <h2 className="text-base font-semibold text-white tracking-tight px-5 pt-5 pb-2">{g.nombre}</h2>
              <ul className="divide-y divide-slate-700">{g.lista.map(a => <Renglon key={a.id} articulo={a} esAdmin={esAdmin} onAbrir={onAbrir} />)}</ul>
            </section>
          ))}
        </div>
      )}
      {formulario}
    </div>
  );
}
