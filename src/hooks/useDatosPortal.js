import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAvisos } from '../components/Avisos';

// Datos del portal (tickets, usuarios, grupos, campañas, categorías, encuestas) y conexión en tiempo real.
// Solo carga cuando hay sesión iniciada. Socket.io avisa cada cambio y se recargan los tickets.
// El servidor manda cada aviso solo a quien le corresponde (soporte recibe todos).
const DIAS_RECIENTES = 90;
// Varios avisos seguidos (una edición masiva, un mensaje con respuesta automática) se atienden con una sola recarga
const ESPERA_RECARGA_MS = 400;
// Mismo usuario sin importar mayúsculas ni espacios (igual que el servidor al elegir a quién avisar)
const mismoUsuario = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export default function useDatosPortal({ isLoggedIn, user, reproducirAlerta }) {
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

    const avisarCambios = (nuevos) => {
      if (ticketsRef.current.length === 0) return;
      const anteriores = new Map(ticketsRef.current.map(t => [String(t.folio), t]));
      nuevos.forEach(nuevo => {
        const anterior = anteriores.get(String(nuevo.folio));
        if (!anterior) return;
        if (anterior.estatus !== nuevo.estatus) reproducirAlerta(`Ticket #${nuevo.folio} cambió a: ${nuevo.estatus}`);
        else if (anterior.tecnico !== nuevo.tecnico) reproducirAlerta(`Ticket #${nuevo.folio} asignado a: ${nuevo.tecnico}`);
      });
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

    // Aviso al autor de una sugerencia / reporte cuando el administrador la responde o cambia su estatus
    // (soporte también recibe este evento: solo suena para el autor)
    socket.on('buzonRespondido', (data) => {
      if (!data || !data.username || !mismoUsuario(data.username, userRef.current?.username)) return;
      reproducirAlerta(data.estatus === 'APLICADO'
        ? '¡Tu sugerencia fue aplicada! Gracias por ayudarnos a mejorar.'
        : `Tu ${String(data.tipo || 'sugerencia').toLowerCase()} del Buzón fue ${data.conRespuesta ? 'respondida' : 'actualizada'}.`);
    });

    socket.on('nuevoFeedbackBuzon', (data) => {
      reproducirAlerta(`Nuevo comentario en el Buzón (${String(data?.tipo || 'sugerencia').toLowerCase()}) de ${data?.usuario || 'Usuario'}`);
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
  }, [isLoggedIn, reproducirAlerta]);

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
  const recargarTickets = useCallback(() => { recargarRef.current?.tickets(); }, []);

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
