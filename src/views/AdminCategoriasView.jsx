import React, { useState } from 'react';
import { FolderTree, Plus } from 'lucide-react';
import { EstadoVacio } from '../components/Estados';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import Ventana from '../components/Ventana';
import { CampoEstado, CampoTexto, RenglonCatalogo } from '../components/Catalogo';
import { nuevoRegistro } from '../utils/catalogo';
import { textoDeCatalogo } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const HORAS_RAPIDAS = [1, 2, 4, 8, 12, 24, 48];
const textoHoras = (h) => (h === 1 ? '1 hora' : `${h} horas`);

function FormularioCategoria({ categoria, onGuardar, onCerrar }) {
  const [nombre, setNombre] = useState(categoria?.nombre || '');
  const [sla, setSla] = useState(Number(categoria?.sla) || 24);
  const [estatus, setEstatus] = useState(categoria?.estatus || 'ACTIVO');
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e) => {
    e.preventDefault();
    if (!nombre.trim() || guardando) return;
    setGuardando(true);
    const guardado = await onGuardar({ nombre: nombre.trim().toUpperCase(), sla: Math.max(1, Number(sla) || 24), estatus });
    if (guardado) onCerrar(); else setGuardando(false);
  };

  return (
    <Ventana titulo={categoria ? 'Editar categoría' : 'Nueva categoría'} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="space-y-5">
        <CampoTexto id="categoria-nombre" etiqueta="Nombre" ejemplo="Por ejemplo, Dispositivos" valor={nombre} onCambiar={setNombre} />
        <div>
          <label htmlFor="categoria-sla" className={ETIQUETA}>Tiempo límite para resolver (SLA)</label>
          <div className="flex items-center gap-2">
            <input id="categoria-sla" type="number" min="1" max="720" required value={sla} onChange={(e) => setSla(e.target.value)} className={`${CAMPO} !w-24 tabular-nums`} />
            <span className="text-sm text-slate-300">horas</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2.5" role="group" aria-label="Tiempos comunes">
            {HORAS_RAPIDAS.map(h => (
              <button key={h} type="button" onClick={() => setSla(h)} aria-pressed={Number(sla) === h}
                className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${Number(sla) === h ? 'bg-indigo-600/20 text-indigo-300 border-indigo-500/40' : 'text-slate-400 hover:text-slate-100 border-slate-700'}`}>
                {h} h
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-xs text-slate-400">Un ticket que pase de este tiempo sin cerrarse se marca como vencido. Para cambiarlo se pide la clave de SLA.</p>
        </div>
        <CampoEstado id="categoria-estatus" valor={estatus} onCambiar={setEstatus} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCerrar} className={BOTON_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </form>
    </Ventana>
  );
}

// `setCategorias` guarda el catálogo completo en el servidor y devuelve true si se guardó.
function AdminCategoriasView({ categorias = [], setCategorias, user, onVerSubcategorias }) {
  const { confirmar } = useAvisos();
  const [editando, setEditando] = useState(null); // null, 'nueva' o la categoría

  const guardar = (datos) => setCategorias(editando === 'nueva'
    ? [...categorias, { ...nuevoRegistro(categorias, user), ...datos, subcategorias: [] }]
    : categorias.map(c => (c.id === editando.id ? { ...c, ...datos } : c)));

  const eliminar = async (cat) => {
    const cuantas = (cat.subcategorias || []).length;
    const aviso = cuantas > 0 ? ` También se borran sus ${cuantas === 1 ? '1 subcategoría' : `${cuantas} subcategorías`}.` : '';
    if (await confirmar(`¿Eliminar la categoría ${textoDeCatalogo(cat.nombre)}?${aviso} Los tickets que ya la usan no cambian.`, { textoConfirmar: 'Eliminar' })) setCategorias(categorias.filter(c => c.id !== cat.id));
  };

  return (
    <div className="animate-fade-in max-w-5xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Categorías" descripcion="Lo que se puede reportar y en cuánto tiempo hay que resolverlo.">
        <button type="button" onClick={() => setEditando('nueva')} className={BOTON_PRIMARIO}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Nueva categoría</button>
      </Encabezado>

      <div className="bg-slate-800 rounded-2xl border border-slate-700 overflow-hidden">
        {categorias.length === 0 ? <EstadoVacio icono={FolderTree} titulo="No hay categorías registradas" descripcion="Agrega la primera para que las personas puedan clasificar sus reportes." /> : (
          <ul className="divide-y divide-slate-700">
            {categorias.map(cat => {
              const subs = cat.subcategorias || [];
              return (
                <RenglonCatalogo
                  key={cat.id}
                  item={cat}
                  detalle={subs.length > 0 ? `${subs.length} ${subs.length === 1 ? 'subcategoría' : 'subcategorías'}: ${subs.map(s => textoDeCatalogo(s.nombre)).join(', ')}` : 'Sin subcategorías'}
                  extra={<span className="shrink-0 text-right"><span className="block text-sm font-medium text-slate-100 tabular-nums">{textoHoras(Number(cat.sla) || 24)}</span><span className="block text-xs text-slate-400">SLA</span></span>}
                  onAbrir={() => onVerSubcategorias(cat)}
                  onEditar={() => setEditando(cat)}
                  onEliminar={() => eliminar(cat)}
                />
              );
            })}
          </ul>
        )}
      </div>

      {editando && <FormularioCategoria categoria={editando === 'nueva' ? null : editando} onGuardar={guardar} onCerrar={() => setEditando(null)} />}
    </div>
  );
}

export default AdminCategoriasView;
