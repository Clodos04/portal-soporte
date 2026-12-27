import { esTicketCerrado, parsearFechaLocal } from './sla';
import { normalizarTexto } from './texto';
import { tipoEstatus } from './estatus';

// Seguimiento de una solicitud desde el lado de quien la reportó: en qué paso va y si todavía se puede reabrir.
export const DIAS_PARA_REABRIR = 7; // el servidor usa el mismo valor (DIAS_PARA_REABRIR)
const DIA_MS = 24 * 60 * 60 * 1000;

export const tieneTecnico = (ticket) => !['', 'SIN ASIGNAR', 'PENDIENTE', 'NINGUNO', '—'].includes(normalizarTexto(ticket?.tecnico));

/** true si quien reportó todavía puede reabrirla (los reportes de piezas dañadas se hacen nuevos). */
export const puedeReabrir = (ticket, ahora = new Date()) => {
  if (!ticket || !esTicketCerrado(ticket) || ticket.tipo_solicitud === 'CENTINELA') return false;
  const cierre = parsearFechaLocal(ticket.fecha_cierre || ticket.updated_at || ticket.created_at);
  return !!cierre && ahora - cierre < DIAS_PARA_REABRIR * DIA_MS;
};

/** Los pasos que ve quien reportó: Recibida, En atención y Resuelta. `hecho` dice hasta dónde va. */
export const pasosDeSolicitud = (ticket) => {
  const cerrado = esTicketCerrado(ticket);
  const atendida = tieneTecnico(ticket) || tipoEstatus(ticket?.estatus) === 'proceso';
  const pasos = [{ clave: 'recibida', titulo: 'Recibida', fecha: ticket?.created_at || ticket?.fecha || null, hecho: true }];
  // Una solicitud que se cerró sola (por ejemplo, porque el asistente la resolvió) nunca pasó por un técnico
  if (!cerrado || atendida) pasos.push({ clave: 'atencion', titulo: 'En atención', fecha: ticket?.fecha_asignacion || null, hecho: atendida });
  pasos.push({ clave: 'resuelta', titulo: 'Resuelta', fecha: cerrado ? (ticket?.fecha_cierre || ticket?.updated_at || null) : null, hecho: cerrado });
  return pasos;
};

/** Minutos desde que se creó hasta que un técnico la tomó. null si no hay dato. */
export const minutosPrimeraAtencion = (ticket) => {
  const creada = parsearFechaLocal(ticket?.created_at);
  const tomada = parsearFechaLocal(ticket?.fecha_asignacion);
  if (!creada || !tomada || tomada < creada) return null;
  return Math.round((tomada - creada) / 60000);
};

/** Promedio de primera atención de una lista de tickets: { minutos, tickets }. `minutos` es null sin datos. */
export const promedioPrimeraAtencion = (tickets) => {
  const valores = tickets.map(minutosPrimeraAtencion).filter(v => v !== null);
  return { minutos: valores.length ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length) : null, tickets: valores.length };
};
