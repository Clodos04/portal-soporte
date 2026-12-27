import React, { useState, useEffect, useCallback, lazy, Suspense } from 'react';

import Header from './components/Header';
import Menu from './components/Menu';
import ColumnCustomizerModal from './components/ColumnCustomizerModal';
import useColumnas from './hooks/useColumnas';
import { NOMBRE_COLUMNA } from './utils/columnas';
import EditarSolicitudModal from './components/EditarSolicitudModal';
import ReabrirSolicitud from './components/ReabrirSolicitud';

import Login from './views/Login';
import Dashboard from './views/Dashboard';
import SolicitudesView from './views/SolicitudesView';
import NuevaSolicitudView from './views/NuevaSolicitudView';
import LiveChatView from './views/LiveChatView'; 
import AlertaIncidenteMasivo from './components/AlertaIncidenteMasivo';
import AlertaUrgentesFueraHorario from './components/AlertaUrgentesFueraHorario';

import Buscador from './components/Buscador';
import { EsqueletoPanel, EstadoVacio } from './components/Estados';
import ZonaSegura from './components/ZonaSegura';
import { CloudOff } from 'lucide-react';

// Pantallas que no se usan al entrar: se descargan solo cuando alguien las abre
const AdminReportesView = lazy(() => import('./views/AdminReportesView'));
const CentinelaDetallesView = lazy(() => import('./views/CentinelaDetallesView'));
const BuzonSugerenciasView = lazy(() => import('./views/BuzonSugerenciasView'));
const AdminAsistenteView = lazy(() => import('./views/AdminAsistenteView'));
const ActividadesView = lazy(() => import('./views/ActividadesView'));
const AdminGruposView = lazy(() => import('./views/AdminGruposView'));
const AdminUsuariosView = lazy(() => import('./views/AdminUsuariosView'));
const AdminCategoriasView = lazy(() => import('./views/AdminCategoriasView'));
const AdminSubcategoriasView = lazy(() => import('./views/AdminSubcategoriasView'));
const AdminCampanasView = lazy(() => import('./views/AdminCampanasView'));
const AyudaView = lazy(() => import('./views/AyudaView'));
const MiCuenta = lazy(() => import('./components/MiCuenta'));
const EncuestaView = lazy(() => import('./views/EncuestaView'));
import useTema from './hooks/useTema';
import useNotificaciones from './hooks/useNotificaciones';
import useAyuda from './hooks/useAyuda';
import useDatosPortal from './hooks/useDatosPortal';
import useAlertasSla from './hooks/useAlertasSla';
import useAtajoBuscador from './hooks/useAtajoBuscador';
import useTicketsNuevos from './hooks/useTicketsNuevos';
import { construirHash, interpretarHash } from './utils/rutas';
import { nombrePresentable, listaDeGrupos } from './utils/texto';
import { subirAdjunto } from './utils/adjuntos';
import { useAvisos } from './components/Avisos';
import { slaCambio } from './utils/claveSla';

const TITULO_PORTAL = document.title;

// El servidor manda los mismos datos al entrar, al restaurar la sesión y cuando soporte cambia algo de la cuenta
const usuarioDesde = (datos) => {
  const esAdmin = String(datos.nivel || '').toUpperCase().includes('ADMIN');
  return {
    name: datos.name || `${datos.nombre || ''} ${datos.paterno || ''}`.trim() || datos.username,
    role: esAdmin ? 'support' : 'client',
    nivel: esAdmin ? 'ADMINISTRADOR' : 'CLIENTE',
    username: datos.username,
    gruposAsignados: listaDeGrupos(datos.gruposAsignados),
    campana: datos.campana || '*111'
  };
};

function App() {
  const { avisar, confirmar, pedirClave } = useAvisos();
  const [isLoggedIn, setIsLoggedIn] = useState(false); 
  // true mientras se pregunta si ya había una sesión abierta: así no se ve el login por un instante al recargar
  const [restaurando, setRestaurando] = useState(true);
  const [user, setUser] = useState(null); 
  const [currentView, setCurrentView] = useState('inicio'); 

  const [isColumnCustomizerOpen, setIsColumnCustomizerOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  
  const [folioChatActivo, setFolioChatActivo] = useState(null); 
  const [ticketEnEdicion, setTicketEnEdicion] = useState(null);
  const [cerrarAlEditar, setCerrarAlEditar] = useState(false); // «Cerrar ticket» del chat abre la ventana con el estado ya en Cerrado
  const [ticketParaEncuesta, setTicketParaEncuesta] = useState(null);
  const [ticketAReabrir, setTicketAReabrir] = useState(null);
  const [articuloActivo, setArticuloActivo] = useState(null); // artículo abierto del centro de ayuda
  const [cuentaAbierta, setCuentaAbierta] = useState(false);

  const [categoriaParaSubcategorias, setCategoriaParaSubcategorias] = useState(null);
  const [filtroSolicitudesInicial, setFiltroSolicitudesInicial] = useState(null);
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [buscadorAbierto, setBuscadorAbierto] = useState(false);

  const { isDarkMode, toggleTheme } = useTema();
  const { alertaVisual, notificaciones, reproducirAlerta, recibirAviso, marcarLeidas, marcarFolioLeido, limpiarNotificaciones, ocultarAlerta } = useNotificaciones({ isLoggedIn, onAbrir: abrirAviso });
  const ayuda = useAyuda(isLoggedIn);
  const folioEnPantalla = currentView === 'live-chat' ? folioChatActivo : null;
  const actualizarCuenta = useCallback(() => {
    fetch('/api/me').then(res => (res.ok ? res.json() : null)).then(data => { if (data?.user) setUser(usuarioDesde(data.user)); }).catch(() => {});
  }, []);
  const {
    tickets, setTickets, usuarios, setUsuarios, grupos, setGrupos, campanas, cargando, errorCarga, reintentarCarga, recargarTickets,
    categorias, setCategorias, estadisticasEncuestas, setEstadisticasEncuestas, senalChat, enVivo, historial
  } = useDatosPortal({ isLoggedIn, user, folioVisto: folioEnPantalla, reproducirAlerta, recibirAviso, marcarFolioLeido, alCambiarCuenta: actualizarCuenta });
  useAlertasSla({ isLoggedIn, user, tickets, categorias, reproducirAlerta });
  const foliosNuevos = useTicketsNuevos(tickets);

  // Abrir el chat o la ventana de un ticket deja leídos sus avisos
  const folioAbierto = folioEnPantalla || (isEditModalOpen && ticketEnEdicion ? ticketEnEdicion.folio : null);
  useEffect(() => { if (isLoggedIn && folioAbierto) marcarFolioLeido(folioAbierto); }, [isLoggedIn, folioAbierto, marcarFolioLeido]);

  // La pestaña del navegador dice cuántos avisos faltan por leer
  const sinLeer = notificaciones.filter(n => !n.leida).length;
  useEffect(() => { document.title = sinLeer > 0 ? `(${sinLeer}) ${TITULO_PORTAL}` : TITULO_PORTAL; }, [sinLeer]);

  // Al cambiar de pantalla se vuelve al inicio de la página (antes se conservaba el scroll anterior)
  useEffect(() => { window.scrollTo(0, 0); }, [currentView]);
  const alternarBuscador = useCallback(() => setBuscadorAbierto(abierto => !abierto), []);
  useAtajoBuscador(isLoggedIn, alternarBuscador);

  // ── Direcciones por pantalla (hash): "atrás" del navegador, favoritos y enlaces compartibles ──
  const [rutaLista, setRutaLista] = useState(false);
  const [folioTicketPendiente, setFolioTicketPendiente] = useState(null);
  const esAdminUsuario = user?.role === 'support';

  const aplicarHash = useCallback(() => {
    const { vista, folioChat, folioTicket, articulo } = interpretarHash(window.location.hash, { esAdmin: esAdminUsuario });
    if (vista === 'encuesta-ti' && !ticketParaEncuesta) { setCurrentView('inicio'); return; }
    setCurrentView(vista);
    if (folioChat) setFolioChatActivo(folioChat);
    setArticuloActivo(articulo);
    if (folioTicket) {
      setFolioTicketPendiente(folioTicket);
    } else {
      setFolioTicketPendiente(null);
      setIsEditModalOpen(false);
      setTicketEnEdicion(null);
    }
  }, [esAdminUsuario, ticketParaEncuesta]);

  // Al iniciar sesión (o restaurarla) se respeta la dirección con la que se llegó
  useEffect(() => {
    if (!isLoggedIn) { setRutaLista(false); return; }
    aplicarHash();
    setRutaLista(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoggedIn]);

  // Botón "atrás" / "adelante" del navegador y enlaces pegados en la barra de direcciones
  useEffect(() => {
    if (!isLoggedIn) return;
    window.addEventListener('hashchange', aplicarHash);
    return () => window.removeEventListener('hashchange', aplicarHash);
  }, [isLoggedIn, aplicarHash]);

  // La interfaz manda: cada cambio de pantalla, chat o ticket abierto actualiza la dirección
  useEffect(() => {
    if (!isLoggedIn || !rutaLista || folioTicketPendiente) return;
    const deseado = construirHash(currentView, {
      folioChat: folioChatActivo,
      folioTicket: isEditModalOpen && ticketEnEdicion ? ticketEnEdicion.folio : null,
      articulo: articuloActivo
    });
    const actual = window.location.hash || '#/';
    if (actual === deseado) return;
    // Al cerrar un ticket la dirección "retrocede" a la pantalla sin apilar otra entrada en el historial
    if (actual.startsWith(deseado + '/')) window.history.replaceState(null, '', deseado);
    else window.location.hash = deseado;
  }, [isLoggedIn, rutaLista, folioTicketPendiente, currentView, folioChatActivo, articuloActivo, isEditModalOpen, ticketEnEdicion]);

  // Si la dirección trae un ticket, se abre en cuanto los tickets terminan de cargar
  useEffect(() => {
    if (!folioTicketPendiente) return;
    const encontrado = tickets.find(t => String(t.folio) === String(folioTicketPendiente));
    if (encontrado) {
      setTicketEnEdicion(encontrado);
      setCerrarAlEditar(false);
      setIsEditModalOpen(true);
      setFolioTicketPendiente(null);
    } else if (tickets.length > 0) {
      setFolioTicketPendiente(null);
    }
  }, [folioTicketPendiente, tickets]);

  // Las pantallas que muestran tickets esperan la primera carga; así no aparecen ceros ni «sin solicitudes» por un momento
  const esperandoTickets = cargando && ['inicio', 'solicitudes', 'admin-reportes', 'centinela-detalles', 'encuesta-ti'].includes(currentView);

  const columnas = useColumnas(user);

  const iniciarSesion = (datos) => {
    setUser(usuarioDesde(datos));
    setIsLoggedIn(true);
  };

  // Restaurar la sesión (cookie httpOnly) al recargar la página
  useEffect(() => {
    fetch('/api/me')
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (data && data.user) iniciarSesion(data.user); })
      .catch(() => {})
      .finally(() => setRestaurando(false));
  }, []);

  const cerrarSesion = () => {
    fetch('/api/logout', { method: 'POST' }).catch(() => {});
    setIsLoggedIn(false);
    setUser(null);
    // Nada de esta sesión queda abierto para la siguiente persona que use el equipo (los datos los vacía useDatosPortal)
    setCurrentView('inicio');
    setFolioChatActivo(null);
    setIsEditModalOpen(false);
    setTicketEnEdicion(null);
    setTicketParaEncuesta(null);
    setTicketAReabrir(null);
    setArticuloActivo(null);
    setCuentaAbierta(false);
    setCategoriaParaSubcategorias(null);
    setFiltroSolicitudesInicial(null);
    setBuscadorAbierto(false);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  };

  // Pide un cambio al servidor. Devuelve { ok, datos }; si falla avisa el motivo y no hace falta más.
  const pedirCambio = async (url, metodo, cuerpo, mensajeError) => {
    try {
      const res = await fetch(url, {
        method: metodo,
        ...(cuerpo ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : {})
      });
      const datos = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true, datos };
      avisar(datos.error || mensajeError, 'error');
    } catch (err) {
      console.error(mensajeError, err);
      avisar(`${mensajeError} Revisa tu conexión.`, 'error');
    }
    return { ok: false, datos: {} };
  };

  const handleTomarTicket = async (folio) => {
    const nombreTecnico = user?.name || 'Soporte Técnico';
    const cambios = { tecnico: nombreTecnico, estatus: 'En Proceso', colorEstatus: 'bg-orange-500' };
    // «tomar» hace que el servidor lo rechace si otro técnico se adelantó
    const { ok } = await pedirCambio(`/api/tickets/${encodeURIComponent(folio)}`, 'PUT', { ...cambios, tomar: true }, `No se pudo tomar el ticket #${folio}.`);
    if (!ok) return;
    setTickets(prev => prev.map(t => (String(t.folio) === String(folio) ? { ...t, ...cambios } : t)));
    reproducirAlerta(`Has tomado el ticket #${folio}`);
    await pedirCambio('/api/chat', 'POST', {
      folio,
      remitente: 'Sistema',
      texto: `El técnico ${nombrePresentable(nombreTecnico)} ha tomado tu solicitud y se encuentra en camino a tu posición.`
    }, 'Tomaste el ticket, pero no se pudo avisar por el chat.');
  };

  // Devuelve true si el cambio se guardó. Si cambia o agrega algún SLA, antes pide la clave de SLA.
  const handleSetCategorias = async (nuevasCategorias) => {
    const headers = { 'Content-Type': 'application/json' };
    if (slaCambio(categorias, nuevasCategorias)) {
      const clave = await pedirClave('Cambiar un SLA requiere la clave de SLA.', { textoConfirmar: 'Guardar cambio' });
      if (!clave) return false;
      headers['X-Clave-SLA'] = clave;
    }
    try {
      const res = await fetch('/api/categorias/sincronizar', { method: 'POST', headers, body: JSON.stringify(nuevasCategorias) });
      if (!res.ok) {
        const datos = await res.json().catch(() => ({}));
        avisar(res.status === 403 && datos.requiereClaveSla ? 'Clave de SLA incorrecta. No se guardó ningún cambio.' : (datos.error || 'No se pudo guardar el cambio.'), 'error');
        return false;
      }
      setCategorias(nuevasCategorias);
      return true;
    } catch (err) {
      console.error('Error al sincronizar categorías:', err);
      avisar('No se pudo guardar el cambio. Revisa tu conexión.', 'error');
      return false;
    }
  };

  const usuariosPorGrupo = grupos.reduce((acc, grupo) => {
    acc[grupo] = usuarios
      .filter(u => u.estatus === 'ACTIVO' && u.gruposAsignados && u.gruposAsignados.includes(grupo))
      .map(u => `${u.nombre} ${u.paterno}`);
    return acc;
  }, {});

  // Devuelven true si el servidor lo guardó
  const handleAgregarGrupo = async (nuevoGrupo) => {
    const { ok } = await pedirCambio('/api/grupos', 'POST', { nombre: nuevoGrupo }, 'No se pudo agregar el grupo.');
    if (ok) setGrupos(prev => [...prev, nuevoGrupo]);
    return ok;
  };

  const handleEliminarGrupo = async (grupoAEliminar) => {
    const { ok } = await pedirCambio(`/api/grupos/${encodeURIComponent(grupoAEliminar)}`, 'DELETE', null, 'No se pudo eliminar el grupo.');
    if (ok) setGrupos(prev => prev.filter(g => g !== grupoAEliminar));
    return ok;
  };

  // Devuelve true si la solicitud quedó creada; si no, el formulario conserva lo escrito.
  const handleAgregarTicket = async (nuevoTicket) => {
    // El asistente guiado ya la guardó: solo falta mostrarla con su folio oficial
    if (nuevoTicket.yaGuardadoEnBD) {
      const copiaLimpia = { ...nuevoTicket };
      delete copiaLimpia.yaGuardadoEnBD;
      setTickets(prev => [copiaLimpia, ...prev.filter(t => t.folio !== copiaLimpia.folio)]);
      abrirChat(copiaLimpia.folio);
      return true;
    }

    const { archivo, ...ticketSinArchivo } = nuevoTicket; // el archivo se sube aparte, tras crear el folio
    const { ok, datos } = await pedirCambio('/api/tickets', 'POST', ticketSinArchivo, 'No se pudo guardar la solicitud. Lo que escribiste sigue aquí.');
    if (!ok) return false;
    const folioFinal = datos.folio || nuevoTicket.folio;
    if (archivo && datos.folio) {
      const subida = await subirAdjunto(datos.folio, archivo);
      if (!subida.ok) avisar(`El ticket se creó, pero el archivo no se adjuntó: ${subida.error}`, 'error');
    }
    const ticketConFolioOficial = { ...ticketSinArchivo, folio: folioFinal, id: datos.id, ...(datos.fueraDeHorario ? { estatus: 'Cerrado', colorEstatus: 'bg-red-600' } : {}) };
    setTickets(prev => [ticketConFolioOficial, ...prev.filter(t => String(t.folio) !== String(folioFinal))]);
    abrirChat(folioFinal);
    return true;
  };

  const abrirChat = (folio) => {
    setFolioChatActivo(folio);
    setCurrentView('live-chat');
  };

  const abrirTicket = (ticket, { cerrar = false } = {}) => {
    setTicketEnEdicion(ticket);
    setCerrarAlEditar(cerrar);
    setIsEditModalOpen(true);
  };

  const abrirAyuda = (articulo = null) => {
    setArticuloActivo(articulo);
    setCurrentView('ayuda');
  };

  // Clic en un aviso (campana, cuadro o notificación del navegador): lleva a lo que cambió
  function abrirAviso({ folio, tipo }) {
    ocultarAlerta();
    if (tipo === 'buzon' || tipo === 'actividad') { setIsEditModalOpen(false); setCurrentView(tipo === 'buzon' ? 'buzon' : 'actividades'); return; }
    if (!folio) return;
    if (tipo === 'mensaje' || tipo === 'reabierto') { setIsEditModalOpen(false); abrirChat(folio); return; }
    const ticket = tickets.find(t => String(t.folio) === String(folio));
    if (ticket) { abrirTicket(ticket); return; }
    // Acaba de llegar y todavía no está en la lista: se pide y se abre en cuanto llega
    recargarTickets().then(() => setFolioTicketPendiente(folio));
  }

  const guardarNotas = (folio, notas) => {
    const conNotas = (t) => (t && String(t.folio) === String(folio) ? { ...t, notas } : t);
    setTickets(prev => prev.map(conNotas));
    setTicketEnEdicion(conNotas);
  };

  const pedirReabrir = (ticket) => {
    setIsEditModalOpen(false);
    setTicketEnEdicion(null);
    setTicketAReabrir(ticket);
  };
  // Devuelve true si se reabrió; si no, la ventana conserva lo escrito
  const handleReabrir = async (ticket, motivo) => {
    const { ok, datos } = await pedirCambio(`/api/tickets/${encodeURIComponent(ticket.folio)}/reabrir`, 'POST', { motivo }, 'No se pudo reabrir la solicitud.');
    if (!ok) return false;
    const { message: _omitido, ...cambios } = datos;
    setTickets(prev => prev.map(t => (String(t.folio) === String(ticket.folio) ? { ...t, ...cambios } : t)));
    setTicketAReabrir(null);
    abrirChat(ticket.folio);
    avisar('Solicitud reabierta. Ya le avisamos a soporte.', 'exito');
    return true;
  };

  const calificarTicket = (ticket) => {
    setTicketParaEncuesta(ticket && ticket.folio ? ticket : null);
    setCurrentView('encuesta-ti');
  };

  const handleCambiarEstatusTablero = async (ticket, nuevoEstatus) => {
    if (nuevoEstatus === 'Cerrado' && !(await confirmar(`¿Cerrar el ticket #${ticket.folio}? Se registrará en el historial de cambios.`, { textoConfirmar: 'Cerrar ticket', peligro: false }))) return;
    const colorEstatus = nuevoEstatus === 'En Proceso' ? 'bg-orange-500' : nuevoEstatus === 'Cerrado' ? 'bg-red-500' : 'bg-green-500';
    const cambiar = (datos) => setTickets(prev => prev.map(t => (t.folio === ticket.folio ? { ...t, ...datos } : t)));
    cambiar({ estatus: nuevoEstatus, colorEstatus });
    const { ok } = await pedirCambio(`/api/tickets/${encodeURIComponent(ticket.folio)}`, 'PUT', { estatus: nuevoEstatus, colorEstatus }, 'No se pudo cambiar el estado; sigue como estaba.');
    if (ok) avisar(`Ticket #${ticket.folio} movido a «${nuevoEstatus === 'En Proceso' ? 'En proceso' : nuevoEstatus}»`, 'exito');
    else cambiar({ estatus: ticket.estatus, colorEstatus: ticket.colorEstatus });
  };

  const handleActualizarTicket = (ticketActualizado) => {
    setTickets(prev => prev.map(t => (t.folio === ticketActualizado.folio ? ticketActualizado : t)));
    setIsEditModalOpen(false);
    setTicketEnEdicion(null);
  };

  // Devuelve { ok: true } o { ok: false, error } para que la pantalla de la encuesta muestre el resultado real
  const handleGuardarEncuesta = async (nuevaEncuesta) => {
    try {
      const res = await fetch('/api/encuestas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nuevaEncuesta)
      });
      const datos = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: datos.error || 'No se pudo guardar la encuesta.' };
      setEstadisticasEncuestas(prev => [...prev, nuevaEncuesta]);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: 'No se pudo conectar con el servidor. Intenta de nuevo.' };
    }
  };

  if (restaurando) return <div className="min-h-screen bg-slate-900" role="status" aria-label="Cargando el portal" />;

  if (!isLoggedIn) {
    return <Login onLogin={iniciarSesion} isDarkMode={isDarkMode} />;
  }

  return (
    <div className="min-h-screen flex bg-slate-900 font-sans text-slate-200 relative">
      {alertaVisual && (
        <div role="status" className="fixed top-20 right-4 sm:right-6 max-w-[min(26rem,calc(100vw-2rem))] z-50 bg-slate-800 border border-indigo-500/50 text-slate-100 rounded-2xl shadow-2xl animate-aviso">
          {alertaVisual.folio || ['buzon', 'actividad'].includes(alertaVisual.tipo) ? (
            <button type="button" onClick={() => abrirAviso(alertaVisual)} className="block w-full text-left px-5 py-4 rounded-2xl hover:bg-slate-700/40 transition-colors cursor-pointer">
              <span className="block text-sm font-medium">{alertaVisual.texto}</span>
              <span className="block text-xs text-indigo-300 mt-1">{alertaVisual.tipo === 'mensaje' ? 'Responder' : 'Abrir'}</span>
            </button>
          ) : <p className="px-5 py-4 text-sm font-medium">{alertaVisual.texto}</p>}
        </div>
      )}

      {isColumnCustomizerOpen && (
        <ColumnCustomizerModal 
          activeColumns={columnas.visibles}
          availableColumns={columnas.ocultas}
          columnLabels={NOMBRE_COLUMNA}
          onClose={() => setIsColumnCustomizerOpen(false)}
          onSave={(nuevas) => { columnas.guardar(nuevas); setIsColumnCustomizerOpen(false); }}
        />
      )}

      {isEditModalOpen && ticketEnEdicion && (
        <EditarSolicitudModal 
          key={ticketEnEdicion.folio}
          ticket={tickets.find(t => String(t.folio) === String(ticketEnEdicion.folio)) || ticketEnEdicion}
          tickets={tickets}
          cerrarAlAbrir={cerrarAlEditar}
          user={user} 
          grupos={grupos}
          usuariosPorGrupo={usuariosPorGrupo}
          categorias={categorias}
          onClose={() => { setIsEditModalOpen(false); setTicketEnEdicion(null); }}
          onActualizar={handleActualizarTicket}
          onAbrirChat={abrirChat}
          onReabrir={pedirReabrir}
          onNotas={guardarNotas}
        />
      )}

      {ticketAReabrir && <ReabrirSolicitud ticket={ticketAReabrir} onReabrir={handleReabrir} onCerrar={() => setTicketAReabrir(null)} />}
      {cuentaAbierta && <Suspense fallback={null}><MiCuenta user={user} onCerrar={() => setCuentaAbierta(false)} /></Suspense>}

      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:bg-indigo-600 focus:text-white focus:px-4 focus:py-2 focus:rounded-lg"
      >
        Saltar al contenido
      </a>

      <Menu
        currentView={currentView}
        setCurrentView={(vista) => { setArticuloActivo(null); setCurrentView(vista); }}
        user={user}
        abierto={menuAbierto}
        onCerrar={() => setMenuAbierto(false)}
        onAbrirBuscador={() => setBuscadorAbierto(true)}
        isDarkMode={isDarkMode}
      />

      <div className="flex-1 min-w-0 flex flex-col">
      <Header
          enVivo={enVivo}
          onAbrirMenu={() => setMenuAbierto(true)}
          onAbrirBuscador={() => setBuscadorAbierto(true)}
          notificaciones={notificaciones}
          onMarcarLeidas={marcarLeidas}
          onLimpiarNotificaciones={limpiarNotificaciones}
          onAbrirAviso={abrirAviso}
          onAbrirCuenta={() => setCuentaAbierta(true)}
        user={user} 
        onLogout={cerrarSesion}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
      />

      <main id="contenido" tabIndex={-1} className="p-4 sm:p-6 pb-10 max-w-7xl w-full mx-auto relative z-0 outline-none">
        {user?.role === 'support' && currentView !== 'live-chat' && (
          <>
            <AlertaUrgentesFueraHorario onVerTickets={() => setCurrentView('solicitudes')} />
            <AlertaIncidenteMasivo onVerTickets={() => setCurrentView('solicitudes')} />
          </>
        )}
        <div key={currentView} className="animate-entrada">
        <ZonaSegura nombre="esta pantalla">
        <Suspense fallback={<EsqueletoPanel />}>
        {errorCarga ? (
          <div className="bg-slate-800 border border-slate-700 rounded-2xl">
            <EstadoVacio icono={CloudOff} titulo="No se pudieron cargar las solicitudes" descripcion="Revisa tu conexión a la red. Si el problema sigue, avisa a Soporte Técnico." accion="Reintentar" onAccion={reintentarCarga} />
          </div>
        ) : esperandoTickets ? <EsqueletoPanel /> : (
        <>
        {currentView === 'inicio' && (
          <Dashboard 
            historial={historial}
            user={user} 
            tickets={tickets} 
            categorias={categorias}
            onIrASolicitudes={(filtro, busqueda = '', grupo = '') => { setFiltroSolicitudesInicial({ filtro, busqueda, grupo }); setCurrentView('solicitudes'); }}
            grupos={grupos}
            estadisticasEncuestas={estadisticasEncuestas}
            onTomarTicket={handleTomarTicket}
            onAbrirChat={abrirChat}
            onIrANuevaSolicitud={() => setCurrentView('nueva-solicitud')} 
            onIrAEncuesta={calificarTicket}
            onAbrirTicket={abrirTicket}
            onIrABuzon={() => setCurrentView('buzon')}
            articulos={ayuda.articulos}
            onAbrirArticulo={abrirAyuda}
            onIrAAyuda={() => abrirAyuda()}
          />
        )}

        {currentView === 'actividades' && user?.role === 'support' && (
          <ActividadesView user={user} usuarios={usuarios} />
        )}

        {currentView === 'buzon' && (
          <BuzonSugerenciasView user={user} />
        )}

        {currentView === 'encuesta-ti' && (
          <EncuestaView 
            tickets={tickets} 
            user={user}
            ticketEspecifico={ticketParaEncuesta}
            onRegresar={() => { setTicketParaEncuesta(null); setCurrentView('inicio'); }} 
            onGuardarEncuesta={handleGuardarEncuesta}
          />
        )}

        {currentView === 'solicitudes' && (
          <SolicitudesView 
            historial={historial}
            filtroInicial={filtroSolicitudesInicial}
            usuarios={usuarios}
            grupos={grupos}
            foliosNuevos={foliosNuevos}
            onCambiarEstatus={handleCambiarEstatusTablero}
            onRecargar={recargarTickets}
            onFiltroConsumido={() => setFiltroSolicitudesInicial(null)}
            tickets={tickets}
            categorias={categorias}
            activeColumns={columnas.visibles}
            columnLabels={NOMBRE_COLUMNA}
            user={user}
            estadisticasEncuestas={estadisticasEncuestas}
            onOpenCustomizer={() => setIsColumnCustomizerOpen(true)}
            onNuevaSolicitud={() => setCurrentView('nueva-solicitud')}
            onEditarTicket={abrirTicket}
            onAbrirChat={abrirChat}
            onIrAEncuestaSpecific={calificarTicket}
          />
        )}

        {currentView === 'nueva-solicitud' && (
          <NuevaSolicitudView 
            user={user}
            grupos={grupos}
            usuariosPorGrupo={usuariosPorGrupo}
            categorias={categorias}
            articulos={ayuda.articulos}
            onVotarArticulo={ayuda.votar}
            onResuelto={() => { avisar('¡Qué bueno! No hizo falta crear la solicitud.', 'exito'); setCurrentView('inicio'); }}
            onVolver={() => setCurrentView('solicitudes')} 
            onGuardar={handleAgregarTicket}
          />
        )}

        {currentView === 'live-chat' && (
          <LiveChatView 
            key={folioChatActivo}
            folio={folioChatActivo} 
            user={user} 
            ticket={tickets.find(t => String(t.folio) === String(folioChatActivo))}
            tickets={tickets}
            senalActualizacion={senalChat}
            onTomarTicket={handleTomarTicket}
            onFinalizarChat={() => setCurrentView('solicitudes')} 
            onAbrirTicket={abrirTicket}
            onNuevaSolicitud={() => setCurrentView('nueva-solicitud')}
            onCalificar={calificarTicket}
            onReabrir={pedirReabrir}
            estadisticasEncuestas={estadisticasEncuestas}
          />
        )}

        {currentView === 'admin-grupos' && (
          <AdminGruposView grupos={grupos} usuariosPorGrupo={usuariosPorGrupo} tickets={tickets} onAgregarGrupo={handleAgregarGrupo} onEliminarGrupo={handleEliminarGrupo} />
        )}

        {currentView === 'admin-asistente' && user?.role === 'support' && (
          <AdminAsistenteView />
        )}

        {currentView === 'admin-usuarios' && (
          <AdminUsuariosView grupos={grupos} campanas={campanas} usuarios={usuarios} setUsuarios={setUsuarios} user={user} />
        )}

        {currentView === 'admin-campanas' && (
          <AdminCampanasView campanas={campanas} tickets={tickets} />
        )}

        {currentView === 'admin-categorias' && (
          categoriaParaSubcategorias ? (
            <AdminSubcategoriasView 
              categoria={categoriaParaSubcategorias}
              categorias={categorias}
              setCategorias={handleSetCategorias}
              user={user}
              onBack={(catActualizada) => setCategoriaParaSubcategorias(catActualizada)}
            />
          ) : (
            <AdminCategoriasView 
              categorias={categorias}
              setCategorias={handleSetCategorias}
              user={user}
              onVerSubcategorias={(cat) => setCategoriaParaSubcategorias(cat)}
            />
          )
        )}

        {currentView === 'admin-reportes' && (
          <AdminReportesView 
            historial={historial}
            tickets={tickets} 
            campanas={campanas} 
            estadisticasEncuestas={estadisticasEncuestas}
            user={user}
            categorias={categorias}
            onIrACentinela={() => setCurrentView('centinela-detalles')}
          />
        )}

        {currentView === 'centinela-detalles' && (
          <CentinelaDetallesView tickets={tickets} onVolver={() => setCurrentView('admin-reportes')} onEditarTicket={abrirTicket} />
        )}

        {currentView === 'ayuda' && (
          <AyudaView user={user} ayuda={ayuda} articuloId={articuloActivo} onAbrir={setArticuloActivo} onNuevaSolicitud={() => setCurrentView('nueva-solicitud')} />
        )}
        </>
        )}
        </Suspense>
        </ZonaSegura>
        </div>
      </main>
      </div>

      <Buscador
        abierto={buscadorAbierto}
        onCerrar={() => setBuscadorAbierto(false)}
        user={user}
        tickets={tickets}
        articulos={ayuda.articulos}
        onIrAVista={(vista) => { setArticuloActivo(null); setCurrentView(vista); }}
        onAbrirTicket={abrirTicket}
        onAbrirArticulo={abrirAyuda}
      />
    </div>
  );
}

export default App;
