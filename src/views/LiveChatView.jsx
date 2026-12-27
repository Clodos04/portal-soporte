import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Headset, Repeat2, SendHorizontal, ChevronRight, CheckCircle2, MessageSquare, Lock } from 'lucide-react';
import RespuestasRapidas from '../components/RespuestasRapidas';
import AdjuntosTicket from '../components/AdjuntosTicket';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { EstadoVacio, Esqueleto } from '../components/Estados';
import { useAvisos } from '../components/Avisos';
import { sinEmojis, nombrePresentable, nombreSiEstaEnMayusculas } from '../utils/texto';
import { esTicketCerrado } from '../utils/sla';
import { DIAS_PARA_REABRIR, puedeReabrir } from '../utils/seguimiento';
import { sonar } from '../utils/sonido';
import { reportesPreviosDelEquipo, esEquipoReincidente, DIAS_REINCIDENCIA } from '../utils/reincidencia';

const MENSAJE_SOLUCIONADO = '¡Ya quedó solucionado, muchas gracias!';

// Separa lo que se lee del mensaje de las marcas que manda el asistente: [[OPCIONES:a|b]] y [[IMAGEN:/api/…]]
const extraerTextoYOpciones = (textoCrudo = '') => {
  let texto = String(textoCrudo);
  // Imagen de apoyo del consejo (solo rutas del propio portal)
  let imagen = null;
  const coincideImagen = texto.match(/\[\[IMAGEN:(\/api\/asistente\/consejos\/\d+\/imagen)\]\]/);
  if (coincideImagen) {
    imagen = coincideImagen[1];
    texto = texto.replace(coincideImagen[0], '');
  }
  const regex = /\[\[OPCIONES:(.*?)\]\]/s;
  const match = texto.match(regex);
  if (!match) {
    return { textoLimpio: imagen ? texto.trim() : texto, opciones: [], imagen };
  }
  const textoLimpio = texto.replace(regex, '').trim();
  const opciones = match[1].split('|').map(op => op.trim()).filter(Boolean);
  return { textoLimpio, opciones, imagen };
};

const reproducirAlertaChat = (remitente, textoMensaje) => {
  const { textoLimpio } = extraerTextoYOpciones(textoMensaje);
  sonar();

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(`Nuevo mensaje de ${remitente}`, { body: sinEmojis(textoLimpio), icon: "/favicon.svg" });
  }
};

const mismaPersona = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function LiveChatView({
  folio, user, ticket, tickets = [], estadisticasEncuestas = [], senalActualizacion = 0,
  onFinalizarChat, onAbrirTicket, onTomarTicket, onNuevaSolicitud, onCalificar, onReabrir
}) {
  const { avisar } = useAvisos();
  const [mensajes, setMensajes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [nuevoMensaje, setNuevoMensaje] = useState('');
  const [enviando, setEnviando] = useState(false);

  const cuantosHabia = useRef(0);
  const listaRef = useRef(null);
  const yaSeMostro = useRef(false);
  const miNombre = user?.name;

  // Trae los mensajes y suena si llegó uno de otra persona. Devuelve true si se pudieron leer.
  const traerMensajes = useCallback(async ({ sonar = true } = {}) => {
    try {
      const res = await fetch(`/api/chat/${encodeURIComponent(folio)}`);
      const datos = await res.json();
      if (!res.ok || !Array.isArray(datos)) return false;
      if (sonar && cuantosHabia.current > 0 && datos.length > cuantosHabia.current) {
        const ultimo = datos[datos.length - 1];
        if (!mismaPersona(ultimo.remitente, miNombre)) reproducirAlertaChat(ultimo.remitente, ultimo.texto);
      }
      cuantosHabia.current = datos.length;
      setMensajes(datos);
      return true;
    } catch (error) {
      console.error('Error al leer el chat:', error);
      return false;
    }
  }, [folio, miNombre]);

  // Se actualiza al instante con cada aviso en vivo; cada 30 s se revisa por si se perdió alguno
  useEffect(() => {
    if (!folio) { setCargando(false); return; }
    traerMensajes().then(() => setCargando(false));
    const respaldo = setInterval(traerMensajes, 30000);
    return () => clearInterval(respaldo);
  }, [folio, senalActualizacion, traerMensajes]);

  // Baja al último mensaje dentro del cuadro del chat (sin mover la página). Si se está leyendo más arriba no se interrumpe,
  // salvo que el mensaje nuevo sea propio.
  useEffect(() => {
    const lista = listaRef.current;
    if (!lista || mensajes.length === 0) return;
    const primeraVez = !yaSeMostro.current;
    yaSeMostro.current = true;
    const faltaParaElFinal = lista.scrollHeight - lista.scrollTop - lista.clientHeight;
    const ultimoEsMio = mismaPersona(mensajes[mensajes.length - 1].remitente, miNombre);
    if (primeraVez || ultimoEsMio || faltaParaElFinal < lista.clientHeight) {
      lista.scrollTo({ top: lista.scrollHeight, behavior: primeraVez ? 'auto' : 'smooth' });
    }
  }, [mensajes, miNombre]);

  const enviarTexto = async (texto) => {
    const limpio = String(texto || '').trim();
    if (!limpio || enviando) return;
    setEnviando(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folio, remitente: miNombre || 'Usuario', texto: limpio })
      });
      if (!res.ok) {
        const datos = await res.json().catch(() => ({}));
        avisar(datos.error || 'No se pudo enviar el mensaje. Tu texto sigue en el cuadro.', 'error');
        return;
      }
      setNuevoMensaje(actual => (actual.trim() === limpio ? '' : actual));
      await traerMensajes({ sonar: false });
    } catch (error) {
      console.error('Error al enviar mensaje:', error);
      avisar('No se pudo enviar el mensaje. Revisa tu conexión; tu texto sigue en el cuadro.', 'error');
    } finally {
      setEnviando(false);
    }
  };

  const enviarFormulario = (e) => {
    e.preventDefault();
    enviarTexto(nuevoMensaje);
  };

  const esSoporte = user?.role === 'support';
  const tecnico = ticket?.tecnico && !mismaPersona(ticket.tecnico, 'Sin Asignar') ? ticket.tecnico : '';
  const cerrado = !!ticket && esTicketCerrado(ticket);
  const sePuedeReabrir = !!onReabrir && puedeReabrir(ticket);
  const esMiSolicitud = !esSoporte || mismaPersona(ticket?.creador, miNombre);
  const previosEquipo = esSoporte && ticket ? reportesPreviosDelEquipo(ticket, tickets) : null;
  const yaCalificado = estadisticasEncuestas.some(e => String(e.folio || '').trim() === String(folio || '').trim());

  // Las opciones del asistente se muestran a quien reportó hasta que contesta
  const indiceSistema = mensajes.findLastIndex(m => m.remitente === 'Sistema');
  const yaContesto = mensajes.slice(indiceSistema + 1).some(m => !mismaPersona(m.remitente, tecnico));
  const opciones = indiceSistema >= 0 && !yaContesto && !cerrado && esMiSolicitud
    ? extraerTextoYOpciones(mensajes[indiceSistema].texto).opciones : [];

  const situacion = cerrado ? (tecnico ? `Atendida por ${nombrePresentable(tecnico)}` : 'Solicitud cerrada')
    : tecnico ? `${esMiSolicitud ? 'Te atiende' : 'La atiende'} ${nombrePresentable(tecnico)}`
      : 'En espera de un técnico';
  const boton = 'px-3.5 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap';
  const botonSecundario = `${boton} bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700`;

  return (
    <div className="max-w-4xl mx-auto bg-slate-900 rounded-2xl shadow-xl border border-slate-700 text-slate-200 overflow-hidden flex flex-col h-[calc(100dvh-7rem)] min-h-[26rem]">
      <div className="bg-slate-800 px-4 sm:px-5 py-4 border-b border-slate-700 flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
            <Headset size={18} strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="text-base font-semibold text-white tracking-tight">Chat del folio #{folio || 'S/N'}</h1>
              {ticket && <EtiquetaEstatus estatus={ticket.estatus} />}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 truncate">
              {situacion}{ticket?.asunto ? ` · ${ticket.asunto}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          {esSoporte && ticket && !cerrado && !tecnico && (
            <button type="button" onClick={() => onTomarTicket(ticket.folio)} className={`${boton} bg-indigo-600 hover:bg-indigo-500 text-white`}>
              Tomar ticket
            </button>
          )}
          {esSoporte && ticket && (
            <button type="button" onClick={() => onAbrirTicket(ticket, { cerrar: !cerrado })} className={botonSecundario}>
              {cerrado ? 'Ver ticket' : 'Cerrar ticket'}
            </button>
          )}
          <button type="button" onClick={onFinalizarChat} className={botonSecundario}>Salir del chat</button>
        </div>
      </div>

      {esSoporte && previosEquipo && esEquipoReincidente(previosEquipo) && (
        <div className="flex items-start gap-3 px-5 py-3 bg-amber-500/10 border-b border-amber-500/30 text-sm text-amber-200" role="status">
          <Repeat2 size={17} strokeWidth={1.75} className="mt-0.5 shrink-0 text-amber-400" />
          <p>
            <strong className="text-amber-100">Equipo reincidente:</strong> {ticket.equipo} ya tiene {previosEquipo.length + 1} reportes de {ticket.subcategoria} en {DIAS_REINCIDENCIA} días
            (anteriores: {previosEquipo.slice(0, 5).map(t => `#${t.folio}`).join(', ')}). Valora reemplazar la pieza o revisar la posición en lugar de repetir la misma reparación.
          </p>
        </div>
      )}

      <AdjuntosTicket folio={folio} esAdmin={esSoporte} senal={senalActualizacion} />

      <div ref={listaRef} className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-950/60" role="log" aria-label="Mensajes">
        {cargando ? (
          <div className="space-y-4" role="status" aria-label="Cargando mensajes">
            <Esqueleto className="h-20 w-3/4" />
            <Esqueleto className="h-12 w-1/2 ml-auto" />
            <Esqueleto className="h-16 w-2/3" />
          </div>
        ) : mensajes.length === 0 ? (
          <EstadoVacio icono={MessageSquare} titulo="Aún no hay mensajes" descripcion="Lo que escribas aquí le llega al instante a la otra persona." />
        ) : mensajes.map((m, idx) => {
          const esMio = mismaPersona(m.remitente, miNombre);
          const esSistema = m.remitente === 'Sistema';
          const { textoLimpio, imagen } = extraerTextoYOpciones(m.texto);

          return (
            <div key={m.id ?? idx} className={`flex flex-col ${esMio ? 'items-end' : 'items-start'}`}>
              <div className="flex items-center gap-2 mb-1 text-xs text-slate-400">
                <span className="font-medium">{esSistema ? 'Asistente TI' : esMio ? 'Tú' : nombreSiEstaEnMayusculas(m.remitente)}</span>
                <span className="tabular-nums">{m.hora}</span>
              </div>
              <div className={`px-4 py-3 rounded-2xl max-w-[min(42rem,92%)] text-sm whitespace-pre-line break-words leading-relaxed ${
                esMio
                  ? 'bg-indigo-600 text-white rounded-tr-md'
                  : esSistema
                    ? 'bg-slate-800 text-slate-200 border border-indigo-500/30 rounded-tl-md'
                    : 'bg-slate-800 text-slate-200 border border-slate-700 rounded-tl-md'
              }`}>
                {sinEmojis(textoLimpio)}
                {imagen && (
                  <a href={imagen} target="_blank" rel="noopener noreferrer" className="block mt-3">
                    <img src={imagen} alt="Imagen de apoyo para este paso" loading="lazy" className="rounded-lg border border-slate-700 max-h-64 w-auto" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {opciones.length > 0 && (
        <div className="px-4 py-3 bg-slate-900 border-t border-slate-700 space-y-2.5 shrink-0 max-h-[45%] overflow-y-auto animate-fade-in">
          <p className="text-xs font-medium text-slate-300">Elige la opción que más se parezca a lo que pasa:</p>
          <div className="grid gap-2">
            {opciones.map(opcion => (
              <button
                key={opcion}
                type="button"
                disabled={enviando}
                onClick={() => enviarTexto(opcion)}
                className="group w-full px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-indigo-600/20 text-slate-200 border border-slate-700 hover:border-indigo-500/60 text-left text-sm transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-50"
              >
                <span>{sinEmojis(opcion)}</span>
                <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-indigo-300" aria-hidden="true" />
              </button>
            ))}
            <button
              type="button"
              disabled={enviando}
              onClick={() => enviarTexto(MENSAJE_SOLUCIONADO)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-left text-sm font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> Ya se solucionó
            </button>
          </div>
        </div>
      )}

      {cerrado && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-5 py-3 bg-slate-800 border-t border-slate-700 shrink-0" role="status">
          <Lock size={16} strokeWidth={1.75} className="shrink-0 text-slate-400" aria-hidden="true" />
          <p className="flex-1 min-w-[14rem] text-sm text-slate-300">
            {esSoporte ? 'Este ticket está cerrado: el asistente ya no contesta aquí.' : sePuedeReabrir ? `Esta solicitud está cerrada. Si la falla sigue, puedes reabrirla durante los ${DIAS_PARA_REABRIR} días siguientes.` : 'Esta solicitud está cerrada. Si el problema sigue, crea una nueva para que se atienda.'}
          </p>
          {!esSoporte && (
            <div className="flex flex-wrap gap-2">
              {!yaCalificado && onCalificar && (
                <button type="button" onClick={() => onCalificar(ticket)} className={botonSecundario}>Calificar atención</button>
              )}
              {sePuedeReabrir && (
                <button type="button" onClick={() => onReabrir(ticket)} className={`${boton} bg-indigo-600 hover:bg-indigo-500 text-white`}>Reabrir</button>
              )}
              {!sePuedeReabrir && onNuevaSolicitud && (
                <button type="button" onClick={onNuevaSolicitud} className={`${boton} bg-indigo-600 hover:bg-indigo-500 text-white`}>Nueva solicitud</button>
              )}
            </div>
          )}
        </div>
      )}

      <form onSubmit={enviarFormulario} className="p-3 sm:p-4 bg-slate-800 border-t border-slate-700 flex gap-2 sm:gap-3 shrink-0">
        {esSoporte && <RespuestasRapidas ticket={ticket} onElegir={(texto) => setNuevoMensaje(texto)} />}
        <input
          aria-label="Escribe un mensaje"
          type="text"
          maxLength={2000}
          autoComplete="off"
          placeholder={opciones.length > 0 ? 'O escribe con tus palabras…' : 'Escribe un mensaje…'}
          value={nuevoMensaje}
          onChange={(e) => setNuevoMensaje(e.target.value)}
          className="flex-1 min-w-0 px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 placeholder-slate-500 text-sm outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={enviando || !nuevoMensaje.trim()}
          aria-label="Enviar"
          className="px-4 sm:px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm rounded-xl transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2 shrink-0"
        >
          <SendHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden sm:inline">Enviar</span>
        </button>
      </form>
    </div>
  );
}

export default LiveChatView;
