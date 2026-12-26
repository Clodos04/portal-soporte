import React, { useEffect, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { EsqueletoPanel, EstadoVacio } from '../components/Estados';
import Encabezado from '../components/Encabezado';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { fechaDeTicket } from '../utils/fechas';
import { nombrePresentable, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { BOTON_SECUNDARIO } from '../utils/estilos';

const UMBRAL_COMPRA = 5; // reportes de la misma pieza en el mismo equipo para pedir el reemplazo
const VISIBLES = 5;

// Piezas que ya acumularon suficientes reportes Centinela para pedir su reemplazo.
function CentinelaDetallesView({ tickets = [], onVolver, onEditarTicket }) {
  const [centinela, setCentinela] = useState({ campanas: [], equipos: [] });
  const [cargando, setCargando] = useState(true);
  const [completos, setCompletos] = useState(() => new Set());

  // IP y campaña de cada equipo, según Centinela
  useEffect(() => {
    fetch('/api/centinela/datos')
      .then(res => res.json())
      .then(datos => { if (Array.isArray(datos?.equipos)) setCentinela({ campanas: datos.campanas || [], equipos: datos.equipos }); })
      .catch(err => console.error('Error al cargar datos de Centinela:', err))
      .finally(() => setCargando(false));
  }, []);

  const porPieza = new Map();
  tickets
    .filter(t => t.tipo_solicitud === 'CENTINELA' || normalizarTexto(t.categoria).includes('CENTINELA') || normalizarTexto(t.grupo).includes('CENTINELA'))
    .forEach(t => {
      const equipo = normalizarTexto(t.equipo) || 'DESCONOCIDO';
      const pieza = normalizarTexto(t.subcategoria) || 'GENERAL';
      const clave = `${equipo}|${pieza}`;
      if (!porPieza.has(clave)) porPieza.set(clave, { clave, equipo, pieza: t.subcategoria || 'General', reportes: [] });
      porPieza.get(clave).reportes.push(t);
    });
  const pendientes = [...porPieza.values()].filter(p => p.reportes.length >= UMBRAL_COMPRA).sort((a, b) => b.reportes.length - a.reportes.length);

  const datosDe = (equipo) => {
    const encontrado = centinela.equipos.find(e => normalizarTexto(e.equipo) === equipo);
    return { ip: encontrado?.ip, campana: centinela.campanas.find(c => String(c.idcamp) === String(encontrado?.idcamp))?.nombre };
  };

  return (
    <div className="animate-fade-in space-y-5 max-w-6xl mx-auto text-slate-200">
      <Encabezado titulo="Piezas por reemplazar" descripcion={`Equipos con ${UMBRAL_COMPRA} o más reportes Centinela de la misma pieza. Usa los folios para tramitar la compra.`}>
        {onVolver && <button type="button" onClick={onVolver} className={BOTON_SECUNDARIO}>Volver a reportes</button>}
      </Encabezado>

      {cargando ? <EsqueletoPanel tarjetas={0} filas={4} /> : pendientes.length === 0 ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl">
          <EstadoVacio icono={PackageCheck} titulo="No hay piezas por reemplazar" descripcion={`Ningún equipo ha juntado ${UMBRAL_COMPRA} reportes de la misma pieza.`} />
        </div>
      ) : pendientes.map(p => {
        const { ip, campana } = datosDe(p.equipo);
        const todos = completos.has(p.clave);
        const reportes = todos ? p.reportes : p.reportes.slice(0, VISIBLES);
        return (
          <section key={p.clave} className="bg-slate-800 rounded-2xl border border-slate-700 overflow-hidden">
            <header className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-700">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white tracking-tight">{textoDeCatalogo(p.pieza)} de <span className="font-mono">{p.equipo}</span></h2>
                <p className="text-xs text-slate-400 mt-1">{[campana || 'Campaña sin dato', `IP ${ip || 'sin dato'}`].join(' · ')}</p>
              </div>
              <span className="shrink-0 text-right">
                <span className="block text-xl font-semibold text-white tabular-nums leading-none">{p.reportes.length}</span>
                <span className="block text-xs text-slate-400 mt-1">reportes</span>
              </span>
            </header>
            <ul className="divide-y divide-slate-700">
              {reportes.map(r => (
                <li key={r.folio} className="flex items-center gap-3 px-5 py-3">
                  <div className="flex-1 min-w-0">
                    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
                      <span className="font-mono text-xs text-indigo-300">#{r.folio}</span>
                      <span className="text-slate-100">{textoDeCatalogo(r.elemento) || 'Falla general'}</span>
                      <EtiquetaEstatus estatus={r.estatus} />
                    </p>
                    <p className="text-xs text-slate-400 mt-1">{fechaDeTicket(r)} · {nombrePresentable(r.creador)}</p>
                  </div>
                  {onEditarTicket && <button type="button" onClick={() => onEditarTicket(r)} className={`${BOTON_SECUNDARIO} !px-3 !py-1.5`}>Ver</button>}
                </li>
              ))}
            </ul>
            {p.reportes.length > reportes.length && (
              <button type="button" onClick={() => setCompletos(prev => new Set(prev).add(p.clave))} className="w-full px-5 py-3 border-t border-slate-700 text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer">
                Ver los {p.reportes.length - reportes.length} restantes
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

export default CentinelaDetallesView;
