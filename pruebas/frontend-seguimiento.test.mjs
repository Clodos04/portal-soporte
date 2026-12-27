// Pruebas de prioridad, avance de la solicitud, reapertura, primera atención, columnas y búsqueda en la ayuda.
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { PRIORIDADES, esPrioritaria, pesoPrioridad, prioridadDe, textoPrioridad } from '../src/utils/prioridad.js';
import { fechaTexto, haceMinutos, importarDeSrc } from './frontend-apoyo.mjs';

const { DIAS_PARA_REABRIR, minutosPrimeraAtencion, pasosDeSolicitud, promedioPrimeraAtencion, puedeReabrir } = await importarDeSrc('utils/seguimiento.js');
const { bloquesDeTexto, buscarArticulos, porCategoria, sugerirArticulos } = await importarDeSrc('utils/ayuda.js');

const ARTICULOS = createRequire(import.meta.url)('../servidor/articulosIniciales.cjs').map((a, i) => ({ id: i + 1, publicado: true, ...a }));
const AHORA = new Date(2026, 11, 26, 12, 0, 0);
const DIA = 24 * 60;

describe('prioridad', () => {
  test('se reconoce sin importar mayúsculas y las solicitudes viejas quedan sin prioridad', () => {
    assert.equal(textoPrioridad({ prioridad: 'urgente ' }), 'Urgente');
    assert.equal(textoPrioridad({}), '—');
    assert.equal(prioridadDe({ prioridad: 'OTRA' }), null);
    assert.equal(prioridadDe(null), null);
  });
  test('al ordenar, urgente va primero y sin dato cuenta como media', () => {
    const lista = [{ prioridad: 'BAJA' }, {}, { prioridad: 'URGENTE' }, { prioridad: 'ALTA' }];
    assert.deepEqual([...lista].sort((a, b) => pesoPrioridad(b) - pesoPrioridad(a)).map(textoPrioridad), ['Urgente', 'Alta', '—', 'Baja']);
    assert.deepEqual(PRIORIDADES.filter(p => esPrioritaria({ prioridad: p.clave })).map(p => p.clave), ['ALTA', 'URGENTE']);
  });
});

describe('avance de la solicitud', () => {
  const hechos = (t) => pasosDeSolicitud(t).map(p => `${p.clave}:${p.hecho ? 'sí' : 'no'}`).join(' ');
  test('sin técnico, con técnico y cerrada', () => {
    assert.equal(hechos({ estatus: 'Abierto', tecnico: 'Sin Asignar' }), 'recibida:sí atencion:no resuelta:no');
    assert.equal(hechos({ estatus: 'Abierto', tecnico: 'ANA' }), 'recibida:sí atencion:sí resuelta:no');
    assert.equal(hechos({ estatus: 'En Proceso', tecnico: 'Sin Asignar' }), 'recibida:sí atencion:sí resuelta:no');
    assert.equal(hechos({ estatus: 'Cerrado', tecnico: 'ANA' }), 'recibida:sí atencion:sí resuelta:sí');
  });
  test('la que se cerró sin técnico no dice que alguien la atendió', () => {
    assert.equal(hechos({ estatus: 'Cerrado', tecnico: 'Sin Asignar' }), 'recibida:sí resuelta:sí');
  });
});

describe('reabrir', () => {
  const cerrada = (minutos, extra) => ({ estatus: 'Cerrado', fecha_cierre: haceMinutos(AHORA, minutos), ...extra });
  test('solo cerradas, dentro del plazo y que no sean piezas dañadas', () => {
    assert.equal(puedeReabrir(cerrada(60), AHORA), true);
    assert.equal(puedeReabrir(cerrada(DIAS_PARA_REABRIR * DIA - 1), AHORA), true);
    assert.equal(puedeReabrir(cerrada(DIAS_PARA_REABRIR * DIA + 1), AHORA), false);
    assert.equal(puedeReabrir(cerrada(60, { estatus: 'Abierto' }), AHORA), false);
    assert.equal(puedeReabrir(cerrada(60, { tipo_solicitud: 'CENTINELA' }), AHORA), false);
    assert.equal(puedeReabrir(null, AHORA), false);
    assert.equal(puedeReabrir({ estatus: 'Cerrado' }, AHORA), false);
  });
});

describe('primera atención', () => {
  const ticket = (minutos) => ({ created_at: haceMinutos(AHORA, 100), fecha_asignacion: minutos === null ? null : haceMinutos(AHORA, 100 - minutos) });
  test('promedia solo las que tienen el dato', () => {
    assert.equal(minutosPrimeraAtencion(ticket(12)), 12);
    assert.equal(minutosPrimeraAtencion(ticket(null)), null);
    assert.equal(minutosPrimeraAtencion({ created_at: fechaTexto(AHORA), fecha_asignacion: haceMinutos(AHORA, 5) }), null);
    assert.deepEqual(promedioPrimeraAtencion([ticket(10), ticket(20), ticket(null)]), { minutos: 15, tickets: 2 });
    assert.deepEqual(promedioPrimeraAtencion([]), { minutos: null, tickets: 0 });
  });
});

describe('centro de ayuda', () => {
  test('el texto se parte en párrafos, pasos y listas', () => {
    assert.deepEqual(bloquesDeTexto('Hola\r\nmundo\n\n1. Uno\n2) Dos\n- a\n• b\n\nFin'), [
      { tipo: 'parrafo', texto: 'Hola\nmundo' }, { tipo: 'pasos', lista: ['Uno', 'Dos'] }, { tipo: 'puntos', lista: ['a', 'b'] }, { tipo: 'parrafo', texto: 'Fin' }
    ]);
    assert.deepEqual(bloquesDeTexto(null), []);
  });
  const primero = (q) => buscarArticulos(ARTICULOS, q)[0]?.titulo || '';
  test('se encuentra por síntoma, con o sin acentos', () => {
    assert.match(primero('no se escucha la diadema'), /diadema/i);
    assert.match(primero('TECLADO repite letras'), /teclado/i);
    assert.match(primero('mi computadora esta lentisima'), /lenta/i);
    assert.match(primero('contraseña'), /contraseña/i);
    assert.deepEqual(buscarArticulos(ARTICULOS, 'xyzzy qwerty'), []);
    assert.equal(buscarArticulos(ARTICULOS, '').length, ARTICULOS.length);
  });
  test('al crear una solicitud se sugiere lo que tiene que ver, y nada si no hay relación', () => {
    assert.match(sugerirArticulos(ARTICULOS, 'Touchpoint no carga')[0].titulo, /touchpoint/i);
    assert.match(sugerirArticulos(ARTICULOS, 'El mouse brinca mucho')[0].titulo, /mouse/i);
    assert.deepEqual(sugerirArticulos(ARTICULOS, 'Necesito una silla nueva por favor'), []);
    assert.deepEqual(sugerirArticulos(ARTICULOS, 'hola buenas tardes'), []);
    assert.ok(sugerirArticulos(ARTICULOS, 'diadema teclado mouse computadora touchpoint red').length <= 3);
    assert.ok(sugerirArticulos(ARTICULOS, 'cambiar contraseña').every(a => a.categoria !== 'Usar el portal'));
  });
  test('se agrupan por categoría', () => {
    const grupos = porCategoria(ARTICULOS);
    assert.equal(grupos.reduce((s, g) => s + g.lista.length, 0), ARTICULOS.length);
    assert.deepEqual(grupos.map(g => g.nombre), [...grupos.map(g => g.nombre)].sort((a, b) => a.localeCompare(b, 'es')));
  });
});
