import React from 'react';

// Activo / Baja, igual en usuarios, categorías, subcategorías y elementos. Sin dato se considera activo.
export default function EtiquetaActivo({ estatus }) {
  const activo = (estatus || 'ACTIVO').toUpperCase() === 'ACTIVO';
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
      activo ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25' : 'bg-slate-500/10 text-slate-400 border-slate-500/25'
    }`}>
      <span className={`w-1.5 h-1.5 rounded-full ${activo ? 'bg-emerald-400' : 'bg-slate-500'}`} />
      {activo ? 'Activo' : 'Baja'}
    </span>
  );
}
