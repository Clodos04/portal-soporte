// Pruebas de cómo se muestran fechas, catálogo, SLA y encuestas (src/utils).
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { importarDeSrc } from './frontend-apoyo.mjs';

// Se cargan así porque importan './sla' sin extensión (como permite Vite)
const { fechaLegible, fechaDeTicket } = await importarDeSrc('utils/fechas.js');
const { textoDeCatalogo } = await importarDeSrc('utils/texto.js');
const { calcularSLA, describirSla } = await importarDeSrc('utils/sla.js');
const { calificacionDe, resumenEncuestas, respuestasDeEncuesta } = await importarDeSrc('utils/encuestas.js');
const { columnasDe, NOMBRE_COLUMNA } = await importarDeSrc('utils/columnas.js');
const { nuevoRegistro } = await importarDeSrc('utils/catalogo.js');

const ahora = new Date(2026, 11, 22, 13, 20);

describe('fechaLegible', () => {
  test('hoy, ayer, este año y otro año', () => {
    assert.equal(fechaLegible('2026-12-22 13:05:00', { ahora }), 'Hoy');
    assert.equal(fechaLegible('2026-12-22 13:05:00', { ahora, hora: true }), 'Hoy, 13:05');
    assert.equal(fechaLegible('2026-12-21 09:00:00', { ahora, hora: true }), 'Ayer, 09:00');
    assert.equal(fechaLegible('2026-12-08 09:00:00', { ahora }), '8 dic');
    assert.equal(fechaLegible('2025-12-18 09:00:00', { ahora }), '18 dic 2025');
  });
  test('ayer también funciona al cambiar de mes y de año', () => {
    assert.equal(fechaLegible('2026-12-31 23:59:00', { ahora: new Date(2027, 0, 1, 0, 5) }), 'Ayer');
  });
  test('lee las fechas del catálogo como día/mes/año y solo muestra la hora si el dato la trae', () => {
    assert.equal(fechaLegible('05/12/2026', { ahora }), '5 dic');
    assert.equal(fechaLegible('2026-12-05', { ahora, hora: true }), '5 dic');
  });
  test('un dato vacío o que no es fecha no rompe', () => {
    assert.equal(fechaLegible(null), '');
    assert.equal(fechaLegible(''), '');
    assert.equal(fechaLegible('sin fecha'), 'sin fecha');
    assert.equal(fechaDeTicket({ created_at: '2026-12-22 08:00:00' }, { ahora, hora: true }), 'Hoy, 08:00');
    assert.equal(fechaDeTicket(undefined), '');
  });
});

describe('textoDeCatalogo', () => {
  test('mayúsculas del catálogo a texto normal, con acentos, siglas y nombres propios', () => {
    assert.equal(textoDeCatalogo('SOPORTE TECNICO'), 'Soporte técnico');
    assert.equal(textoDeCatalogo('DISPOSITIVOS'), 'Dispositivos');
    assert.equal(textoDeCatalogo('CABLE USB'), 'Cable USB');
    assert.equal(textoDeCatalogo('FALLA EN TOUCHPOINT'), 'Falla en Touchpoint');
  });
  test('lo que ya está bien escrito y lo vacío se dejan igual', () => {
    assert.equal(textoDeCatalogo('Soporte Técnico'), 'Soporte Técnico');
    assert.equal(textoDeCatalogo(null), '');
  });
});

describe('describirSla', () => {
  const categorias = [{ nombre: 'DISPOSITIVOS', sla: 1 }];
  const describir = (t) => describirSla(calcularSLA({ categoria: 'DISPOSITIVOS', ...t }, categorias, ahora));
  test('siempre trae mensaje y clases, y cambia el tono al vencer', () => {
    const aTiempo = describir({ estatus: 'Abierto', created_at: '2026-12-22 13:15:00' });
    const vencido = describir({ estatus: 'Abierto', created_at: '2026-12-22 09:00:00' });
    const cerrado = describir({ estatus: 'Cerrado', created_at: '2026-12-22 09:00:00', fecha_cierre: '2026-12-22 09:30:00' });
    for (const d of [aTiempo, vencido, cerrado]) for (const campo of ['mensaje', 'texto', 'punto', 'caja']) assert.ok(d[campo], campo);
    assert.notEqual(aTiempo.texto, vencido.texto);
    assert.match(vencido.texto, /red/);
  });
});

describe('encuestas', () => {
  test('la calificación es la de la primera pregunta; el promedio solo cuenta las que tienen calificación', () => {
    assert.equal(calificacionDe({ calificacion: 5, promedio: 3.5 }), 5);
    assert.equal(calificacionDe({ promedio: '4.5' }), 4.5);
    const { promedio, porEstrella } = resumenEncuestas([{ calificacion: 5 }, { calificacion: 4 }, { calificacion: 0 }]);
    assert.equal(promedio, 4.5);
    assert.deepEqual(porEstrella.map(e => e.cuantas), [1, 1, 0, 0, 0]);
  });
  test('sin encuestas no se inventa un promedio', () => assert.equal(resumenEncuestas([]).promedio, null));
  test('la facilidad de las encuestas anteriores (1 = muy fácil) se lee al derecho', () => {
    const facilidad = (respuestas) => respuestasDeEncuesta({ respuestas }).find(r => /Facilidad/.test(r.pregunta)).respuesta;
    assert.equal(facilidad({ p1: 5, p4: '1' }), '5 de 5');
    assert.equal(facilidad({ p1: 5, p4: 5, escala: 2 }), '5 de 5');
    assert.deepEqual(respuestasDeEncuesta({ respuestas: [] }), []);
    assert.deepEqual(respuestasDeEncuesta({}), []);
  });
});

test('nuevoRegistro: id siguiente al mayor, aunque haya huecos o la lista esté vacía', () => {
  assert.equal(nuevoRegistro([{ id: 2 }, { id: '9' }], { name: 'ANA' }).id, 10);
  assert.equal(nuevoRegistro([{ id: 2 }], { name: 'ANA' }).usuario, 'ANA');
  assert.equal(nuevoRegistro([], null).id, 1);
});

describe('columnas de la tabla', () => {
  test('sin nada guardado usa las de siempre; un cliente no ve «Creado por»', () => {
    assert.ok(columnasDe(null, false).visibles.includes('creador'));
    const cliente = columnasDe(null, true);
    assert.ok(![...cliente.visibles, ...cliente.ocultas].includes('creador'));
  });
  test('respeta lo guardado y su orden, e ignora columnas repetidas o que ya no existen', () => {
    const { visibles, ocultas } = columnasDe(['fecha', 'asunto', 'fecha', 'inventada'], false);
    assert.deepEqual(visibles, ['fecha', 'asunto']);
    assert.equal(visibles.length + ocultas.length, Object.keys(NOMBRE_COLUMNA).length);
    assert.deepEqual(columnasDe('dato dañado', false).visibles, columnasDe(null, false).visibles);
  });
});
