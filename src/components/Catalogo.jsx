import React from 'react';
import { ChevronRight, Pencil, Trash2 } from 'lucide-react';
import EtiquetaActivo from './EtiquetaActivo';
import { fechaLegible } from '../utils/fechas';
import { nombreSiEstaEnMayusculas, textoDeCatalogo } from '../utils/texto';
import { BOTON_ICONO, BOTON_ICONO_PELIGRO, CAMPO, ETIQUETA } from '../utils/estilos';

// Piezas que comparten las pantallas de categorías, subcategorías y elementos.

/** Un renglón del catálogo. Con `onAbrir` el renglón entero lleva al nivel siguiente. */
export function RenglonCatalogo({ item, detalle, extra, onAbrir, onEditar, onEliminar }) {
  const nombre = textoDeCatalogo(item.nombre);
  const alta = fechaLegible(item.fecAlta || item.fec_alta);
  const contenido = (
    <>
      <span className="flex-1 min-w-0">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-medium text-white">{nombre}</span>
          <EtiquetaActivo estatus={item.estatus} />
        </span>
        <span className="block text-xs text-slate-400 mt-1">{detalle}</span>
        {alta && <span className="block text-xs text-slate-500 mt-0.5">Alta: {alta}{item.usuario ? `, por ${nombreSiEstaEnMayusculas(item.usuario)}` : ''}</span>}
      </span>
      {extra}
      {onAbrir && <ChevronRight size={17} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-slate-200" aria-hidden="true" />}
    </>
  );
  return (
    <li className="flex items-center gap-1 pr-2 sm:pr-3 hover:bg-slate-700/30 transition-colors">
      {onAbrir
        ? <button type="button" onClick={onAbrir} className="group flex-1 min-w-0 flex items-center gap-3 text-left pl-5 pr-2 py-3.5 cursor-pointer">{contenido}</button>
        : <div className="flex-1 min-w-0 flex items-center gap-3 pl-5 pr-2 py-3.5">{contenido}</div>}
      <button type="button" onClick={onEditar} title="Editar" aria-label={`Editar ${nombre}`} className={BOTON_ICONO}><Pencil size={15} strokeWidth={1.75} /></button>
      <button type="button" onClick={onEliminar} title="Eliminar" aria-label={`Eliminar ${nombre}`} className={BOTON_ICONO_PELIGRO}><Trash2 size={15} strokeWidth={1.75} /></button>
    </li>
  );
}

export function CampoTexto({ id, etiqueta, valor, onCambiar, ejemplo }) {
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      <input id={id} type="text" required autoFocus autoComplete="off" placeholder={ejemplo} value={valor} onChange={(e) => onCambiar(e.target.value)} className={CAMPO} />
    </div>
  );
}

export function CampoOpciones({ id, etiqueta, valor, onCambiar, opciones, ayuda }) {
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      <select id={id} value={valor} onChange={(e) => onCambiar(e.target.value)} className={CAMPO}>
        {opciones.map(([clave, texto]) => <option key={clave} value={clave}>{texto}</option>)}
      </select>
      {ayuda && <p className="mt-1.5 text-xs text-slate-400">{ayuda}</p>}
    </div>
  );
}

export function CampoEstado({ id, valor, onCambiar }) {
  return <CampoOpciones id={id} etiqueta="Estado" valor={valor} onCambiar={onCambiar} opciones={[['ACTIVO', 'Activo'], ['BAJA', 'Baja']]} ayuda={valor === 'BAJA' ? 'No aparecerá al crear una solicitud.' : undefined} />;
}
