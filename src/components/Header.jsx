import React, { useEffect, useRef, useState } from 'react';
import { Sun, Moon, LogOut, Bell, Menu as IconoMenu, Search } from 'lucide-react';

import { fechaLegible } from '../utils/fechas';
import { nombrePresentable } from '../utils/texto';

const iniciales = (nombre = '') =>
  nombre.trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'U';

// Lo reciente en minutos u horas; lo demás con su fecha
const hace = (fecha) => {
  const seg = Math.floor((Date.now() - fecha.getTime()) / 1000);
  if (seg < 60) return 'Ahora';
  if (seg < 3600) return `Hace ${Math.floor(seg / 60)} min`;
  if (seg < 12 * 3600) return `Hace ${Math.floor(seg / 3600)} h`;
  const p = (n) => String(n).padStart(2, '0');
  return fechaLegible(`${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())} ${p(fecha.getHours())}:${p(fecha.getMinutes())}:00`, { hora: true });
};
const seAbre = (n) => !!n.folio || n.tipo === 'buzon' || n.tipo === 'actividad';

function Header({
  user, onLogout, isDarkMode, onToggleTheme, onAbrirMenu, onAbrirBuscador, enVivo = false,
  notificaciones = [], onMarcarLeidas, onLimpiarNotificaciones, onAbrirAviso, onAbrirCuenta
}) {
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [recienVistas, setRecienVistas] = useState(() => new Set()); // las que estaban sin leer al abrir el panel siguen marcadas
  const contenedorRef = useRef(null);
  const sinLeer = notificaciones.filter(n => !n.leida).length;

  // Cierra el panel al hacer clic fuera o con Escape
  useEffect(() => {
    if (!panelAbierto) return;
    const fuera = (e) => { if (contenedorRef.current && !contenedorRef.current.contains(e.target)) setPanelAbierto(false); };
    const tecla = (e) => { if (e.key === 'Escape') setPanelAbierto(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [panelAbierto]);

  const alternarPanel = () => {
    const abrir = !panelAbierto;
    setPanelAbierto(abrir);
    if (!abrir) return;
    setRecienVistas(new Set(notificaciones.filter(n => !n.leida).map(n => n.id)));
    if (sinLeer > 0) onMarcarLeidas();
  };

  const botonIcono = 'p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer';

  return (
    <header className="bg-slate-900 px-4 sm:px-6 h-16 flex justify-between items-center border-b border-slate-700 sticky top-0 z-20">
      <div className="flex items-center gap-2">
        <button onClick={onAbrirMenu} aria-label="Abrir menú" className={`lg:hidden ${botonIcono}`}>
          <IconoMenu size={20} strokeWidth={1.75} />
        </button>
        <button onClick={onAbrirBuscador} aria-label="Buscar" className={`lg:hidden ${botonIcono}`}>
          <Search size={18} strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex items-center gap-1 sm:gap-2">
        <span
          className="hidden sm:flex items-center gap-2 mr-2 text-xs text-slate-400"
          title={enVivo ? 'Conectado: los cambios aparecen al instante' : 'Sin conexión en tiempo real: se reintentará automáticamente'}
        >
          <span className="relative flex w-2 h-2">
            {enVivo && <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />}
            <span className={`relative inline-flex w-2 h-2 rounded-full ${enVivo ? 'bg-emerald-400' : 'bg-slate-500'}`} />
          </span>
          {enVivo ? 'En vivo' : 'Sin conexión'}
        </span>

        <div className="relative" ref={contenedorRef}>
          <button onClick={alternarPanel} aria-label={`Notificaciones${sinLeer ? `, ${sinLeer} sin leer` : ''}`} aria-expanded={panelAbierto} className={`relative ${botonIcono}`}>
            <Bell size={18} strokeWidth={1.75} />
            {sinLeer > 0 && (
              <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center">
                {sinLeer > 9 ? '9+' : sinLeer}
              </span>
            )}
          </button>

          {panelAbierto && (
            <div className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl overflow-hidden z-50">
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
                <p className="text-sm font-medium text-white">Notificaciones</p>
                {notificaciones.length > 0 && (
                  <button onClick={onLimpiarNotificaciones} className="text-xs text-slate-400 hover:text-slate-100 cursor-pointer">Limpiar</button>
                )}
              </div>
              <div className="max-h-96 overflow-y-auto">
                {notificaciones.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-slate-400">No tienes avisos. Aquí verás lo que cambie en tus solicitudes.</p>
                ) : notificaciones.map(n => {
                  const nueva = !n.leida || recienVistas.has(n.id);
                  const contenido = (
                    <>
                      <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${nueva ? 'bg-indigo-500' : ''}`} aria-hidden="true" />
                      <span className="min-w-0">
                        <span className={`block text-sm break-words ${nueva ? 'text-slate-50 font-medium' : 'text-slate-300'}`}>{nueva && <span className="sr-only">Nuevo: </span>}{n.texto}</span>
                        <span className="block text-xs text-slate-400 mt-0.5">{hace(n.fecha)}</span>
                      </span>
                    </>
                  );
                  const clase = 'w-full text-left flex gap-3 px-4 py-3 border-b border-slate-700/60 last:border-0';
                  return seAbre(n)
                    ? <button key={n.id} type="button" onClick={() => { setPanelAbierto(false); onAbrirAviso(n); }} className={`${clase} hover:bg-slate-700/40 transition-colors cursor-pointer`}>{contenido}</button>
                    : <div key={n.id} className={clase}>{contenido}</div>;
                })}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={onToggleTheme}
          title={isDarkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          aria-label={isDarkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className={botonIcono}
        >
          {isDarkMode ? <Sun size={18} strokeWidth={1.75} /> : <Moon size={18} strokeWidth={1.75} />}
        </button>

        <button type="button" onClick={onAbrirCuenta} title="Mi cuenta" aria-label="Mi cuenta" className="flex items-center gap-3 ml-1 px-2 py-1.5 rounded-lg hover:bg-slate-700 transition-colors cursor-pointer">
          <div className="w-8 h-8 bg-indigo-600/20 text-indigo-300 rounded-full flex items-center justify-center text-xs font-semibold">
            {iniciales(user?.name)}
          </div>
          <div className="text-left hidden sm:block leading-tight">
            <p className="text-sm font-medium text-white">{nombrePresentable(user?.name) || 'Usuario'}</p>
            <p className="text-xs text-slate-500">{user?.role === 'support' ? 'Soporte TI' : 'Cliente'}</p>
          </div>
        </button>

        <button onClick={onLogout} title="Cerrar sesión" aria-label="Cerrar sesión" className={`${botonIcono} hover:!text-red-400`}>
          <LogOut size={18} strokeWidth={1.75} />
        </button>
      </div>
    </header>
  );
}

export default Header;
