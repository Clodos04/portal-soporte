import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parsearFechaLocal } from '../utils/sla';
import { sonar } from '../utils/sonido';

const DURACION_CUADRO_MS = 5000;

// Avisos del portal. La campana junta dos clases:
//  - los guardados en el servidor, que son de esta persona y siguen ahí aunque cierre el portal;
//  - los de esta sesión (una solicitud nueva, un SLA por vencer), que son para todo soporte y no se guardan.
// Cada aviso en vivo muestra además un cuadro, suena y, si el navegador lo permite, lanza su notificación.
export default function useNotificaciones({ isLoggedIn, onAbrir }) {
  const [alertaVisual, setAlertaVisual] = useState(null); // { texto, folio, tipo }
  const [guardados, setGuardados] = useState([]);
  const [deSesion, setDeSesion] = useState([]);
  const abrirRef = useRef(onAbrir);
  useEffect(() => { abrirRef.current = onAbrir; }, [onAbrir]);
  const relojCuadro = useRef(null);

  useEffect(() => {
    if (!isLoggedIn) { setGuardados([]); setDeSesion([]); setAlertaVisual(null); return; }
    let vigente = true;
    fetch('/api/notificaciones')
      .then(res => (res.ok ? res.json() : []))
      .then(lista => { if (vigente && Array.isArray(lista)) setGuardados(lista); })
      .catch(err => console.error('Error al cargar los avisos:', err));
    return () => { vigente = false; clearTimeout(relojCuadro.current); };
  }, [isLoggedIn]);

  const mostrar = useCallback((aviso) => {
    sonar();
    setAlertaVisual(aviso);
    clearTimeout(relojCuadro.current);
    relojCuadro.current = setTimeout(() => setAlertaVisual(null), DURACION_CUADRO_MS);
    if ('Notification' in window && Notification.permission === 'granted') {
      const nativa = new Notification('CTI - Actualización', { body: aviso.texto, icon: '/favicon.svg' });
      nativa.onclick = () => { window.focus(); abrirRef.current?.(aviso); nativa.close(); };
    }
  }, []);

  // Aviso de esta sesión: `extra` puede traer { folio, tipo } para abrirlo con un clic
  const reproducirAlerta = useCallback((texto, extra = {}) => {
    const aviso = { ...extra, id: `s-${Date.now()}-${Math.random()}`, texto, fecha: new Date(), leida: false };
    setDeSesion(prev => [aviso, ...prev].slice(0, 30));
    mostrar(aviso);
  }, [mostrar]);

  // Aviso personal que acaba de mandar el servidor. `visto`: tiene abierto ese chat, así que no queda sin leer;
  // `callado`: además el propio chat ya avisó
  const recibirAviso = useCallback((aviso, { visto = false, callado = false } = {}) => {
    setGuardados(prev => [{ ...aviso, leida: visto ? 1 : aviso.leida }, ...prev.filter(a => a.id !== aviso.id)].slice(0, 40));
    if (!callado) mostrar(aviso);
  }, [mostrar]);

  const marcarEnServidor = (cuerpo) => fetch('/api/notificaciones/leidas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })
    .catch(err => console.error('No se pudieron marcar los avisos como leídos:', err));

  const marcarLeidas = useCallback(() => {
    setGuardados(prev => prev.map(n => ({ ...n, leida: 1 })));
    setDeSesion(prev => prev.map(n => ({ ...n, leida: true })));
    marcarEnServidor({});
  }, []);
  const marcarFolioLeido = useCallback((folio) => {
    if (!folio) return;
    const quitar = (lista) => (lista.some(n => !n.leida && String(n.folio) === String(folio)) ? lista.map(n => (String(n.folio) === String(folio) ? { ...n, leida: 1 } : n)) : lista);
    setGuardados(quitar);
    setDeSesion(quitar);
    marcarEnServidor({ folio: String(folio) });
  }, []);
  const limpiarNotificaciones = useCallback(() => {
    setGuardados([]);
    setDeSesion([]);
    fetch('/api/notificaciones', { method: 'DELETE' }).catch(err => console.error('No se pudieron borrar los avisos:', err));
  }, []);

  const notificaciones = useMemo(() => [
    ...guardados.map(n => ({ ...n, id: `g-${n.id}`, fecha: parsearFechaLocal(n.created_at) || new Date(), leida: !!Number(n.leida) })),
    ...deSesion
  ].sort((a, b) => b.fecha - a.fecha), [guardados, deSesion]);

  return { alertaVisual, notificaciones, reproducirAlerta, recibirAviso, marcarLeidas, marcarFolioLeido, limpiarNotificaciones, ocultarAlerta: () => setAlertaVisual(null) };
}
