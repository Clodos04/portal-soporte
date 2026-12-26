import { parsearFechaLocal } from './sla';

// Cómo se MUESTRAN las fechas en el portal: «Hoy, 13:05», «Ayer», «18 dic», «18 dic 2025».
// Los datos se guardan como "YYYY-MM-DD HH:mm:ss" (hora de México) o, en el catálogo, como "DD/MM/YYYY".
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const leerFecha = (valor) => {
  const diaMesAnio = String(valor ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (diaMesAnio) return new Date(Number(diaMesAnio[3]), Number(diaMesAnio[2]) - 1, Number(diaMesAnio[1]));
  return parsearFechaLocal(valor);
};

const mismoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Fecha corta y fácil de leer. Con `hora` agrega la hora si el dato la trae. */
export const fechaLegible = (valor, { hora = false, ahora = new Date() } = {}) => {
  const fecha = leerFecha(valor);
  if (!fecha || isNaN(fecha.getTime())) return String(valor ?? '').trim();
  const ayer = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1);
  const dia = mismoDia(fecha, ahora) ? 'Hoy'
    : mismoDia(fecha, ayer) ? 'Ayer'
      : `${fecha.getDate()} ${MESES[fecha.getMonth()]}${fecha.getFullYear() === ahora.getFullYear() ? '' : ` ${fecha.getFullYear()}`}`;
  const traeHora = /\d{1,2}:\d{2}/.test(String(valor)) && !/^\d{1,2}\//.test(String(valor));
  return hora && traeHora ? `${dia}, ${String(fecha.getHours()).padStart(2, '0')}:${String(fecha.getMinutes()).padStart(2, '0')}` : dia;
};

/** Cuándo se creó un ticket. */
export const fechaDeTicket = (ticket, opciones) => fechaLegible(ticket?.created_at || ticket?.fecha, opciones);
