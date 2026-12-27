// Pruebas del cálculo de SLA (src/utils/sla.js) y de la clasificación de estatus (src/utils/estatus.js).
// Las fechas se arman en hora local, igual que las interpreta parsearFechaLocal, así que no dependen de la zona horaria.
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calcularSLA, formatearDuracion, parsearFechaLocal, obtenerLimiteSlaHoras, esTicketCerrado,
  semaforoCumplimiento, ESTILOS_SEMAFORO, UMBRAL_RIESGO, UMBRAL_CRITICO, META_SLA, UMBRAL_SLA_AMARILLO
} from '../src/utils/sla.js';
import { tipoEstatus } from '../src/utils/estatus.js';
import { fechaTexto, haceMinutos } from './frontend-apoyo.mjs';

const AHORA = new Date(2026, 11, 17, 12, 0, 0); // jueves 17/dic/2026 12:00 (hora local)
const abierto = (minutos, extra = {}) => ({ estatus: 'Abierto', created_at: haceMinutos(AHORA, minutos), ...extra });
const partes = (f) => [f.getFullYear(), f.getMonth() + 1, f.getDate(), f.getHours(), f.getMinutes(), f.getSeconds()];

describe('formatearDuracion', () => {
  test('minutos, horas con minutos y días con horas', () => {
    const casos = [
      [0, '0m'], [1, '1m'], [59, '59m'], [59.9, '59m'],
      [60, '1h 0m'], [61, '1h 1m'], [125, '2h 5m'], [1439, '23h 59m'],
      [1440, '1d 0h'], [1499, '1d 0h'], [1500, '1d 1h'], [3 * 1440 + 23 * 60 + 59, '3d 23h'], [30 * 1440, '30d 0h']
    ];
    for (const [minutos, texto] of casos) assert.equal(formatearDuracion(minutos), texto, String(minutos));
  });

  test('un valor negativo se muestra como 0m (nunca «-5m»)', () => {
    assert.equal(formatearDuracion(-1), '0m');
    assert.equal(formatearDuracion(-300), '0m');
  });
});

describe('parsearFechaLocal', () => {
  test('lee "YYYY-MM-DD HH:mm:ss" como hora local, sin desfase', () => {
    assert.deepEqual(partes(parsearFechaLocal('2026-03-05 14:07:09')), [2026, 3, 5, 14, 7, 9]);
    assert.deepEqual(partes(parsearFechaLocal('  2026-03-05 14:07:09  ')), [2026, 3, 5, 14, 7, 9]);
    assert.deepEqual(partes(parsearFechaLocal('2026-03-05 14:07')), [2026, 3, 5, 14, 7, 0]);
  });

  test('con "T", milisegundos y "Z" conserva la hora escrita (así llegan del servidor las columnas DATETIME)', () => {
    assert.deepEqual(partes(parsearFechaLocal('2026-11-09T09:12:20.000Z')), [2026, 11, 9, 9, 12, 20]);
    assert.deepEqual(partes(parsearFechaLocal('2026-11-09T23:59:59')), [2026, 11, 9, 23, 59, 59]);
  });

  test('una fecha sin hora queda a las 00:00 de ese día', () => {
    assert.deepEqual(partes(parsearFechaLocal('2026-03-05')), [2026, 3, 5, 0, 0, 0]);
  });

  test('vacío, nulo o texto que no es fecha devuelve null', () => {
    for (const valor of [null, undefined, '', '   ', 'basura', 'aa-bb-cc', 'sin fecha']) {
      assert.equal(parsearFechaLocal(valor), null, String(valor));
    }
  });
});

describe('obtenerLimiteSlaHoras', () => {
  const categorias = [{ nombre: ' Redes ', sla: 4 }, { nombre: 'TELMEX', sla: '2' }, { sla: 1 }];

  test('usa el SLA de la categoría sin importar mayúsculas ni espacios', () => {
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'REDES' }, categorias), 4);
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'redes ' }, categorias), 4);
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'Telmex' }, categorias), 2, 'el SLA puede venir como texto');
  });

  test('la categoría manda sobre el SLA guardado en el ticket', () => {
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'REDES', sla: 48 }, categorias), 4);
  });

  test('sin categoría (o sin SLA válido en ella) usa el del ticket y, si no hay, 24 h', () => {
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'OTRA', sla: 8 }, categorias), 8);
    assert.equal(obtenerLimiteSlaHoras({ categoria: '' }, categorias), 24);
    assert.equal(obtenerLimiteSlaHoras({ categoria: 'REDES' }, [{ nombre: 'REDES', sla: 'x' }]), 24);
    assert.equal(obtenerLimiteSlaHoras({}, undefined), 24);
    assert.equal(obtenerLimiteSlaHoras(null), 24);
  });
});

describe('calcularSLA', () => {
  test('ticket sin fecha: nivel «sin_fecha», sin alerta', () => {
    for (const ticket of [{ estatus: 'Abierto' }, { estatus: 'Abierto', created_at: 'basura' }, null, undefined]) {
      const r = calcularSLA(ticket, [], AHORA);
      assert.equal(r.nivel, 'sin_fecha', JSON.stringify(ticket));
      assert.equal(r.critico, false);
      assert.equal(r.transcurridoMin, 0);
    }
  });

  test('vigente: menos de la mitad del tiempo consumido', () => {
    const r = calcularSLA(abierto(60, { categoria: 'REDES' }), [{ nombre: 'REDES', sla: 4 }], AHORA);
    assert.deepEqual(r, { nivel: 'ok', critico: false, transcurridoMin: 60, limiteMin: 240, restanteMin: 180, porcentaje: 0.25 });
  });

  test('umbrales: «riesgo» desde 50 %, crítico (alerta) desde 80 %, «vencido» desde 100 %', () => {
    assert.equal(UMBRAL_RIESGO, 0.5);
    assert.equal(UMBRAL_CRITICO, 0.8);
    const cat = [{ nombre: 'REDES', sla: 10 }]; // 600 minutos
    const casos = [
      [299, 'ok', false], [300, 'riesgo', false], [479, 'riesgo', false],
      [480, 'riesgo', true], [599, 'riesgo', true], [600, 'vencido', true], [601, 'vencido', true]
    ];
    for (const [minutos, nivel, critico] of casos) {
      const r = calcularSLA(abierto(minutos, { categoria: 'REDES' }), cat, AHORA);
      assert.deepEqual([r.nivel, r.critico], [nivel, critico], `${minutos} min de 600`);
    }
  });

  test('vencido: el tiempo restante queda negativo y el texto «Vencido hace…» sale de él', () => {
    const justo = calcularSLA(abierto(24 * 60), [], AHORA);
    assert.deepEqual([justo.nivel, justo.restanteMin], ['vencido', 0]);
    const pasado = calcularSLA(abierto(26 * 60 + 30), [], AHORA);
    assert.equal(pasado.nivel, 'vencido');
    assert.equal(pasado.restanteMin, -150);
    assert.equal(formatearDuracion(-pasado.restanteMin), '2h 30m');
  });

  test('ticket sin categoría: usa 24 h', () => {
    const r = calcularSLA(abierto(13 * 60), [{ nombre: 'REDES', sla: 1 }], AHORA);
    assert.equal(r.limiteMin, 24 * 60);
    assert.equal(r.nivel, 'riesgo');
  });

  test('cuenta bien al cruzar la medianoche', () => {
    const pasadaMedianoche = new Date(2026, 11, 17, 0, 30, 0);
    const r = calcularSLA({ estatus: 'Abierto', created_at: '2026-12-16 23:30:00' }, [], pasadaMedianoche);
    assert.equal(r.transcurridoMin, 60);
    assert.equal(r.nivel, 'ok');
    const cerrado = { estatus: 'Cerrado', created_at: '2026-12-16 23:50:00', fecha_cierre: '2026-12-17 00:10:00' };
    assert.equal(calcularSLA(cerrado, [], AHORA).transcurridoMin, 20);
  });

  test('acepta las fechas del servidor con "T" y "Z" sin desfasar horas', () => {
    const r = calcularSLA({ estatus: 'Abierto', created_at: '2026-12-17T10:00:00.000Z' }, [], AHORA);
    assert.equal(r.transcurridoMin, 120);
  });

  test('sin created_at usa «fecha» (cuenta desde las 00:00 de ese día)', () => {
    assert.equal(calcularSLA({ estatus: 'Abierto', fecha: haceMinutos(AHORA, 30) }, [], AHORA).transcurridoMin, 30);
    assert.equal(calcularSLA({ estatus: 'Abierto', fecha: '2026-12-17' }, [], AHORA).transcurridoMin, 12 * 60);
  });

  test('una fecha de creación en el futuro (reloj desfasado) no da tiempo negativo', () => {
    const r = calcularSLA({ estatus: 'Abierto', created_at: haceMinutos(AHORA, -90) }, [], AHORA);
    assert.deepEqual([r.nivel, r.transcurridoMin, r.porcentaje], ['ok', 0, 0]);
  });

  test('sin «ahora» explícito usa la hora actual', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: AHORA });
    assert.equal(calcularSLA({ estatus: 'Abierto', created_at: fechaTexto(new Date(AHORA.getTime() - 5 * 60000)) }).transcurridoMin, 5);
  });

  test('ticket cerrado dentro del SLA: nivel «cerrado», cumplido y sin alerta', () => {
    const r = calcularSLA({ estatus: 'Cerrado', created_at: haceMinutos(AHORA, 600), fecha_cierre: haceMinutos(AHORA, 500) }, [], AHORA);
    assert.deepEqual([r.nivel, r.cumplido, r.critico, r.transcurridoMin], ['cerrado', true, false, 100]);
  });

  test('ticket cerrado fuera del SLA: no cumplido, aunque ya no avise', () => {
    const t = { estatus: 'CERRADO', categoria: 'REDES', created_at: haceMinutos(AHORA, 600), fecha_cierre: haceMinutos(AHORA, 300) };
    const r = calcularSLA(t, [{ nombre: 'REDES', sla: 2 }], AHORA);
    assert.deepEqual([r.nivel, r.cumplido, r.critico], ['cerrado', false, false]);
  });

  test('ticket cerrado justo al límite cuenta como cumplido', () => {
    const t = { estatus: 'Cerrado', created_at: '2026-12-16 08:00:00', fecha_cierre: '2026-12-17 08:00:00' };
    assert.equal(calcularSLA(t, [], AHORA).cumplido, true);
  });

  test('en un cerrado manda fecha_cierre (editarlo después no cambia su SLA); sin ella, updated_at', () => {
    const editado = { estatus: 'Cerrado', created_at: haceMinutos(AHORA, 600), fecha_cierre: haceMinutos(AHORA, 590), updated_at: haceMinutos(AHORA, 1) };
    assert.equal(calcularSLA(editado, [], AHORA).transcurridoMin, 10);
    const antiguo = { estatus: 'Cerrado', created_at: haceMinutos(AHORA, 600), updated_at: haceMinutos(AHORA, 580) };
    assert.equal(calcularSLA(antiguo, [], AHORA).transcurridoMin, 20);
  });

  test('en un ticket abierto se ignoran fecha_cierre y updated_at (cuenta hasta ahora)', () => {
    const reabierto = abierto(300, { fecha_cierre: haceMinutos(AHORA, 250), updated_at: haceMinutos(AHORA, 200) });
    assert.equal(calcularSLA(reabierto, [], AHORA).transcurridoMin, 300);
  });
});

describe('esTicketCerrado y tipoEstatus', () => {
  test('esTicketCerrado reconoce «cerrado» sin importar mayúsculas', () => {
    assert.equal(esTicketCerrado({ estatus: 'Cerrado' }), true);
    assert.equal(esTicketCerrado({ estatus: 'CERRADO POR USUARIO' }), true);
    for (const ticket of [{ estatus: 'Abierto' }, { estatus: 'En Proceso' }, {}, null, undefined]) {
      assert.equal(esTicketCerrado(ticket), false, JSON.stringify(ticket));
    }
  });

  test('tipoEstatus clasifica abierto, en proceso, cerrado y otros', () => {
    const casos = [
      ['Abierto', 'abierto'], ['Reabierto', 'abierto'], ['En Proceso', 'proceso'], ['EN PROCESO', 'proceso'],
      ['Cerrado', 'cerrado'], ['Resuelto', 'cerrado'], ['Pendiente', 'otro'], ['', 'otro'], [undefined, 'otro'], [null, 'otro']
    ];
    for (const [estatus, tipo] of casos) assert.equal(tipoEstatus(estatus), tipo, String(estatus));
  });
});

describe('semaforoCumplimiento', () => {
  test('verde desde la meta (95 %), amarillo de 90 a 94, rojo debajo de 90', () => {
    assert.equal(META_SLA, 95);
    assert.equal(UMBRAL_SLA_AMARILLO, 90);
    const casos = [[100, 'verde'], [95, 'verde'], [94.9, 'amarillo'], [90, 'amarillo'], [89.9, 'rojo'], [0, 'rojo'], [null, 'sin_datos'], [undefined, 'sin_datos']];
    for (const [porcentaje, color] of casos) assert.equal(semaforoCumplimiento(porcentaje), color, String(porcentaje));
  });

  test('cada color del semáforo tiene estilos y leyenda (si faltara uno, la pantalla fallaría al dibujarlo)', () => {
    for (const porcentaje of [100, 92, 10, null]) {
      const estilo = ESTILOS_SEMAFORO[semaforoCumplimiento(porcentaje)];
      assert.ok(estilo, String(porcentaje));
      for (const clave of ['texto', 'barra', 'color', 'leyenda']) assert.ok(estilo[clave], `${porcentaje}: falta ${clave}`);
    }
  });
});

describe('una solicitud reabierta', () => {
  test('el tiempo de SLA vuelve a contar desde que se reabrió', () => {
    const viejo = abierto(60 * 24 * 3);
    const cat = [{ nombre: 'RED', sla: 2 }];
    assert.equal(calcularSLA({ ...viejo, categoria: 'RED' }, cat, AHORA).nivel, 'vencido');
    const reabierta = calcularSLA({ ...viejo, categoria: 'RED', fecha_reapertura: haceMinutos(AHORA, 30) }, cat, AHORA);
    assert.equal(reabierta.nivel, 'ok');
    assert.equal(Math.round(reabierta.restanteMin), 90);
  });
});
