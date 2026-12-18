import React, { useState, useEffect, useRef } from 'react';
import { Headset, Repeat2 } from 'lucide-react';
import RespuestasRapidas from '../components/RespuestasRapidas';
import AdjuntosTicket from '../components/AdjuntosTicket';
import { sinEmojis, nombrePresentable, nombreSiEstaEnMayusculas } from '../utils/texto';
import { reportesPreviosDelEquipo, esEquipoReincidente, DIAS_REINCIDENCIA } from '../utils/reincidencia';

// Funciones sin estado: fuera del componente no se recrean en cada render, así el efecto que sincroniza el chat
// no las necesita como dependencia (como dependencia, el efecto se repetiría en cada render).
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
  const audio = new Audio('/Sonidos/minecraft_exp.mp3');
  audio.play().catch(err => console.log("Audio bloqueado por el navegador:", err));

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification(`Nuevo mensaje de ${remitente}`, { body: sinEmojis(textoLimpio), icon: "/favicon.svg" });
  }
};

function LiveChatView({ folio, user, onFinalizarChat, onAbrirModalEdicion, ticket, onTomarTicket, senalActualizacion = 0, tickets = [] }) {
  const [mensajes, setMensajes] = useState([]);
  const [nuevoMensaje, setNuevoMensaje] = useState('');
  const [conectado, setConectado] = useState(false);
  const [nombreTecnico, setNombreTecnico] = useState('');
  const [enviandoOpcion, setEnviandoOpcion] = useState(false);
  
  const cantidadMensajesPrevios = useRef(0);
  const chatEndRef = useRef(null);

  useEffect(() => {
    if (!folio) return;

    const sincronizarChatYTicket = async () => {
      try {
        if (ticket && ticket.tecnico && ticket.tecnico !== 'Sin Asignar') {
          setConectado(true);
          setNombreTecnico(ticket.tecnico);
        }

        const response = await fetch(`/api/chat/${folio}`);
        const data = await response.json();
        
        if (Array.isArray(data)) {
          if (cantidadMensajesPrevios.current > 0 && data.length > cantidadMensajesPrevios.current) {
            const ultimoMensaje = data[data.length - 1];
            if (ultimoMensaje.remitente !== user?.name) {
              reproducirAlertaChat(ultimoMensaje.remitente, ultimoMensaje.texto);
            }
          }
          cantidadMensajesPrevios.current = data.length;
          setMensajes(data);
        }
      } catch (error) {
        console.error('Error al sincronizar sala de chat:', error);
      }
    };

    sincronizarChatYTicket();
    const respaldo = setInterval(sincronizarChatYTicket, 30000);
    return () => clearInterval(respaldo);
  }, [folio, user, ticket, senalActualizacion]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensajes.length]);

  const enviarTextoAlChat = async (textoAEnviar) => {
    if (!textoAEnviar || !textoAEnviar.trim() || enviandoOpcion) return;
    setEnviandoOpcion(true);

    const mensajeData = {
      folio: folio,
      remitente: user?.name || 'Usuario',
      texto: textoAEnviar.trim(),
      hora: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mensajeData)
      });

      if (response.ok) {
        setNuevoMensaje('');
        const res = await fetch(`/api/chat/${folio}`);
        const data = await res.json();
        if (Array.isArray(data)) {
          cantidadMensajesPrevios.current = data.length;
          setMensajes(data);
        }
      }
    } catch (error) {
      console.error('Error al enviar mensaje:', error);
    } finally {
      setEnviandoOpcion(false);
    }
  };

  const enviarMensaje = (e) => {
    e.preventDefault();
    enviarTextoAlChat(nuevoMensaje);
  };

  const esSoporte = user?.role === 'support';
  const previosEquipo = esSoporte && ticket ? reportesPreviosDelEquipo(ticket, tickets) : null;
  const sinAsignar = !ticket?.tecnico || ticket?.tecnico === 'Sin Asignar';

  // ==============================================================================
  // NUEVA LÓGICA DE OPCIONES: Solo desaparecen si el usuario interactúa
  // ==============================================================================
  const ultimoMensajeSistema = [...mensajes].reverse().find(m => m.remitente === 'Sistema');
  const opcionesExtraidas = ultimoMensajeSistema ? extraerTextoYOpciones(ultimoMensajeSistema.texto).opciones : [];

  let opcionesActivas = [];
  if (opcionesExtraidas.length > 0) {
    const indiceUltimoSistema = mensajes.lastIndexOf(ultimoMensajeSistema);
    const mensajesDespuesDelSistema = mensajes.slice(indiceUltimoSistema + 1);
    
    // Verificamos si el CLIENTE (o sea, el creador que no es de soporte) ya habló después del bot
    const elClienteYaContesto = mensajesDespuesDelSistema.some(m => m.remitente !== 'Sistema' && m.remitente !== nombreTecnico);
    
    if (!elClienteYaContesto) {
      opcionesActivas = opcionesExtraidas;
    }
  }

  return (
    <div className="animate-fade-in max-w-4xl mx-auto bg-slate-900 rounded-3xl shadow-2xl border border-slate-700 text-slate-200 overflow-hidden flex flex-col h-[78vh]">
      
      {/* Cabecera del Chat */}
      <div className="bg-slate-800 p-5 border-b border-slate-700 flex justify-between items-center shrink-0">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-indigo-300 font-bold">
              <Headset size={18} strokeWidth={1.75} />
            </div>
            <span className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-slate-900 ${conectado ? 'bg-emerald-500' : 'bg-amber-500'}`}></span>
          </div>
          <div>
            <h2 className="text-sm font-medium text-white">Sala de Atención en Vivo - Folio #{folio || 'S/N'}</h2>
            <p className="text-xs text-slate-400">
              {conectado ? `Conectado con Soporte Técnico (${nombrePresentable(nombreTecnico)})` : 'Diagnóstico interactivo en curso / En espera de técnico…'}
            </p>
          </div>
        </div>

        <div className="flex gap-2 items-center">
          {esSoporte && sinAsignar && ticket && (
            <button 
              type="button"
              onClick={() => onTomarTicket(ticket.folio)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg transition-colors cursor-pointer flex items-center gap-1.5"
            >
              Tomar ticket
            </button>
          )}

          {esSoporte && ticket && (
            <button 
              type="button"
              onClick={() => onAbrirModalEdicion(ticket)}
              className="px-4 py-2 bg-red-600/20 hover:bg-red-600 text-red-400 hover:text-white rounded-xl text-xs font-bold border border-red-500/30 transition-colors cursor-pointer"
            >
              Cerrar ticket
            </button>
          )}

          <button 
            type="button"
            onClick={onFinalizarChat}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
          >
            Finalizar y salir
          </button>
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

      {/* Cuerpo de Mensajes */}
      <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-950/60">
        {mensajes.map((m, idx) => {
          const esCliente = m.remitente === user?.name;
          const esSistema = m.remitente === 'Sistema';
          const { textoLimpio, imagen } = extraerTextoYOpciones(m.texto);

          return (
            <div key={idx} className={`flex flex-col ${esCliente ? 'items-end' : 'items-start'}`}>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-bold text-slate-400">
                  {esSistema ? 'Asistente TI (Sistema)' : nombreSiEstaEnMayusculas(m.remitente)}
                </span>
                <span className="text-[11px] text-slate-400">{m.hora}</span>
              </div>
              <div className={`p-4 rounded-2xl max-w-2xl text-sm shadow-md whitespace-pre-line leading-relaxed ${
                esCliente 
                  ? 'bg-indigo-600 text-white rounded-tr-none' 
                  : esSistema 
                    ? 'bg-slate-800/95 text-indigo-200 border border-indigo-500/40 rounded-tl-none' 
                    : 'bg-slate-800 text-slate-200 border border-slate-700 rounded-tl-none'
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
        <div ref={chatEndRef} />
      </div>

      {opcionesActivas.length > 0 && (
        <div className="p-4 bg-slate-900/95 border-t border-indigo-500/30 space-y-2 shrink-0 animate-fade-in">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-400">
              Selecciona una opción para continuar:
            </span>
            <button
              type="button"
              disabled={enviandoOpcion}
              onClick={() => enviarTextoAlChat('¡Ya quedó solucionado, muchas gracias!')}
              className="text-xs font-bold text-emerald-400 hover:text-emerald-300 underline cursor-pointer"
            >
              ¿Ya se solucionó el problema? Clic aquí
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2">
            {opcionesActivas.map((opcion, index) => (
              <button
                key={index}
                type="button"
                disabled={enviandoOpcion}
                onClick={() => enviarTextoAlChat(opcion)}
                className="w-full p-3 rounded-xl bg-slate-800 hover:bg-indigo-600/30 text-slate-200 hover:text-white border border-slate-700 hover:border-indigo-500 text-left text-xs font-semibold transition-colors flex items-center justify-between group cursor-pointer shadow-sm disabled:opacity-50"
              >
                <span>{sinEmojis(opcion)}</span>
                <span className="text-indigo-400 group-hover:translate-x-1 transition-transform font-bold ml-2 shrink-0">
                  Elegir ➔
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Barra de Escritura */}
      <form onSubmit={enviarMensaje} className="p-4 bg-slate-800 border-t border-slate-700 flex gap-3 shrink-0">
        {esSoporte && <RespuestasRapidas ticket={ticket} onElegir={(texto) => setNuevoMensaje(texto)} />}
        <input aria-label="Escribe un mensaje" 
          type="text"
          placeholder="O escribe algún comentario adicional aquí…"
          value={nuevoMensaje}
          onChange={(e) => setNuevoMensaje(e.target.value)}
          className="flex-1 px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm outline-none focus:border-indigo-500"
        />
        <button 
          type="submit"
          disabled={enviandoOpcion}
          className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs rounded-xl shadow-lg transition-colors cursor-pointer disabled:opacity-50"
        >
          Enviar ➔
        </button>
      </form>

    </div>
  );
}

export default LiveChatView;
