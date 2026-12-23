// Métricas para las gráficas. Son funciones puras: reciben los tickets (y las categorías) y devuelven
// los datos listos para graficar. No tocan el servidor.
import { calcularSLA, parsearFechaLocal, esTicketCerrado } from './sla';
import { tipoEstatus } from './estatus';

const DIA_MS = 24 * 60 * 60 * 1000;

const inicioDelDia = (fecha) => new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());

export const claveFecha = (fecha) => {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const fechaCreacion = (t) => parsearFechaLocal(t.created_at || t.fecha);
const fechaCierre = (t) => parsearFechaLocal(t.fecha_cierre || t.updated_at) || fechaCreacion(t);

/** Devuelve los tickets creados dentro de los últimos `dias` días (0 = todos). */
export function filtrarPorRango(tickets, dias, ahora = new Date()) {
  if (!dias) return tickets;
  const desde = inicioDelDia(new Date(ahora.getTime() - (dias - 1) * DIA_MS));
  return tickets.filter(t => {
    const f = fechaCreacion(t);
    return f && f >= desde;
  });
}

/** Texto de una semana a partir de su lunes: «2–8 nov» o «30 nov–6 dic». */
export function etiquetaSemana(lunes) {
  const domingo = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + 6);
  const mes = (f) => ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'][f.getMonth()];
  return lunes.getMonth() === domingo.getMonth()
    ? `${lunes.getDate()}–${domingo.getDate()} ${mes(domingo)}`
    : `${lunes.getDate()} ${mes(lunes)}–${domingo.getDate()} ${mes(domingo)}`;
}

/** Tickets creados y cerrados por día en los últimos `dias` días (incluye los días sin movimiento). */
export function ticketsPorDia(tickets, dias = 30, ahora = new Date()) {
  const inicio = inicioDelDia(new Date(ahora.getTime() - (dias - 1) * DIA_MS));
  const mapa = new Map();
  for (let i = 0; i < dias; i++) {
    const f = new Date(inicio.getTime() + i * DIA_MS);
    mapa.set(claveFecha(f), { fecha: claveFecha(f), creados: 0, cerrados: 0 });
  }
  tickets.forEach(t => {
    const c = fechaCreacion(t);
    if (c) { const fila = mapa.get(claveFecha(c)); if (fila) fila.creados += 1; }
    if (esTicketCerrado(t)) {
      const x = fechaCierre(t);
      if (x) { const fila = mapa.get(claveFecha(x)); if (fila) fila.cerrados += 1; }
    }
  });
  return [...mapa.values()];
}

/** Tickets creados y cerrados por semana (lunes a domingo). `fecha` es el lunes de cada semana. */
export function ticketsPorSemana(tickets, semanas = 13, ahora = new Date()) {
  const lunesActual = numeroDeSemana(ahora);
  const mapa = new Map();
  for (let i = semanas - 1; i >= 0; i--) {
    // Por calendario y no por milisegundos: un cambio de horario no recorre el lunes
    const clave = claveFecha(new Date(lunesActual.getFullYear(), lunesActual.getMonth(), lunesActual.getDate() - i * 7));
    mapa.set(clave, { fecha: clave, creados: 0, cerrados: 0 });
  }
  const sumar = (fecha, campo) => {
    const fila = fecha && mapa.get(claveFecha(numeroDeSemana(fecha)));
    if (fila) fila[campo] += 1;
  };
  tickets.forEach(t => {
    sumar(fechaCreacion(t), 'creados');
    if (esTicketCerrado(t)) sumar(fechaCierre(t), 'cerrados');
  });
  return [...mapa.values()];
}

/** Tickets creados por día, en semanas de lunes a domingo; la última es la de `fin`. `ahora` marca hoy y lo que falta. */
export function calendarioSemanas(tickets, fin, semanas = 8, ahora = new Date()) {
  const porDia = new Map();
  tickets.forEach(t => {
    const f = fechaCreacion(t);
    if (f) porDia.set(claveFecha(f), (porDia.get(claveFecha(f)) || 0) + 1);
  });
  const ultimo = numeroDeSemana(fin);
  const hoy = claveFecha(ahora);
  return Array.from({ length: semanas }, (_, i) => {
    const dia = (d) => new Date(ultimo.getFullYear(), ultimo.getMonth(), ultimo.getDate() - (semanas - 1 - i) * 7 + d);
    const dias = Array.from({ length: 7 }, (_, d) => {
      const clave = claveFecha(dia(d));
      return { clave, creados: porDia.get(clave) || 0, esHoy: clave === hoy, futuro: clave > hoy };
    });
    return { clave: dias[0].clave, etiqueta: etiquetaSemana(dia(0)), dias, total: dias.reduce((s, d) => s + d.creados, 0) };
  });
}

/** Hora u horas con más tickets de una fila de 24. null si no hay tickets o si empatan más de dos (ninguna destaca). */
export function horaPico(fila) {
  const cantidad = Math.max(...fila);
  if (!cantidad) return null;
  const horas = fila.flatMap((v, h) => (v === cantidad ? [h] : []));
  return horas.length <= 2 ? { horas, cantidad } : null;
}

/**
 * Tickets por hora entre dos fechas 'AAAA-MM-DD' (incluidas). `dias` trae un renglón por fecha, o null si son más de
 * `maxDias`. `diaPico` es null si no hay tickets o si empatan varios días.
 */
export function horasEntreFechas(tickets, desde, hasta, maxDias = 14) {
  const porHora = Array(24).fill(0);
  const porFecha = new Map();
  const incluidos = tickets.filter(t => {
    const f = fechaCreacion(t);
    if (!f || !t.created_at) return false;
    const clave = claveFecha(f);
    if (clave < desde || clave > hasta) return false;
    if (!porFecha.has(clave)) porFecha.set(clave, Array(24).fill(0));
    porFecha.get(clave)[f.getHours()] += 1;
    porHora[f.getHours()] += 1;
    return true;
  });
  const dias = [];
  const [anio, mes, dia] = desde.split('-').map(Number);
  for (let i = 0; i <= maxDias; i++) {
    const clave = claveFecha(new Date(anio, mes - 1, dia + i));
    if (clave > hasta) break;
    dias.push({ clave, horas: porFecha.get(clave) || Array(24).fill(0) });
  }
  const totales = [...porFecha].map(([clave, horas]) => ({ clave, cantidad: horas.reduce((a, b) => a + b, 0) })).sort((a, b) => b.cantidad - a.cantidad);
  return {
    tickets: incluidos, total: incluidos.length, porHora,
    dias: dias.length <= maxDias ? dias : null,
    maximo: Math.max(0, ...[...porFecha.values()].flat()),
    diaPico: totales.length && totales[0].cantidad !== totales[1]?.cantidad ? totales[0] : null
  };
}

/** Tickets por hora y por día de la semana (lunes = 0). `pocosDatos`: menos de 50 tickets o de 4 semanas. */
export function resumenHorasPico(tickets) {
  const { matriz } = mapaDeCalorHoras(tickets);
  const porDia = matriz.map(fila => fila.reduce((a, b) => a + b, 0));
  const total = porDia.reduce((a, b) => a + b, 0);
  const primero = fechaExtrema(tickets, true);
  const dias = primero ? (fechaExtrema(tickets) - primero) / DIA_MS : 0;
  return { total, porDia, porHora: matriz[0].map((_, h) => matriz.reduce((a, fila) => a + fila[h], 0)), pocosDatos: total < 50 || dias < 28 };
}

/** Fecha del ticket más reciente (o del más antiguo con `antiguo`), o null si ninguno tiene fecha. */
export function fechaExtrema(tickets, antiguo = false) {
  return tickets.reduce((mejor, t) => {
    const f = fechaCreacion(t);
    if (!f) return mejor;
    return !mejor || (antiguo ? f < mejor : f > mejor) ? f : mejor;
  }, null);
}

/** Cuántas semanas abarca el historial cargado, entre 4 y 26 (medio año cabe sin amontonar las barras). */
export function semanasDeHistorial(tickets, ahora = new Date()) {
  const primera = fechaExtrema(tickets, true);
  if (!primera) return 4;
  const semanas = Math.round((numeroDeSemana(ahora) - numeroDeSemana(primera)) / (7 * DIA_MS)) + 1;
  return Math.min(26, Math.max(4, semanas));
}

/** Conteo por estatus: Abierto / En proceso / Cerrado. */
export function conteoPorEstatus(tickets) {
  const base = { abierto: 0, proceso: 0, cerrado: 0 };
  tickets.forEach(t => {
    const tipo = tipoEstatus(t.estatus);
    base[tipo === 'otro' ? 'abierto' : tipo] += 1;
  });
  return [
    { clave: 'abierto', nombre: 'Abierto', valor: base.abierto },
    { clave: 'proceso', nombre: 'En proceso', valor: base.proceso },
    { clave: 'cerrado', nombre: 'Cerrado', valor: base.cerrado }
  ];
}

const numeroDeSemana = (fecha) => {
  // Lunes de esa semana como etiqueta estable
  const d = inicioDelDia(fecha);
  const dia = (d.getDay() + 6) % 7; // lunes = 0
  return new Date(d.getTime() - dia * DIA_MS);
};

/** Cumplimiento de SLA por semana (solo tickets cerrados): % resuelto dentro de su tiempo. */
export function cumplimientoSlaSemanal(tickets, categorias, semanas = 8, ahora = new Date()) {
  const lunesActual = numeroDeSemana(ahora);
  const filas = [];
  for (let i = semanas - 1; i >= 0; i--) {
    const lunes = new Date(lunesActual.getTime() - i * 7 * DIA_MS);
    filas.push({ lunes, clave: claveFecha(lunes), cerrados: 0, enSla: 0 });
  }
  const porClave = new Map(filas.map(f => [f.clave, f]));
  tickets.forEach(t => {
    if (!esTicketCerrado(t)) return;
    const cierre = fechaCierre(t);
    if (!cierre) return;
    const fila = porClave.get(claveFecha(numeroDeSemana(cierre)));
    if (!fila) return;
    const sla = calcularSLA(t, categorias, ahora);
    fila.cerrados += 1;
    if (sla.cumplido) fila.enSla += 1;
  });
  return filas.map(f => ({
    semana: etiquetaSemana(f.lunes),
    cerrados: f.cerrados,
    enSla: f.enSla,
    cumplimiento: f.cerrados > 0 ? Math.round((f.enSla / f.cerrados) * 100) : null
  }));
}

/** Matriz 7 (lunes..domingo) x 24 (horas) con la cantidad de tickets creados en cada celda. */
export function mapaDeCalorHoras(tickets) {
  const matriz = Array.from({ length: 7 }, () => Array(24).fill(0));
  let maximo = 0;
  tickets.forEach(t => {
    const f = fechaCreacion(t);
    // Solo se usan tickets con hora real (created_at); las fechas sin hora caerían todas a las 00:00
    if (!f || !t.created_at) return;
    const dia = (f.getDay() + 6) % 7;
    matriz[dia][f.getHours()] += 1;
    maximo = Math.max(maximo, matriz[dia][f.getHours()]);
  });
  return { matriz, maximo };
}

const promedio = (valores) => (valores.length ? Math.round(valores.reduce((a, b) => a + b, 0) / valores.length) : 0);

/** Minutos promedio de resolución de los tickets cerrados, agrupados por la clave que indiques. */
export function resolucionPromedio(tickets, campo, limite = 8) {
  const grupos = new Map();
  tickets.forEach(t => {
    if (!esTicketCerrado(t)) return;
    const c = fechaCreacion(t);
    const x = fechaCierre(t);
    if (!c || !x || x < c) return;
    const nombre = String(t[campo] || '').trim() || 'Sin asignar';
    if (!grupos.has(nombre)) grupos.set(nombre, []);
    grupos.get(nombre).push(Math.round((x - c) / 60000));
  });
  return [...grupos.entries()]
    .map(([nombre, minutos]) => ({ nombre, minutos: promedio(minutos), tickets: minutos.length }))
    .sort((a, b) => b.minutos - a.minutos)
    .slice(0, limite);
}

/** Comparación con el periodo anterior (mismo número de días inmediatamente antes). */
export function compararConPeriodoAnterior(tickets, dias, ahora = new Date()) {
  if (!dias) return null;
  const actual = filtrarPorRango(tickets, dias, ahora).length;
  const limite = inicioDelDia(new Date(ahora.getTime() - (dias - 1) * DIA_MS));
  const desdeAnterior = new Date(limite.getTime() - dias * DIA_MS);
  const anterior = tickets.filter(t => {
    const f = fechaCreacion(t);
    return f && f >= desdeAnterior && f < limite;
  }).length;
  const variacion = anterior > 0 ? Math.round(((actual - anterior) / anterior) * 100) : null;
  return { actual, anterior, variacion };
}

export const textoTickets = (n) => (n === 1 ? '1 ticket creado' : `${n} tickets creados`);

export const formatearMinutos = (min) => {
  if (!min) return '0 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${min % 60} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
};
