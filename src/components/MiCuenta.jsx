import React, { useState } from 'react';
import Ventana from './Ventana';
import { useAvisos } from './Avisos';
import { guardarSonido, sonar, sonidoActivo } from '../utils/sonido';
import { nombrePresentable, textoDeCatalogo } from '../utils/texto';
import { BOTON_PRIMARIO, CAMPO, ETIQUETA } from '../utils/estilos';

const MINIMO = 8; // el servidor pide lo mismo

function Dato({ titulo, children }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-400">{titulo}</dt>
      <dd className="text-sm text-slate-200 mt-0.5 break-words">{children || '—'}</dd>
    </div>
  );
}

function CampoClave({ id, etiqueta, valor, onCambiar, autoComplete, error, ayuda }) {
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      <input id={id} type="password" autoComplete={autoComplete} value={valor} onChange={(e) => onCambiar(e.target.value)} aria-invalid={!!error} aria-describedby={error || ayuda ? `${id}-nota` : undefined} className={`${CAMPO} aria-invalid:border-red-500`} />
      {(error || ayuda) && <p id={`${id}-nota`} role={error ? 'alert' : undefined} className={`mt-1.5 text-xs ${error ? 'text-red-400' : 'text-slate-400'}`}>{error || ayuda}</p>}
    </div>
  );
}

// Datos de la propia cuenta, sonido de los avisos y cambio de contraseña.
export default function MiCuenta({ user, onCerrar }) {
  const { avisar } = useAvisos();
  const [conSonido, setConSonido] = useState(sonidoActivo);
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [errores, setErrores] = useState({});
  const [guardando, setGuardando] = useState(false);
  const esSoporte = user?.role === 'support';

  const cambiarSonido = () => {
    const activo = !conSonido;
    guardarSonido(activo);
    setConSonido(activo);
    if (activo) sonar();
  };

  const guardar = async (e) => {
    e.preventDefault();
    if (guardando) return;
    const nuevos = {};
    if (!actual) nuevos.actual = 'Escribe tu contraseña actual.';
    if (nueva.trim().length < MINIMO) nuevos.nueva = `Usa al menos ${MINIMO} caracteres.`;
    else if (nueva.trim() !== repetida.trim()) nuevos.repetida = 'No coincide con la nueva.';
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) return;
    setGuardando(true);
    try {
      const res = await fetch('/api/me/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actual, nueva: nueva.trim() }) });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) { setErrores({ [res.status === 403 ? 'actual' : 'nueva']: datos.error || 'No se pudo cambiar la contraseña.' }); return; }
      avisar('Contraseña cambiada. Úsala la próxima vez que entres.', 'exito');
      onCerrar();
    } catch (error) {
      console.error('Error al cambiar la contraseña:', error);
      avisar('No se pudo cambiar la contraseña. Revisa tu conexión.', 'error');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Ventana titulo="Mi cuenta" descripcion={nombrePresentable(user?.name)} onCerrar={onCerrar}>
      <div className="space-y-6">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Dato titulo="Usuario">{user?.username}</Dato>
          <Dato titulo="Perfil">{esSoporte ? 'Soporte TI' : 'Cliente'}</Dato>
          <Dato titulo="Campaña">{user?.campana}</Dato>
          {esSoporte && <Dato titulo="Grupos">{(user?.gruposAsignados || []).map(textoDeCatalogo).join(', ')}</Dato>}
        </dl>

        <div className="flex items-center justify-between gap-4 pt-5 border-t border-slate-700">
          <div>
            <p id="cuenta-sonido" className="text-sm font-medium text-slate-100">Sonido de los avisos</p>
            <p className="text-xs text-slate-400 mt-0.5">Solo cambia en este navegador.</p>
          </div>
          <button type="button" role="switch" aria-checked={conSonido} aria-labelledby="cuenta-sonido" onClick={cambiarSonido}
            className={`relative w-11 h-6 rounded-full shrink-0 transition-colors cursor-pointer ${conSonido ? 'bg-indigo-600' : 'bg-slate-600'}`}>
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full transition-transform ${conSonido ? 'translate-x-5' : ''}`} style={{ backgroundColor: '#fff' }} />
          </button>
        </div>

        <form onSubmit={guardar} noValidate className="space-y-4 pt-5 border-t border-slate-700">
          <h3 className="text-sm font-semibold text-white">Cambiar contraseña</h3>
          <input type="text" name="username" autoComplete="username" value={user?.username || ''} readOnly hidden />
          <CampoClave id="cuenta-actual" etiqueta="Contraseña actual" valor={actual} onCambiar={setActual} autoComplete="current-password" error={errores.actual} />
          <CampoClave id="cuenta-nueva" etiqueta="Contraseña nueva" valor={nueva} onCambiar={setNueva} autoComplete="new-password" error={errores.nueva} ayuda={`Al menos ${MINIMO} caracteres. Una frase corta es fácil de recordar.`} />
          <CampoClave id="cuenta-repetida" etiqueta="Repite la nueva" valor={repetida} onCambiar={setRepetida} autoComplete="new-password" error={errores.repetida} />
          <div className="flex justify-end">
            <button type="submit" disabled={guardando || !actual || !nueva || !repetida} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : 'Cambiar contraseña'}</button>
          </div>
        </form>
      </div>
    </Ventana>
  );
}
