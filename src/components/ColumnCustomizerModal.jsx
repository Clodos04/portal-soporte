import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import Ventana from './Ventana';
import { BOTON_ICONO, BOTON_ICONO_PELIGRO, BOTON_PRIMARIO, BOTON_SECUNDARIO } from '../utils/estilos';

// Qué columnas muestra la tabla de solicitudes y en qué orden.
function ColumnCustomizerModal({ activeColumns, availableColumns, columnLabels, onClose, onSave }) {
  const [visibles, setVisibles] = useState([...activeColumns]);
  const [ocultas, setOcultas] = useState([...availableColumns]);

  const agregar = (col) => { setVisibles([...visibles, col]); setOcultas(ocultas.filter(c => c !== col)); };
  const quitar = (col) => { setVisibles(visibles.filter(c => c !== col)); setOcultas([...ocultas, col].sort((a, b) => (columnLabels[a] || a).localeCompare(columnLabels[b] || b, 'es'))); };
  const mover = (i, paso) => {
    const nuevas = [...visibles];
    [nuevas[i], nuevas[i + paso]] = [nuevas[i + paso], nuevas[i]];
    setVisibles(nuevas);
  };

  return (
    <Ventana titulo="Columnas de la tabla" descripcion="El folio, el estado y el SLA siempre se ven." onCerrar={onClose}>
      <h3 className="text-sm font-medium text-slate-100 mb-2">Se muestran</h3>
      {visibles.length === 0 ? <p className="text-sm text-slate-400">Agrega al menos una columna de la lista de abajo.</p> : (
        <ol className="rounded-xl border border-slate-700 divide-y divide-slate-700 bg-slate-900">
          {visibles.map((col, i) => (
            <li key={col} className="flex items-center gap-0.5 pl-4 pr-1.5 py-1">
              <span className="flex-1 min-w-0 truncate text-sm text-slate-100">{columnLabels[col]}</span>
              <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${columnLabels[col]}`} className={`${BOTON_ICONO} disabled:opacity-30`}><ChevronUp size={16} strokeWidth={1.75} /></button>
              <button type="button" onClick={() => mover(i, 1)} disabled={i === visibles.length - 1} aria-label={`Bajar ${columnLabels[col]}`} className={`${BOTON_ICONO} disabled:opacity-30`}><ChevronDown size={16} strokeWidth={1.75} /></button>
              <button type="button" onClick={() => quitar(col)} aria-label={`Quitar ${columnLabels[col]}`} className={BOTON_ICONO_PELIGRO}><X size={16} strokeWidth={1.75} /></button>
            </li>
          ))}
        </ol>
      )}

      {ocultas.length > 0 && (
        <>
          <h3 className="text-sm font-medium text-slate-100 mt-5 mb-2">Agregar</h3>
          <div className="flex flex-wrap gap-2">
            {ocultas.map(col => (
              <button key={col} type="button" onClick={() => agregar(col)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-sm text-slate-300 hover:text-white hover:border-indigo-500/60 transition-colors cursor-pointer">
                <Plus size={14} strokeWidth={2} aria-hidden="true" /> {columnLabels[col]}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="flex justify-end gap-2 mt-6">
        <button type="button" onClick={onClose} className={BOTON_SECUNDARIO}>Cancelar</button>
        <button type="button" onClick={() => onSave(visibles)} disabled={visibles.length === 0} className={BOTON_PRIMARIO}>Guardar</button>
      </div>
    </Ventana>
  );
}

export default ColumnCustomizerModal;
