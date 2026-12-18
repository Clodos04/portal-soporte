import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { selloArchivo } from '../utils/exportar';

const FORMATO_GENERADO = { dateStyle: 'long', timeStyle: 'short' };

// Encabezado del PDF de Reportes. En pantalla no se ve; al imprimir encabeza la primera hoja con el
// título, la sección, los filtros elegidos y la fecha de generación (la hoja @media print está en index.css).
// Al empezar a imprimir (botón «Exportar PDF» o Ctrl+P) pone la fecha y hora de ese momento y cambia el
// título de la pestaña, que el navegador sugiere como nombre del PDF; al terminar regresa el título.
//   filtros: [{ etiqueta: 'Campaña', valor: 'Todas las campañas' }, ...] (los que no tienen valor no salen)
export default function EncabezadoImpresion({ titulo = 'Reportes y analíticas', seccion, filtros = [], nota, nombreArchivo = 'reporte' }) {
  const [generado, setGenerado] = useState(() => new Date());

  useEffect(() => {
    let tituloOriginal = null;
    const antesDeImprimir = () => {
      // Síncrono: el navegador arma la hoja justo después de este evento
      flushSync(() => setGenerado(new Date()));
      if (tituloOriginal === null) tituloOriginal = document.title;
      document.title = `${nombreArchivo}_${selloArchivo()}`;
    };
    const despuesDeImprimir = () => {
      if (tituloOriginal === null) return;
      document.title = tituloOriginal;
      tituloOriginal = null;
    };
    window.addEventListener('beforeprint', antesDeImprimir);
    window.addEventListener('afterprint', despuesDeImprimir);
    return () => {
      window.removeEventListener('beforeprint', antesDeImprimir);
      window.removeEventListener('afterprint', despuesDeImprimir);
      despuesDeImprimir();
    };
  }, [nombreArchivo]);

  const datos = [{ etiqueta: 'Sección', valor: seccion }, ...filtros].filter(d => d.valor);

  return (
    <header className="hidden print:block break-inside-avoid border-b border-slate-700 pb-4">
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="text-xs font-medium text-slate-400">Clodos TI Assist · CTI</p>
          <h1 className="mt-0.5 text-2xl font-semibold text-slate-50 tracking-tight">{titulo}</h1>
        </div>
        <p className="shrink-0 text-right text-xs text-slate-400">Generado el {generado.toLocaleString('es-MX', FORMATO_GENERADO)}</p>
      </div>
      {datos.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1.5 text-sm">
          {datos.map(d => (
            <div key={d.etiqueta} className="flex gap-1.5">
              <dt className="text-slate-400">{d.etiqueta}:</dt>
              <dd className="font-medium text-slate-200">{d.valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {nota && <p className="mt-2 text-xs text-slate-400">{nota}</p>}
    </header>
  );
}
