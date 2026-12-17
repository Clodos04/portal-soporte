import React, { useState } from 'react';
import { useAvisos } from '../components/Avisos';

function AdminCampanasView({ campanas = [], setCampanas }) {
  const { avisar, confirmar } = useAvisos();
  const [nuevaCampana, setNuevaCampana] = useState('');

  const handleAgregar = (e) => {
    e.preventDefault();
    if (!nuevaCampana.trim()) return;
    
    const campanaTrim = nuevaCampana.trim();
    if (campanas.includes(campanaTrim)) {
      avisar('Esta campaña ya existe.', 'info');
      return;
    }

    fetch('/api/campanas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nombre: campanaTrim })
    })
    .then(() => {
      setCampanas([...campanas, campanaTrim]);
      setNuevaCampana('');
    })
    .catch(err => console.error('Error al guardar campaña:', err));
  };

  const handleEliminar = async (campanaAEliminar) => {
    if (campanas.length <= 1) {
      avisar('Debe existir al menos una campaña en el sistema.', 'info');
      return;
    }
    if (await confirmar(`¿Estás seguro de eliminar la campaña ${campanaAEliminar}?`)) {
      fetch(`/api/campanas/${encodeURIComponent(campanaAEliminar)}`, {
        method: 'DELETE'
      })
      .then(() => {
        setCampanas(campanas.filter(c => c !== campanaAEliminar));
      })
      .catch(err => console.error('Error al eliminar campaña:', err));
    }
  };

  return (
    <div className="animate-fade-in max-w-4xl mx-auto space-y-6 text-slate-200">
      
      <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 shadow-lg">
        <h1 className="text-2xl font-semibold text-white tracking-tight">Administración de Campañas</h1>
        <p className="text-slate-400 text-sm mt-1">Agrega o elimina campañas del sistema de soporte</p>
      </div>

      <div className="bg-slate-800 rounded-xl shadow-lg border border-slate-700 p-6 space-y-6">
        
        <form onSubmit={handleAgregar} className="flex flex-col sm:flex-row gap-4">
          <input aria-label="Nombre de la nueva campaña" 
            type="text"
            placeholder="Nombre de la nueva campaña (ej. *111R10)"
            value={nuevaCampana}
            onChange={(e) => setNuevaCampana(e.target.value)}
            className="flex-grow min-w-0 px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-white text-sm outline-none focus:border-green-500 transition-colors"
          />
          <button 
            type="submit"
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-2.5 rounded-lg font-bold text-sm transition-colors"
          >
            Agregar campaña
          </button>
        </form>

        <div className="overflow-x-auto border border-slate-700 rounded-lg">
          <table className="w-full text-left text-sm text-slate-300">
            <thead className="bg-slate-700 text-slate-200 text-xs">
              <tr>
                <th className="px-6 py-3">Nombre de la Campaña</th>
                <th className="px-6 py-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700">
              {campanas.length === 0 ? (
                <tr>
                  <td colSpan="2" className="px-6 py-8 text-center text-slate-500 italic">
                    No hay campañas registradas.
                  </td>
                </tr>
              ) : (
                campanas.map((camp, idx) => (
                  <tr key={idx} className="hover:bg-slate-700/50 transition-colors">
                    <td className="px-6 py-4 font-bold text-white">{camp}</td>
                    <td className="px-6 py-4 text-center">
                      <button 
                        onClick={() => handleEliminar(camp)}
                        className="px-3 py-1.5 bg-red-600/20 text-red-400 hover:bg-red-600 hover:text-white rounded-lg font-semibold text-xs transition-colors border border-red-500/30"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

      </div>
    </div>
  );
}

export default AdminCampanasView;
