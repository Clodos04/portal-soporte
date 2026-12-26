import React, { useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { nombrePresentable, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_ICONO_PELIGRO, CAMPO } from '../utils/estilos';
import { esTicketCerrado } from '../utils/sla';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import { EstadoVacio } from '../components/Estados';

// `onAgregarGrupo` y `onEliminarGrupo` devuelven true si el servidor guardó el cambio.
function AdminGruposView({ grupos = [], usuariosPorGrupo = {}, tickets = [], onAgregarGrupo, onEliminarGrupo }) {
  const { avisar, confirmar } = useAvisos();
  const [nombre, setNombre] = useState('');
  const [guardando, setGuardando] = useState(false);

  const agregar = async (e) => {
    e.preventDefault();
    const nuevo = nombre.trim().toUpperCase();
    if (!nuevo || guardando) return;
    if (grupos.some(g => normalizarTexto(g) === normalizarTexto(nuevo))) { avisar('Ese grupo ya existe.', 'info'); return; }
    setGuardando(true);
    if (await onAgregarGrupo(nuevo)) setNombre('');
    setGuardando(false);
  };

  const eliminar = async (g, abiertos) => {
    const pendientes = abiertos > 0 ? ` Tiene ${abiertos === 1 ? '1 ticket sin cerrar' : `${abiertos} tickets sin cerrar`}: asígnalos antes a otro grupo.` : '';
    if (await confirmar(`¿Eliminar el grupo ${textoDeCatalogo(g)}? Los técnicos asignados lo perderán.${pendientes}`, { textoConfirmar: 'Eliminar' })) onEliminarGrupo(g);
  };

  return (
    <div className="animate-fade-in max-w-4xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Grupos" descripcion="Los equipos a los que se asignan los tickets. Quién está en cada uno se elige en Usuarios." />

      <form onSubmit={agregar} className="flex flex-col sm:flex-row gap-2">
        <input type="text" aria-label="Nombre del nuevo grupo" placeholder="Nombre del nuevo grupo…" autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} className={`${CAMPO} !bg-slate-800`} />
        <button type="submit" disabled={!nombre.trim() || guardando} className={BOTON_PRIMARIO}><Plus size={16} strokeWidth={2} aria-hidden="true" /> Agregar grupo</button>
      </form>

      <div className="bg-slate-800 rounded-2xl border border-slate-700">
        {grupos.length === 0 ? <EstadoVacio icono={Users} titulo="Todavía no hay grupos" descripcion="Agrega el primero para poder asignarle tickets." /> : (
          <ul className="divide-y divide-slate-700">
            {grupos.map(g => {
              const tecnicos = usuariosPorGrupo[g] || [];
              const abiertos = tickets.filter(t => normalizarTexto(t.grupo) === normalizarTexto(g) && !esTicketCerrado(t)).length;
              return (
                <li key={g} className="flex items-center gap-4 pl-5 pr-3 py-3.5">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-white">{textoDeCatalogo(g)}</p>
                    <p className="text-xs text-slate-400 mt-0.5">{tecnicos.length > 0 ? tecnicos.map(nombrePresentable).join(', ') : 'Sin técnicos asignados'}</p>
                  </div>
                  <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">{abiertos} sin cerrar</span>
                  <button type="button" onClick={() => eliminar(g, abiertos)} title="Eliminar" aria-label={`Eliminar el grupo ${textoDeCatalogo(g)}`} className={BOTON_ICONO_PELIGRO}><Trash2 size={16} strokeWidth={1.75} /></button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default AdminGruposView;
