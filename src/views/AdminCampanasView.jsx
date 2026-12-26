import React, { useState } from 'react';
import { Megaphone, Search } from 'lucide-react';
import { normalizarTexto } from '../utils/texto';
import { esTicketCerrado } from '../utils/sla';
import { CAMPO } from '../utils/estilos';
import Encabezado from '../components/Encabezado';
import { EstadoVacio } from '../components/Estados';

// Las campañas se leen de la base de Centinela: aquí solo se consultan (el portal no puede crearlas ni borrarlas).
function AdminCampanasView({ campanas = [], tickets = [] }) {
  const [busqueda, setBusqueda] = useState('');
  const filas = campanas.map(nombre => {
    const suyos = tickets.filter(t => normalizarTexto(t.campana) === normalizarTexto(nombre));
    return { nombre, total: suyos.length, abiertos: suyos.filter(t => !esTicketCerrado(t)).length };
  }).filter(f => normalizarTexto(f.nombre).includes(normalizarTexto(busqueda)))
    .sort((a, b) => b.total - a.total || String(a.nombre).localeCompare(String(b.nombre), 'es', { numeric: true }));

  return (
    <div className="animate-fade-in max-w-4xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Campañas" descripcion="Vienen de Centinela y se actualizan solas. Para agregar o quitar una, hazlo en Centinela." />

      <div className="bg-slate-800 rounded-2xl border border-slate-700 p-4 sm:p-5 space-y-4">
        {campanas.length > 8 && (
          <div className="relative">
            <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true" />
            <input type="text" aria-label="Buscar campañas" placeholder="Buscar campaña…" autoComplete="off" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={`${CAMPO} !pl-9 !py-2`} />
          </div>
        )}
        {filas.length === 0 ? (
          <EstadoVacio icono={Megaphone} titulo={campanas.length === 0 ? 'No se pudieron leer las campañas' : 'Ninguna campaña coincide'} descripcion={campanas.length === 0 ? 'Revisa que el servidor tenga conexión con Centinela.' : undefined} />
        ) : (
          <div className="overflow-x-auto border border-slate-700 rounded-xl">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-700/60 text-slate-300 text-xs">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Campaña</th>
                  <th scope="col" className="px-4 py-3 font-medium text-right">Sin cerrar</th>
                  <th scope="col" className="px-4 py-3 font-medium text-right">Tickets</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700 tabular-nums">
                {filas.map(f => (
                  <tr key={f.nombre}>
                    <td className="px-4 py-3 font-medium text-white">{f.nombre}</td>
                    <td className={`px-4 py-3 text-right ${f.abiertos > 0 ? 'text-slate-100' : 'text-slate-500'}`}>{f.abiertos}</td>
                    <td className={`px-4 py-3 text-right ${f.total > 0 ? 'text-slate-100' : 'text-slate-500'}`}>{f.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminCampanasView;
