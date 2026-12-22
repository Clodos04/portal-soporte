import React from 'react';

// Piezas comunes de los mapas de tickets (calendario de Reportes y horas de Inicio). Colores en index.css (--calor-*).
const NIVELES = 5;
// Con pocos tickets el tono más fuerte no debe aparecer: la escala llega al menos hasta 5
const nivel = (cantidad, maximo) => (cantidad ? Math.min(NIVELES, Math.ceil((cantidad / Math.max(maximo, NIVELES)) * NIVELES)) : 0);

/** Un cuadro del mapa. `orden` es su turno en la ola de entrada; `texto` lo describe (lector de pantalla y detalle). */
export function CeldaCalor({ cantidad, maximo, orden, texto, futura = false, actual = false, alta = false, onVer }) {
  const n = nivel(cantidad, maximo);
  const clase = `calor-celda ${alta ? 'h-11 text-base' : 'h-8 sm:h-9 text-sm'} ${futura ? 'calor-futura' : ''} ${actual ? 'calor-actual' : ''}`;
  const estilo = { '--orden': orden, ...(n ? { backgroundColor: `var(--calor-${n})`, color: `var(--calor-texto-${n})` } : {}) };
  if (futura) return <span className={clase} style={estilo} aria-hidden="true" />;
  return (
    <span className={clase} style={estilo} role="img" aria-label={texto} onMouseEnter={() => onVer(texto)} onClick={() => onVer(texto)}>
      {cantidad || ''}
    </span>
  );
}

export function EscalaCalor() {
  return (
    <div className="flex items-center gap-1 text-xs text-slate-400 shrink-0" aria-hidden="true">
      <span className="mr-1">Menos</span>
      {[1, 2, 3, 4, 5].map(n => <span key={n} className="w-4 h-3.5 rounded" style={{ backgroundColor: `var(--calor-${n})` }} />)}
      <span className="ml-1">Más</span>
    </div>
  );
}
