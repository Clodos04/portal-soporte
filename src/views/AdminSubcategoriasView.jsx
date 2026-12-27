import React, { useState } from 'react';
import { ArrowLeft, FolderTree, ListTree, Plus } from 'lucide-react';
import { EstadoVacio } from '../components/Estados';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import Ventana from '../components/Ventana';
import { CampoEstado, CampoOpciones, CampoTexto, RenglonCatalogo } from '../components/Catalogo';
import { nuevoRegistro } from '../utils/catalogo';
import { textoDeCatalogo } from '../utils/texto';
import { PRIORIDADES } from '../utils/prioridad';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const OPCIONES_PRIORIDAD = PRIORIDADES.map(p => [p.clave, p.texto]);
const IMPACTOS = [['MENOR', 'Menor'], ['GENERAL', 'General'], ['SIGNIFICATIVO', 'Significativo'], ['CRITICO', 'Crítico']];
const nombreDe = (opciones, clave) => opciones.find(([c]) => c === clave)?.[1] || textoDeCatalogo(clave);

function FormularioSubcategoria({ subcategoria, onGuardar, onCerrar }) {
  const [nombre, setNombre] = useState(subcategoria?.nombre || '');
  const [estatus, setEstatus] = useState(subcategoria?.estatus || 'ACTIVO');
  return (
    <Ventana titulo={subcategoria ? 'Editar subcategoría' : 'Nueva subcategoría'} onCerrar={onCerrar}>
      <Formulario onCerrar={onCerrar} onGuardar={() => onGuardar({ nombre: nombre.trim().toUpperCase(), estatus })}>
        <CampoTexto id="subcategoria-nombre" etiqueta="Nombre" ejemplo="Por ejemplo, Diadema" valor={nombre} onCambiar={setNombre} />
        <CampoEstado id="subcategoria-estatus" valor={estatus} onCambiar={setEstatus} />
      </Formulario>
    </Ventana>
  );
}

function FormularioElemento({ elemento, onGuardar, onCerrar }) {
  const [nombre, setNombre] = useState(elemento?.nombre || '');
  const [prioridad, setPrioridad] = useState(elemento?.prioridad || 'MEDIA');
  const [impacto, setImpacto] = useState(elemento?.impacto || 'GENERAL');
  const [sla, setSla] = useState(elemento?.sla || '120');
  const [estatus, setEstatus] = useState(elemento?.estatus || 'ACTIVO');
  return (
    <Ventana titulo={elemento ? 'Editar elemento' : 'Nuevo elemento'} onCerrar={onCerrar}>
      <Formulario onCerrar={onCerrar} onGuardar={() => onGuardar({ nombre: nombre.trim().toUpperCase(), estatus, prioridad, impacto, sla })}>
        <CampoTexto id="elemento-nombre" etiqueta="Nombre" ejemplo="Por ejemplo, No se escucha" valor={nombre} onCambiar={setNombre} />
        <div className="grid grid-cols-2 gap-4">
          <CampoOpciones id="elemento-prioridad" etiqueta="Prioridad" valor={prioridad} onCambiar={setPrioridad} opciones={OPCIONES_PRIORIDAD} />
          <CampoOpciones id="elemento-impacto" etiqueta="Impacto" valor={impacto} onCambiar={setImpacto} opciones={IMPACTOS} />
        </div>
        <div>
          <label htmlFor="elemento-sla" className={ETIQUETA}>Tiempo de referencia (minutos)</label>
          <input id="elemento-sla" type="number" min="1" required value={sla} onChange={(e) => setSla(e.target.value)} className={`${CAMPO} tabular-nums`} />
          <p className="mt-1.5 text-xs text-slate-400">Es informativo: los tickets vencen según el SLA de la categoría.</p>
        </div>
        <CampoEstado id="elemento-estatus" valor={estatus} onCambiar={setEstatus} />
      </Formulario>
    </Ventana>
  );
}

// Cierra la ventana solo si el servidor guardó el cambio
function Formulario({ onGuardar, onCerrar, children }) {
  const [guardando, setGuardando] = useState(false);
  const enviar = async (e) => {
    e.preventDefault();
    if (guardando) return;
    setGuardando(true);
    if (await onGuardar()) onCerrar(); else setGuardando(false);
  };
  return (
    <form onSubmit={enviar} className="space-y-5">
      {children}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>Cancelar</button>
        <button type="submit" disabled={guardando} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  );
}

function AdminSubcategoriasView({ categoria, categorias, setCategorias, user, onBack }) {
  const { confirmar } = useAvisos();
  const [abierta, setAbierta] = useState(null); // id de la subcategoría cuyos elementos se ven
  const [editando, setEditando] = useState(null); // null, 'nuevo' o el registro del nivel que se está viendo

  const actual = categorias.find(c => c.id === categoria.id) || categoria;
  const subcategorias = actual.subcategorias || [];
  const subcategoria = subcategorias.find(s => s.id === abierta) || null;
  const elementos = subcategoria?.elementos || [];

  // Guardan la lista completa de subcategorías (o de elementos) y devuelven true si el servidor la aceptó
  const guardarSubs = (nuevas) => setCategorias(categorias.map(c => (c.id === actual.id ? { ...c, subcategorias: nuevas } : c)));
  const guardarElementos = (nuevos) => guardarSubs(subcategorias.map(s => (s.id === subcategoria.id ? { ...s, elementos: nuevos } : s)));

  const enElementos = !!subcategoria;
  const lista = enElementos ? elementos : subcategorias;
  const guardarLista = enElementos ? guardarElementos : guardarSubs;
  const guardar = (datos) => guardarLista(editando === 'nuevo'
    ? [...lista, { ...nuevoRegistro(lista, user), ...datos, ...(enElementos ? {} : { elementos: [] }) }]
    : lista.map(x => (x.id === editando.id ? { ...x, ...datos } : x)));

  const eliminar = async (item) => {
    const cuantos = (item.elementos || []).length;
    const aviso = !enElementos && cuantos > 0 ? ` También se borran sus ${cuantos === 1 ? '1 elemento' : `${cuantos} elementos`}.` : '';
    if (await confirmar(`¿Eliminar ${textoDeCatalogo(item.nombre)}?${aviso} Los tickets que ya lo usan no cambian.`, { textoConfirmar: 'Eliminar' })) guardarLista(lista.filter(x => x.id !== item.id));
  };

  return (
    <div className="animate-fade-in max-w-5xl mx-auto space-y-5 text-slate-200">
      <button type="button" onClick={() => (enElementos ? setAbierta(null) : onBack(null))} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 hover:text-white transition-colors cursor-pointer">
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /> {enElementos ? textoDeCatalogo(actual.nombre) : 'Categorías'}
      </button>
      <Encabezado
        titulo={textoDeCatalogo(enElementos ? subcategoria.nombre : actual.nombre)}
        descripcion={enElementos ? 'Fallas que se pueden elegir dentro de esta subcategoría.' : 'Subcategorías que se pueden elegir al reportar.'}
      >
        <button type="button" onClick={() => setEditando('nuevo')} className={BOTON_PRIMARIO}><Plus size={16} strokeWidth={2} aria-hidden="true" /> {enElementos ? 'Nuevo elemento' : 'Nueva subcategoría'}</button>
      </Encabezado>

      <div className="bg-slate-800 rounded-2xl border border-slate-700 overflow-hidden">
        {lista.length === 0 ? (
          <EstadoVacio icono={enElementos ? ListTree : FolderTree} titulo={enElementos ? 'Esta subcategoría no tiene elementos' : 'Esta categoría no tiene subcategorías'} descripcion="Puedes dejarla así o agregar opciones más específicas." />
        ) : (
          <ul className="divide-y divide-slate-700">
            {lista.map(item => (
              <RenglonCatalogo
                key={item.id}
                item={item}
                detalle={enElementos
                  ? [item.prioridad && `Prioridad ${nombreDe(OPCIONES_PRIORIDAD, item.prioridad).toLowerCase()}`, item.impacto && `Impacto ${nombreDe(IMPACTOS, item.impacto).toLowerCase()}`, item.sla && `Referencia: ${item.sla} min`].filter(Boolean).join(' · ')
                  : (item.elementos || []).length > 0 ? `${item.elementos.length} ${item.elementos.length === 1 ? 'elemento' : 'elementos'}: ${item.elementos.map(e => textoDeCatalogo(e.nombre)).join(', ')}` : 'Sin elementos'}
                onAbrir={enElementos ? undefined : () => setAbierta(item.id)}
                onEditar={() => setEditando(item)}
                onEliminar={() => eliminar(item)}
              />
            ))}
          </ul>
        )}
      </div>

      {editando && (enElementos
        ? <FormularioElemento elemento={editando === 'nuevo' ? null : editando} onGuardar={guardar} onCerrar={() => setEditando(null)} />
        : <FormularioSubcategoria subcategoria={editando === 'nuevo' ? null : editando} onGuardar={guardar} onCerrar={() => setEditando(null)} />)}
    </div>
  );
}

export default AdminSubcategoriasView;
