import React from 'react';
import { CheckCircle2, ChevronRight, Lightbulb, MessageSquare, Plus, Star } from 'lucide-react';
import { EstadoVacio } from '../components/Estados';
import EtiquetaEstatus from '../components/EtiquetaEstatus';
import { nombrePresentable, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { fechaDeTicket, fechaLegible } from '../utils/fechas';
import { CATEGORIA_PORTAL } from '../utils/ayuda';
import { esTicketCerrado } from '../utils/sla';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from '../utils/estilos';

const asuntoDe = (t) => t.asunto || textoDeCatalogo(t.subcategoria) || 'Sin asunto';
const quienAtiende = (t) => (!t.tecnico || normalizarTexto(t.tecnico) === 'SIN ASIGNAR' ? 'En espera de un técnico' : `Te atiende ${nombrePresentable(t.tecnico)}`);
const porFecha = (campos) => (a, b) => {
  const valor = (t) => String(campos.map(c => t[c]).find(Boolean) || '');
  return valor(b).localeCompare(valor(a));
};

// Pantalla de inicio de quien reporta: crear una solicitud, seguir las abiertas y ver cómo se resolvieron las últimas.
export default function InicioCliente({ user, tickets, encuestas = [], onNuevaSolicitud, onAbrirTicket, onAbrirChat, onVerSolicitudes, onCalificar, onIrABuzon, articulos = [], onAbrirArticulo, onIrAAyuda }) {
  const mios = tickets.filter(t => t.creador && user?.name && normalizarTexto(t.creador) === normalizarTexto(user.name));
  const abiertas = mios.filter(t => !esTicketCerrado(t)).sort(porFecha(['created_at', 'fecha']));
  const cerradas = mios.filter(esTicketCerrado).sort(porFecha(['fecha_cierre', 'updated_at', 'created_at', 'fecha']));
  const calificada = (t) => encuestas.some(e =>
    (t.folio && e.folio && String(e.folio).trim() === String(t.folio).trim()) || (t.id && e.ticket_id && Number(e.ticket_id) === Number(t.id)));
  const ayudaRapida = articulos.filter(a => a.categoria !== CATEGORIA_PORTAL).slice(0, 4);
  const porCalificar = cerradas.find(t => !calificada(t)); // la que se cerró más recientemente

  return (
    <div className="animate-fade-in max-w-6xl mx-auto space-y-5">
      <section className="bg-slate-800 rounded-2xl border border-slate-700 px-6 py-7 sm:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Hola, {nombrePresentable(user?.name).split(' ')[0] || 'bienvenido'}</h1>
          <p className="text-slate-400 text-sm mt-1.5 max-w-xl">¿Algo no funciona? Repórtalo aquí y te atendemos por chat.</p>
        </div>
        <button type="button" onClick={onNuevaSolicitud} className={`${BOTON_PRIMARIO} !px-6 !py-3`}><Plus size={17} strokeWidth={2} aria-hidden="true" /> Nueva solicitud</button>
      </section>

      {porCalificar && (
        <section className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 px-5 py-4">
          <Star size={20} strokeWidth={1.75} className="text-indigo-300 shrink-0 hidden sm:block" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-slate-50">¿Cómo te atendieron?</h2>
            <p className="text-sm text-slate-300 mt-0.5 truncate">Se cerró tu solicitud #{porCalificar.folio}: {asuntoDe(porCalificar)}</p>
          </div>
          <button type="button" onClick={() => onCalificar(porCalificar)} className={BOTON_SECUNDARIO}>Calificar atención</button>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
        <section className="lg:col-span-3 bg-slate-800 rounded-2xl border border-slate-700">
          <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
            <h2 className="text-base font-semibold text-white tracking-tight">Solicitudes abiertas</h2>
            <button type="button" onClick={() => onVerSolicitudes('todos')} className="text-sm font-medium text-indigo-300 hover:text-white transition-colors cursor-pointer">Ver todas</button>
          </header>
          {abiertas.length === 0 ? (
            <EstadoVacio compacto icono={CheckCircle2} titulo="No tienes solicitudes abiertas" descripcion="Cuando reportes algo, aquí verás en qué va." />
          ) : (
            <ul className="divide-y divide-slate-700">
              {abiertas.slice(0, 6).map(t => (
                <li key={t.folio} className="flex items-center gap-2 pr-4 hover:bg-slate-700/30 transition-colors">
                  <button type="button" onClick={() => onAbrirTicket(t)} className="flex-1 min-w-0 text-left pl-5 pr-2 py-3.5 cursor-pointer">
                    <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="text-sm font-medium text-white truncate max-w-full">{asuntoDe(t)}</span>
                      <EtiquetaEstatus estatus={t.estatus} />
                    </span>
                    <span className="block text-xs text-slate-400 mt-1">#{t.folio} · {fechaDeTicket(t, { hora: true })} · {quienAtiende(t)}</span>
                  </button>
                  <button type="button" onClick={() => onAbrirChat(t.folio)} aria-label={`Abrir el chat del folio ${t.folio}`} className={`${BOTON_SECUNDARIO} !px-3 !py-2`}>
                    <MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" /> Chat
                  </button>
                </li>
              ))}
            </ul>
          )}
          {abiertas.length > 6 && (
            <button type="button" onClick={() => onVerSolicitudes('activos')} className="w-full px-5 py-3 border-t border-slate-700 text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer">
              Ver las {abiertas.length} abiertas
            </button>
          )}
        </section>

        <div className="lg:col-span-2 space-y-5">
          <section className="bg-slate-800 rounded-2xl border border-slate-700">
            <h2 className="text-base font-semibold text-white tracking-tight px-5 pt-5 pb-3">Últimas resueltas</h2>
            {cerradas.length === 0 ? (
              <p className="px-5 pb-6 text-sm text-slate-400">Aquí verás cómo se resolvió cada solicitud.</p>
            ) : (
              <ul className="divide-y divide-slate-700">
                {cerradas.slice(0, 3).map(t => (
                  <li key={t.folio}>
                    <button type="button" onClick={() => onAbrirTicket(t)} className="group w-full text-left px-5 py-3.5 flex items-center gap-3 hover:bg-slate-700/30 transition-colors cursor-pointer">
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-white truncate">{asuntoDe(t)}</span>
                        <span className="block text-sm text-slate-300 mt-0.5 line-clamp-2">{t.resolucion || 'El técnico no dejó un comentario.'}</span>
                        <span className="block text-xs text-slate-400 mt-1">#{t.folio} · {fechaLegible(t.fecha_cierre || t.updated_at || t.fecha)}</span>
                      </span>
                      <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-slate-200" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {ayudaRapida.length > 0 && (
            <section className="bg-slate-800 rounded-2xl border border-slate-700">
              <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-2">
                <h2 className="text-base font-semibold text-white tracking-tight">Resuélvelo ahora</h2>
                <button type="button" onClick={onIrAAyuda} className="text-sm font-medium text-indigo-300 hover:text-white transition-colors cursor-pointer">Ver toda la ayuda</button>
              </header>
              <ul className="pb-2">
                {ayudaRapida.map(a => (
                  <li key={a.id}>
                    <button type="button" onClick={() => onAbrirArticulo(a.id)} className="group w-full text-left px-5 py-2.5 flex items-center gap-3 text-sm text-slate-200 hover:bg-slate-700/30 transition-colors cursor-pointer">
                      <span className="flex-1 min-w-0">{a.titulo}</span>
                      <ChevronRight size={16} strokeWidth={2} className="shrink-0 text-slate-500 group-hover:text-slate-200" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-slate-700 px-5 py-4 flex items-center gap-4">
            <Lightbulb size={20} strokeWidth={1.75} className="text-slate-400 shrink-0" aria-hidden="true" />
            <p className="flex-1 text-sm text-slate-300">¿Una idea para el portal o algo que no te funcionó?</p>
            <button type="button" onClick={onIrABuzon} className={`${BOTON_SECUNDARIO} !px-3 !py-2`}>Escribir</button>
          </section>
        </div>
      </div>
    </div>
  );
}
