// Pruebas de las métricas de las gráficas (src/utils/metricas.js), equipos reincidentes (reincidencia.js),
// detección de cambios de SLA (claveSla.js) y datos de demostración (datosDemo.js).
// Las fechas se arman en hora local, igual que las interpreta parsearFechaLocal.
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularSLA, parsearFechaLocal } from '../src/utils/sla.js';
import { slaCambio } from '../src/utils/claveSla.js';
import { generarTicketsDemo } from '../src/utils/datosDemo.js';
import { importarDeSrc, fechaTexto } from './frontend-apoyo.mjs';

// metricas.js y reincidencia.js importan './sla' sin extensión (como permite Vite)
const {
  claveFecha, filtrarPorRango, ticketsPorDia, conteoPorEstatus, cumplimientoSlaSemanal,
  mapaDeCalorHoras, resolucionPromedio, compararConPeriodoAnterior, formatearMinutos,
  ticketsPorSemana, semanasDeHistorial, fechaExtrema,
  calendarioSemanas, horaPico, horasEntreFechas, resumenHorasPico, etiquetaSemana
} = await importarDeSrc('utils/metricas.js');
const { reportesPreviosDelEquipo, esEquipoReincidente, DIAS_REINCIDENCIA, MINIMO_ANTERIORES } = await importarDeSrc('utils/reincidencia.js');

const AHORA = new Date(2026, 11, 17, 12, 0, 0); // jueves 17/dic/2026 12:00 (hora local); su lunes es el 14
const DIA_MS = 24 * 60 * 60 * 1000;
/** Texto de fecha de hace `dias` días (contando desde AHORA) a la hora indicada. */
const enDia = (dias, hora = 10, minuto = 0) => fechaTexto(new Date(2026, 11, 17 - dias, hora, minuto, 0));

describe('métricas por fecha', () => {
  test('claveFecha: YYYY-MM-DD con ceros, en hora local', () => {
    assert.equal(claveFecha(new Date(2026, 0, 5)), '2026-01-05');
    assert.equal(claveFecha(new Date(2026, 11, 31, 23, 59, 59)), '2026-12-31');
  });

  test('filtrarPorRango: los últimos N días contando hoy; 0 = todos', () => {
    const tickets = [{ created_at: enDia(0) }, { created_at: enDia(6, 0, 0) }, { created_at: enDia(7, 23, 59) }, { created_at: '' }, { fecha: enDia(1) }];
    assert.deepEqual(filtrarPorRango(tickets, 7, AHORA), [tickets[0], tickets[1], tickets[4]]);
    assert.equal(filtrarPorRango(tickets, 0, AHORA), tickets);
  });

  test('ticketsPorDia: incluye los días sin movimiento y cuenta creados y cerrados por día', () => {
    const tickets = [
      { estatus: 'Abierto', created_at: enDia(0) },
      { estatus: 'Cerrado', created_at: enDia(2), fecha_cierre: enDia(0, 11) },
      { estatus: 'Cerrado', created_at: enDia(1, 23, 59), updated_at: enDia(0, 0, 0) }, // cruza la medianoche
      { estatus: 'Abierto', created_at: enDia(40) }
    ];
    const filas = ticketsPorDia(tickets, 7, AHORA);
    assert.deepEqual(filas.map((f) => f.fecha), ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']);
    assert.deepEqual(filas.map((f) => [f.creados, f.cerrados]), [[0, 0], [0, 0], [0, 0], [0, 0], [1, 0], [1, 0], [1, 2]]);
  });

  test('compararConPeriodoAnterior: cuenta el periodo previo del mismo tamaño y la variación', () => {
    const tickets = [{ created_at: enDia(0) }, { created_at: enDia(1) }, { created_at: enDia(3) }, { created_at: enDia(8) }];
    assert.deepEqual(compararConPeriodoAnterior(tickets, 3, AHORA), { actual: 2, anterior: 1, variacion: 100 });
    assert.deepEqual(compararConPeriodoAnterior([{ created_at: enDia(0) }], 3, AHORA), { actual: 1, anterior: 0, variacion: null });
    assert.deepEqual(compararConPeriodoAnterior([{ created_at: enDia(4) }, { created_at: enDia(5) }], 3, AHORA), { actual: 0, anterior: 2, variacion: -100 });
    assert.equal(compararConPeriodoAnterior(tickets, 0, AHORA), null);
  });

  test('mapaDeCalorHoras: lunes = fila 0, domingo = fila 6, y omite fechas sin hora real', () => {
    const { matriz, maximo } = mapaDeCalorHoras([
      { created_at: '2026-12-14 09:30:00' }, // lunes 9 h
      { created_at: '2026-12-14T09:45:00.000Z' }, // lunes 9 h (formato del servidor)
      { created_at: '2026-12-20 23:00:00' }, // domingo 23 h
      { fecha: '2026-12-15' } // sin hora: no cuenta
    ]);
    assert.equal(matriz.length, 7);
    assert.ok(matriz.every((fila) => fila.length === 24));
    assert.equal(matriz[0][9], 2);
    assert.equal(matriz[6][23], 1);
    assert.equal(maximo, 2);
    assert.equal(matriz.flat().reduce((a, b) => a + b, 0), 3);
  });
});

describe('métricas por estatus y SLA', () => {
  test('conteoPorEstatus: abierto, en proceso y cerrado; un estatus desconocido cuenta como abierto', () => {
    const r = conteoPorEstatus([{ estatus: 'Abierto' }, { estatus: 'Pendiente' }, { estatus: 'En Proceso' }, { estatus: 'Cerrado' }, {}]);
    assert.deepEqual(r, [
      { clave: 'abierto', nombre: 'Abierto', valor: 3 },
      { clave: 'proceso', nombre: 'En proceso', valor: 1 },
      { clave: 'cerrado', nombre: 'Cerrado', valor: 1 }
    ]);
  });

  test('cumplimientoSlaSemanal: semanas de lunes a domingo, % en SLA y null si no hubo cerrados', () => {
    const tickets = [
      { estatus: 'Cerrado', created_at: '2026-12-15 09:00:00', fecha_cierre: '2026-12-15 10:00:00' }, // semana 14/12, en SLA
      { estatus: 'Cerrado', created_at: '2026-12-14 09:00:00', fecha_cierre: '2026-12-16 10:00:00' }, // semana 14/12, 49 h: fuera
      { estatus: 'Cerrado', categoria: 'REDES', created_at: '2026-12-13 08:00:00', fecha_cierre: '2026-12-13 10:00:00' }, // domingo: semana 07/12, 2 h de 1: fuera
      { estatus: 'Abierto', created_at: '2026-12-15 09:00:00' }, // abierto: no cuenta
      { estatus: 'Cerrado', created_at: '2026-11-02 09:00:00', fecha_cierre: '2026-11-02 10:00:00' } // antes de las semanas pedidas
    ];
    assert.deepEqual(cumplimientoSlaSemanal(tickets, [{ nombre: 'REDES', sla: 1 }], 3, AHORA), [
      { semana: '30 nov–6 dic', cerrados: 0, enSla: 0, cumplimiento: null },
      { semana: '7–13 dic', cerrados: 1, enSla: 0, cumplimiento: 0 },
      { semana: '14–20 dic', cerrados: 2, enSla: 1, cumplimiento: 50 }
    ]);
  });

  test('resolucionPromedio: promedio por campo, «Sin asignar», orden de mayor a menor y límite', () => {
    const cerrado = (tecnico, minutos) => ({ estatus: 'Cerrado', tecnico, created_at: '2026-12-10 08:00:00', fecha_cierre: fechaTexto(new Date(2026, 11, 10, 8, minutos)) });
    const tickets = [
      cerrado('ANA', 10), cerrado('ANA', 30), cerrado('', 50), cerrado('LUIS', 5),
      { estatus: 'Abierto', tecnico: 'ANA', created_at: '2026-12-10 08:00:00' }, // abierto: no cuenta
      { estatus: 'Cerrado', tecnico: 'LUIS', created_at: '2026-12-10 09:00:00', fecha_cierre: '2026-12-10 08:00:00' } // cierre antes de crear: se ignora
    ];
    assert.deepEqual(resolucionPromedio(tickets, 'tecnico'), [
      { nombre: 'Sin asignar', minutos: 50, tickets: 1 },
      { nombre: 'ANA', minutos: 20, tickets: 2 },
      { nombre: 'LUIS', minutos: 5, tickets: 1 }
    ]);
    assert.deepEqual(resolucionPromedio(tickets, 'tecnico', 2).map((r) => r.nombre), ['Sin asignar', 'ANA']);
  });

  test('formatearMinutos: min, h y d', () => {
    const casos = [[0, '0 min'], [null, '0 min'], [undefined, '0 min'], [45, '45 min'], [60, '1 h 0 min'], [90, '1 h 30 min'], [1440, '1 d 0 h'], [1500, '1 d 1 h']];
    for (const [minutos, texto] of casos) assert.equal(formatearMinutos(minutos), texto, String(minutos));
  });
});

describe('equipos reincidentes', () => {
  test(`mismo equipo y misma falla en los últimos ${DIAS_REINCIDENCIA} días (sin importar mayúsculas ni espacios)`, (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: AHORA });
    const hace = (dias) => fechaTexto(new Date(AHORA.getTime() - dias * DIA_MS));
    const actual = { folio: 'F9', equipo: ' pc-01 ', subcategoria: 'Diadema', created_at: hace(0) };
    const tickets = [
      actual, // el propio ticket no cuenta
      { folio: 'F1', equipo: 'PC-01', subcategoria: 'DIADEMA', created_at: hace(2) },
      { folio: 'F2', equipo: 'pc-01', subcategoria: ' diadema ', created_at: hace(30) }, // justo 30 días: cuenta
      { folio: 'F3', equipo: 'PC-01', subcategoria: 'DIADEMA', created_at: hace(31) }, // fuera del rango
      { folio: 'F4', equipo: 'PC-02', subcategoria: 'DIADEMA', created_at: hace(1) }, // otro equipo
      { folio: 'F5', equipo: 'PC-01', subcategoria: 'MOUSE', created_at: hace(1) }, // otra falla
      { folio: 'F6', equipo: 'PC-01', subcategoria: 'DIADEMA' } // sin fecha
    ];
    const previos = reportesPreviosDelEquipo(actual, tickets);
    assert.deepEqual(previos.map((x) => x.folio), ['F1', 'F2']);
    assert.deepEqual(reportesPreviosDelEquipo(actual, tickets, 7).map((x) => x.folio), ['F1'], 'acepta otro número de días');
  });

  test(`es reincidente con ${MINIMO_ANTERIORES} reportes previos o más`, () => {
    assert.equal(MINIMO_ANTERIORES, 2);
    assert.equal(esEquipoReincidente([{}, {}]), true);
    assert.equal(esEquipoReincidente([{}, {}, {}]), true);
    assert.equal(esEquipoReincidente([{}]), false);
    assert.equal(esEquipoReincidente([]), false);
  });

  test('sin equipo, «Ninguno» o sin ticket no busca reincidencias', () => {
    const tickets = [{ folio: 'F1', equipo: 'NINGUNO', subcategoria: 'DIADEMA', created_at: fechaTexto(new Date()) }];
    for (const equipo of ['Ninguno', 'NINGUNO', '', '   ', undefined]) {
      assert.deepEqual(reportesPreviosDelEquipo({ folio: 'F9', equipo, subcategoria: 'DIADEMA' }, tickets), [], String(equipo));
    }
    assert.deepEqual(reportesPreviosDelEquipo(null, tickets), []);
    assert.deepEqual(reportesPreviosDelEquipo({ folio: 'F9', equipo: 'PC-01' }), [], 'sin lista de tickets');
  });
});

describe('slaCambio (pedir la clave de SLA al guardar el catálogo)', () => {
  const base = [{ id: 1, nombre: 'REDES', sla: 4, subcategorias: [{ id: 2, elementos: [{ id: 3, sla: 1 }, { id: 4 }] }] }];
  const copia = () => JSON.parse(JSON.stringify(base));

  test('sin cambios de SLA no pide clave (aunque cambien nombres u otros datos)', () => {
    assert.equal(slaCambio(base, copia()), false);
    const renombrada = copia();
    renombrada[0].nombre = 'REDES Y TELEFONÍA';
    renombrada[0].subcategorias[0].nombre = 'Otra';
    assert.equal(slaCambio(base, renombrada), false);
    assert.equal(slaCambio(base, [{ id: 1, sla: '4', subcategorias: [{ id: 2, elementos: [{ id: 3, sla: '1' }, { id: 4 }] }] }]), false, 'número y texto equivalen');
  });

  test('pide clave si cambia el SLA de una categoría o de un elemento', () => {
    const categoria = copia(); categoria[0].sla = 8;
    assert.equal(slaCambio(base, categoria), true);
    const elemento = copia(); elemento[0].subcategorias[0].elementos[0].sla = 2;
    assert.equal(slaCambio(base, elemento), true);
    const elementoSinSla = copia(); elementoSinSla[0].subcategorias[0].elementos[1].sla = 6;
    assert.equal(slaCambio(base, elementoSinSla), true, 'poner SLA a un elemento que no tenía');
  });

  test('pide clave si se agrega una categoría o un elemento con SLA', () => {
    assert.equal(slaCambio(base, [...copia(), { id: 9, sla: 24 }]), true, 'categoría nueva');
    const conElemento = copia(); conElemento[0].subcategorias[0].elementos.push({ id: 5, sla: 3 });
    assert.equal(slaCambio(base, conElemento), true, 'elemento nuevo');
  });

  test('tolera datos vacíos o incompletos sin lanzar', () => {
    assert.equal(slaCambio(null, undefined), false);
    assert.equal(slaCambio([], []), false);
    assert.equal(slaCambio([], [null, { id: 5, subcategorias: [null, 'x', { id: 1, elementos: [null, 'y'] }] }]), true);
    assert.equal(slaCambio([{ id: 1 }], [{ id: 1, sla: null }]), false, 'sin SLA = 24 h en ambos');
  });
});

describe('generarTicketsDemo (solo para ver las gráficas en desarrollo)', () => {
  test('siempre genera los mismos tickets y con fechas coherentes para las gráficas', () => {
    const tickets = generarTicketsDemo(140, AHORA);
    assert.deepEqual(generarTicketsDemo(140, AHORA), tickets, 'mismos datos en cada carga');
    assert.equal(tickets.length, 140);
    for (const t of tickets) {
      const creado = parsearFechaLocal(t.created_at);
      assert.ok(creado && creado <= AHORA, `${t.folio}: creado en el futuro (${t.created_at})`);
      assert.match(t.folio, /^\d{8}$/);
      assert.ok(['Abierto', 'En Proceso', 'Cerrado'].includes(t.estatus), t.estatus);
      if (t.estatus === 'Cerrado') {
        const cierre = parsearFechaLocal(t.updated_at);
        assert.ok(cierre >= creado && cierre <= AHORA, `${t.folio}: cierre incoherente (${t.created_at} → ${t.updated_at})`);
      }
      assert.notEqual(calcularSLA(t, [], AHORA).nivel, 'sin_fecha');
    }
  });
});

describe('métricas por semana', () => {
  const cerrado = (creado, cierre) => ({ estatus: 'Cerrado', created_at: creado, fecha_cierre: cierre });

  test('ticketsPorSemana: agrupa de lunes a domingo e incluye las semanas sin movimiento', () => {
    const filas = ticketsPorSemana([
      { estatus: 'Abierto', created_at: '2026-12-14 00:00:00' }, // lunes de esta semana
      cerrado('2026-12-13 23:59:00', '2026-12-14 08:00:00'),      // domingo anterior, cerrado esta semana
      cerrado('2026-10-01 10:00:00', '2026-10-01 11:00:00')       // fuera de las 4 semanas
    ], 4, AHORA);
    assert.deepEqual(filas, [
      { fecha: '2026-11-23', creados: 0, cerrados: 0 },
      { fecha: '2026-11-30', creados: 0, cerrados: 0 },
      { fecha: '2026-12-07', creados: 1, cerrados: 0 },
      { fecha: '2026-12-14', creados: 1, cerrados: 1 }
    ]);
  });

  test('etiquetaSemana: va de lunes a domingo y nombra los dos meses si cambia', () => {
    assert.equal(etiquetaSemana(new Date(2026, 10, 2)), '2–8 nov');
    assert.equal(etiquetaSemana(new Date(2026, 10, 30)), '30 nov–6 dic');
    assert.equal(etiquetaSemana(new Date(2026, 11, 28)), '28 dic–3 ene');
  });

  test('calendarioSemanas: ubica cada día y marca hoy y los que faltan', () => {
    const filas = calendarioSemanas([
      { created_at: '2026-12-17 08:00:00' }, { created_at: '2026-12-17 09:00:00' }, // jueves, hoy
      { created_at: '2026-12-13 23:59:00' },                                         // domingo anterior
      { created_at: '2026-12-06 23:59:00' }                                          // fuera de las 2 semanas
    ], AHORA, 2, AHORA);
    assert.deepEqual(filas.map(s => [s.clave, s.etiqueta, s.total]), [['2026-12-07', '7–13 dic', 1], ['2026-12-14', '14–20 dic', 2]]);
    assert.deepEqual(filas[0].dias[6], { clave: '2026-12-13', creados: 1, esHoy: false, futuro: false });
    assert.deepEqual(filas[1].dias[3], { clave: '2026-12-17', creados: 2, esHoy: true, futuro: false });
    assert.equal(filas[1].dias[4].futuro, true);
  });

  test('horaPico: una o dos horas; null sin tickets o si empatan más', () => {
    const fila = (valores) => Array.from({ length: 24 }, (_, h) => valores[h] || 0);
    assert.deepEqual(horaPico(fila({ 9: 1, 12: 3 })), { horas: [12], cantidad: 3 });
    assert.deepEqual(horaPico(fila({ 9: 2, 12: 2 })), { horas: [9, 12], cantidad: 2 });
    assert.equal(horaPico(fila({})), null);
    assert.equal(horaPico(fila({ 8: 1, 9: 1, 10: 1 })), null);
  });

  test('horasEntreFechas: incluye ambos extremos, un renglón por día y el día con más tickets', () => {
    const lista = [
      { created_at: '2026-12-19 23:59:00' }, { created_at: '2026-12-20 00:00:00' }, { created_at: '2026-12-22 09:10:00' },
      { created_at: '2026-12-22 09:50:00' }, { created_at: '2026-12-22 23:59:00' }, { created_at: '2026-12-23 00:00:00' }
    ];
    const r = horasEntreFechas(lista, '2026-12-20', '2026-12-22');
    assert.equal(r.total, 4);
    assert.deepEqual(r.dias.map(d => d.clave), ['2026-12-20', '2026-12-21', '2026-12-22']);
    assert.equal(r.dias[2].horas[9], 2);
    assert.equal(r.porHora[23], 1);
    assert.equal(r.maximo, 2);
    assert.deepEqual(r.diaPico, { clave: '2026-12-22', cantidad: 3 });
    assert.equal(horasEntreFechas(lista, '2026-12-19', '2026-12-20').diaPico, null);
    assert.equal(horasEntreFechas([], '2026-12-20', '2026-12-20').total, 0);
    assert.equal(horasEntreFechas(lista, '2026-12-01', '2026-12-14').dias.length, 14);
    assert.equal(horasEntreFechas(lista, '2026-12-01', '2026-12-15').dias, null);
  });

  test('resumenHorasPico: suma por hora y por día, y avisa si hay pocos datos', () => {
    const r = resumenHorasPico([{ created_at: '2026-12-14 12:10:00' }, { created_at: '2026-12-21 12:50:00' }, { created_at: '2026-12-20 06:00:00' }]);
    assert.equal(r.total, 3);
    assert.deepEqual(r.porDia, [2, 0, 0, 0, 0, 0, 1]);
    assert.deepEqual([r.porHora[12], r.porHora[6]], [2, 1]);
    assert.equal(r.pocosDatos, true);
    const muchos = Array.from({ length: 60 }, (_, i) => ({ created_at: `2026-${i % 2 ? '10' : '12'}-10 09:00:00` }));
    assert.equal(resumenHorasPico(muchos).pocosDatos, false);
    assert.equal(resumenHorasPico([]).total, 0);
  });

  test('semanasDeHistorial: cubre desde el primer ticket, entre 4 y 26 semanas', () => {
    assert.equal(semanasDeHistorial([], AHORA), 4);
    assert.equal(semanasDeHistorial([{ created_at: enDia(0) }], AHORA), 4);
    assert.equal(semanasDeHistorial([{ created_at: '2026-11-04 10:00:00' }], AHORA), 7);
    assert.equal(semanasDeHistorial([{ created_at: '2024-01-01 10:00:00' }], AHORA), 26);
    const primero = { estatus: 'Abierto', created_at: '2026-11-04 10:00:00' };
    assert.equal(ticketsPorSemana([primero], semanasDeHistorial([primero], AHORA), AHORA)[0].creados, 1);
  });

  test('fechaExtrema: el más reciente o el más antiguo; ignora tickets sin fecha', () => {
    const lista = [{ created_at: '2026-11-04 10:00:00' }, {}, { created_at: '2026-12-01 09:00:00' }];
    assert.equal(claveFecha(fechaExtrema(lista)), '2026-12-01');
    assert.equal(claveFecha(fechaExtrema(lista, true)), '2026-11-04');
    assert.equal(fechaExtrema([{}]), null);
  });
});
