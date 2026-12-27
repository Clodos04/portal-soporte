import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAvisos } from '../components/Avisos';
import { nombrePresentable } from '../utils/texto';

// Datos del portal (tickets, usuarios, grupos, campañas, categorías, encuestas) y conexión en tiempo real.
// Solo carga cuando hay sesión iniciada. Socket.io avisa cada cambio y se recargan los tickets.
// El servidor manda cada aviso solo a quien le corresponde (soporte recibe todos).
const DIAS_RECIENTES = 90;
// Varios avisos seguidos (una edición masiva, un mensaje con respuesta automática) se atienden con una sola recarga
const ESPERA_RECARGA_MS = 400;
// Misma persona sin importar mayúsculas ni espacios (igual que el servidor al elegir a quién avisar)
const mismaPersona = (a, b) => !!String(a || '').trim() && String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// Más cambios que estos en una sola recarga (una edición en grupo) se resumen en un solo aviso
const MAX_AVISOS_SEGUIDOS = 3;
// Un aviso personal y la recarga de la lista hablan del mismo cambio: no se avisa dos veces
const VENTANA_DUPLICADO_MS = 6000;

export default function useDatosPortal({ isLoggedIn, user, folioVisto = null, reproducirAlerta, recibirAviso, marcarFolioLeido, alCambiarCuenta }) {
  const { avisar } = useAvisos();
  const [tickets, setTickets] = useState([]);
  const [usuarios, setUsuarios] = useState([]);
  const [grupos, setGrupos] = useState([]);
  const [campanas, setCampanas] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [estadisticasEncuestas, setEstadisticasEncuestas] = useState([]);
  // Primera carga de tickets: mientras no termina (o si falla) las pantallas no deben mostrar ceros como si fueran reales
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState(false);
  // Sube cada vez que llega un evento de chat o de ticket por Socket.io; el chat en vivo la usa para actualizarse al instante
  const [senalChat, setSenalChat] = useState(0);
  // true mientras Socket.io está conectado (indicador "En vivo" del encabezado)
  const [enVivo, setEnVivo] = useState(false);
  // Carga inicial = tickets activos + cerrados de los últimos DIAS_RECIENTES. El historial completo se pide a demanda.
  const [totalTickets, setTotalTickets] = useState(0);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const historialCompletoRef = useRef(false);
  const recargarRef = useRef(null);

  const userRef = useRef(null);
  useEffect(() => { userRef.current = user; }, [user]);
  const folioVistoRef = useRef(null);
  useEffect(() => { folioVistoRef.current = folioVisto; }, [folioVisto]);
  const ticketsRef = useRef([]);
  useEffect(() => { ticketsRef.current = tickets; }, [tickets]);

  useEffect(() => {
    if (!isLoggedIn) return;
    let vigente = true; // false al cerrar sesión: una respuesta tardía ya no se guarda
    let turno = 0;      // si dos recargas se cruzan, solo cuenta la más reciente
    let espera = null;

    if ('Notification' in window && Notification.permission !== 'granted') {
      Notification.requestPermission();
    }

    // A cada persona el servidor le avisa de lo suyo (evento «notificacion»). Soporte además se entera de lo que cambió otro técnico.
    const yaAvisados = new Map(); // folio -> momento del último aviso personal
    const avisarCambios = (nuevos) => {
      if (ticketsRef.current.length === 0 || userRef.current?.role !== 'support') return;
      const anteriores = new Map(ticketsRef.current.map(t => [String(t.folio), t]));
      const textos = nuevos.flatMap(nuevo => {
        const anterior = anteriores.get(String(nuevo.folio));
        if (!anterior || Date.now() - (yaAvisados.get(String(nuevo.folio)) || 0) < VENTANA_DUPLICADO_MS) return [];
        if (anterior.estatus !== nuevo.estatus) return [{ folio: nuevo.folio, texto: `El ticket #${nuevo.folio} cambió a: ${nuevo.estatus === 'En Proceso' ? 'En proceso' : nuevo.estatus}` }];
        if (anterior.tecnico !== nuevo.tecnico) return [{ folio: nuevo.folio, texto: `El ticket #${nuevo.folio} lo atiende: ${nombrePresentable(nuevo.tecnico)}` }];
        return [];
      });
      if (textos.length > MAX_AVISOS_SEGUIDOS) reproducirAlerta(`Cambiaron ${textos.length} tickets`);
      else textos.forEach(({ texto, folio }) => reproducirAlerta(texto, { folio, tipo: 'estado' }));
    };

    // Devuelve true si los tickets quedaron al día
    const cargarTickets = async () => {
      const miTurno = ++turno;
      try {
        const res = await fetch(historialCompletoRef.current ? '/api/tickets' : `/api/tickets?reciente=${DIAS_RECIENTES}`);
        let datos = await res.json();
        if (!res.ok || !Array.isArray(datos)) throw new Error('Respuesta inesperada del servidor');
        // Solo en desarrollo: con ?demo en la dirección se muestran tickets de ejemplo en lugar de los reales
        const demo = import.meta.env.DEV && new URLSearchParams(window.location.search).has('demo');
        if (demo) datos = (await import('../utils/datosDemo')).generarTicketsDemo();
        if (!vigente || miTurno !== turno) return true;
        const total = parseInt(res.headers.get('X-Total-Count'), 10);
        setTotalTickets(Number.isFinite(total) ? total : datos.length);
        if (!demo) avisarCambios(datos);
        setTickets(datos);
        setErrorCarga(false);
        return true;
      } catch (err) {
        console.error('Error al cargar los tickets:', err);
        // Si ya había datos en pantalla se conservan; el indicador «En vivo» muestra que no hay conexión
        if (vigente && miTurno === turno && ticketsRef.current.length === 0) setErrorCarga(true);
        return false;
      } finally {
        if (vigente && miTurno === turno) setCargando(false);
      }
    };

    const cargarLista = async (url, guardar) => {
      try {
        const res = await fetch(url);
        const datos = await res.json();
        if (!vigente || !res.ok) return;
        const lista = Array.isArray(datos) ? datos : datos?.historial;
        if (Array.isArray(lista)) guardar(lista);
      } catch (err) {
        console.error(`Error al cargar ${url}:`, err);
      }
    };

    const cargarTodo = () => {
      cargarLista('/api/usuarios', setUsuarios);
      cargarLista('/api/grupos', setGrupos);
      cargarLista('/api/campanas', setCampanas);
      cargarLista('/api/categorias', setCategorias);
      cargarLista('/api/encuestas/reporte', setEstadisticasEncuestas);
      return cargarTickets();
    };

    const recargarPronto = () => {
      if (espera) return;
      espera = setTimeout(() => { espera = null; cargarTickets(); }, ESPERA_RECARGA_MS);
    };

    recargarRef.current = { tickets: cargarTickets, todo: cargarTodo };
    cargarTodo();

    // CONEXIÓN ESTABLE EN TIEMPO REAL CON SOCKET.IO
    const socket = io();
    let yaSeConecto = false;
    socket.on('connect', () => {
      setEnVivo(true);
      // Al volver de un corte se piden los cambios que no llegaron mientras no había conexión
      if (yaSeConecto) { setSenalChat(n => n + 1); recargarPronto(); }
      yaSeConecto = true;
    });
    socket.on('disconnect', (motivo) => {
      setEnVivo(false);
      // Socket.io reintenta solo, menos cuando fue el servidor quien cortó (por ejemplo, al cambiar la contraseña)
      if (motivo === 'io server disconnect') setTimeout(() => { if (vigente) socket.connect(); }, 1000);
    });
    socket.on('connect_error', () => setEnVivo(false));

    const alCambiarAlgo = () => {
      setSenalChat(n => n + 1);
      recargarPronto();
    };
    socket.on('ticketActualizado', alCambiarAlgo);
    socket.on('nuevoMensajeChat', alCambiarAlgo);

    socket.on('cuentaActualizada', () => { alCambiarCuenta(); recargarPronto(); });

    // Aviso personal: ya quedó guardado en el servidor. Con ese chat abierto no queda sin leer, y si es un mensaje, el propio chat avisa.
    socket.on('notificacion', (aviso) => {
      if (!aviso) return;
      if (aviso.folio) yaAvisados.set(String(aviso.folio), Date.now());
      const visto = !!aviso.folio && String(aviso.folio) === String(folioVistoRef.current || '');
      recibirAviso(aviso, { visto, callado: visto && aviso.tipo === 'mensaje' });
      if (visto) marcarFolioLeido(aviso.folio);
    });
    // Llegó una solicitud (o alguien reabrió la suya): se entera todo soporte, menos quien la creó o a quien ya se le avisó por ser suya
    socket.on('ticketNuevo', (t) => {
      if (!t) return;
      recargarPronto();
      const yo = userRef.current?.name;
      if (mismaPersona(t.creador, yo) || mismaPersona(t.tecnico, yo)) return;
      yaAvisados.set(String(t.folio), Date.now());
      const quien = nombrePresentable(t.creador) || 'Alguien';
      reproducirAlerta(t.reabierto ? `${quien} reabrió #${t.folio}: ${t.asunto}` : `${t.prioridad === 'URGENTE' ? 'Urgente. ' : ''}Nueva solicitud de ${quien}: ${t.asunto || `#${t.folio}`}`, { folio: t.folio, tipo: 'nuevo' });
    });

    socket.on('nuevoFeedbackBuzon', (data) => {
      reproducirAlerta(`Nuevo comentario en el Buzón (${String(data?.tipo || 'sugerencia').toLowerCase()}) de ${nombrePresentable(data?.usuario) || 'un usuario'}`, { tipo: 'buzon' });
    });

    return () => {
      vigente = false;
      clearTimeout(espera);
      socket.disconnect();
      recargarRef.current = null;
      historialCompletoRef.current = false;
      // Al cerrar sesión no queda nada en memoria: en un equipo compartido la siguiente persona no debe ver lo de la anterior
      setEnVivo(false);
      setTickets([]); setUsuarios([]); setGrupos([]); setCampanas([]); setCategorias([]); setEstadisticasEncuestas([]);
      setTotalTickets(0); setErrorCarga(false); setCargando(true);
    };
  }, [isLoggedIn, reproducirAlerta, recibirAviso, marcarFolioLeido, alCambiarCuenta]);

  // Trae también los tickets cerrados más antiguos (y los mantiene al recargar por eventos en vivo)
  const cargarHistorialCompleto = async () => {
    historialCompletoRef.current = true;
    setCargandoHistorial(true);
    const listo = recargarRef.current ? await recargarRef.current.tickets() : false;
    setCargandoHistorial(false);
    if (!listo) {
      historialCompletoRef.current = false;
      avisar('No se pudo cargar el historial completo. Intenta de nuevo.', 'error');
    }
  };

  const reintentarCarga = useCallback(() => {
    setErrorCarga(false);
    setCargando(true);
    recargarRef.current?.todo();
  }, []);

  // Tras cambiar tickets desde una pantalla: no espera al aviso en vivo, que no llega si se cortó la conexión
  const recargarTickets = useCallback(async () => { await recargarRef.current?.tickets(); }, []);

  const historial = {
    parcial: totalTickets > tickets.length,
    cargados: tickets.length,
    total: Math.max(totalTickets, tickets.length),
    dias: DIAS_RECIENTES,
    cargando: cargandoHistorial,
    cargarTodo: cargarHistorialCompleto
  };

  return {
    historial,
    cargando, errorCarga, reintentarCarga, recargarTickets,
    tickets, setTickets,
    usuarios, setUsuarios,
    grupos, setGrupos,
    campanas,
    categorias, setCategorias,
    estadisticasEncuestas, setEstadisticasEncuestas,
    senalChat, enVivo
  };
}
