// Pruebas de normalización y presentación de textos (src/utils/texto.js).
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarTexto, perteneceAGrupo, listaDeGrupos, nombrePresentable, nombreSiEstaEnMayusculas, sinEmojis
} from '../src/utils/texto.js';

describe('normalizarTexto', () => {
  test('ignora acentos, diéresis, ñ, mayúsculas y espacios de los extremos', () => {
    assert.equal(normalizarTexto('  Soporte Técnico '), 'SOPORTE TECNICO');
    assert.equal(normalizarTexto('ÁÉÍÓÚÜ áéíóúü'), 'AEIOUU AEIOUU');
    assert.equal(normalizarTexto('Campaña'), 'CAMPANA');
    assert.equal(normalizarTexto('Soporte Técnico'), normalizarTexto('SOPORTE TECNICO'));
  });

  test('también con acentos escritos como letra + acento suelto (NFD)', () => {
    assert.equal(normalizarTexto('Te\u0301cnico'), 'TECNICO');
    assert.equal(normalizarTexto('Te\u0301cnico'), normalizarTexto('Técnico'));
  });

  test('null, undefined y números no rompen', () => {
    assert.equal(normalizarTexto(null), '');
    assert.equal(normalizarTexto(undefined), '');
    assert.equal(normalizarTexto(), '');
    assert.equal(normalizarTexto(42), '42');
  });
});

describe('perteneceAGrupo', () => {
  test('compara el grupo del ticket sin acentos ni mayúsculas', () => {
    assert.equal(perteneceAGrupo({ grupo: 'SOPORTE TECNICO' }, 'Soporte Técnico'), true);
    assert.equal(perteneceAGrupo({ grupo: 'soporte técnico ' }, 'SOPORTE TECNICO'), true);
    assert.equal(perteneceAGrupo({ grupo: 'REDES' }, 'Soporte Técnico'), false);
    assert.equal(perteneceAGrupo({ grupo: null }, 'REDES'), false);
    assert.equal(perteneceAGrupo({}, 'REDES'), false);
  });

  test('Centinela también incluye los tickets de tipo CENTINELA aunque tengan otro grupo', () => {
    assert.equal(perteneceAGrupo({ grupo: 'SOPORTE TECNICO', tipo_solicitud: 'CENTINELA' }, 'Centinela'), true);
    assert.equal(perteneceAGrupo({ grupo: 'CENTINELA', tipo_solicitud: 'REPORTE' }, 'centinela'), true);
    assert.equal(perteneceAGrupo({ grupo: 'SOPORTE TECNICO', tipo_solicitud: 'REPORTE' }, 'Centinela'), false);
  });

  test('un ticket de tipo CENTINELA sigue contando en su propio grupo y no en otros', () => {
    assert.equal(perteneceAGrupo({ grupo: 'SOPORTE TECNICO', tipo_solicitud: 'CENTINELA' }, 'SOPORTE TECNICO'), true);
    assert.equal(perteneceAGrupo({ grupo: 'REDES', tipo_solicitud: 'CENTINELA' }, 'SOPORTE TECNICO'), false);
  });
});

describe('listaDeGrupos', () => {
  test('acepta una lista o el texto JSON con el que se guarda en la base', () => {
    assert.deepEqual(listaDeGrupos(['SOPORTE TECNICO', 'REDES']), ['SOPORTE TECNICO', 'REDES']);
    assert.deepEqual(listaDeGrupos([1, 'A']), ['1', 'A']);
    assert.deepEqual(listaDeGrupos('["SOPORTE TECNICO","REDES"]'), ['SOPORTE TECNICO', 'REDES']);
    assert.deepEqual(listaDeGrupos('[]'), []);
  });

  test('vacíos y tipos raros devuelven lista vacía', () => {
    for (const valor of [null, undefined, '', '   ', 5, {}, true]) assert.deepEqual(listaDeGrupos(valor), [], String(valor));
  });

  test('un texto que no es una lista JSON devuelve lista vacía, sin lanzar (igual que el servidor)', () => {
    for (const valor of ['{roto', '"SOPORTE"', '{"a":1}', 'SOPORTE TECNICO']) {
      assert.deepEqual(listaDeGrupos(valor), [], valor);
    }
  });
});

describe('nombrePresentable', () => {
  test('pasa de MAYÚSCULAS a nombre propio, con acentos y ñ', () => {
    assert.equal(nombrePresentable('CHRISTOPHER OSORIO'), 'Christopher Osorio');
    assert.equal(nombrePresentable('ÁNGEL ÑÚÑEZ'), 'Ángel Ñúñez');
    assert.equal(nombrePresentable('josé pérez'), 'José Pérez');
  });

  test('las partículas (de, del, la, las, los, y, e) van en minúscula salvo al inicio', () => {
    assert.equal(nombrePresentable('MARÍA DE LOS ÁNGELES DEL RÍO Y PÉREZ'), 'María de los Ángeles del Río y Pérez');
    assert.equal(nombrePresentable('MARÍA DE LA O'), 'María de la O');
    assert.equal(nombrePresentable('DE LA ROSA JUAN'), 'De la Rosa Juan');
  });

  test('quita espacios de más (incluidos tabuladores y saltos de línea)', () => {
    assert.equal(nombrePresentable('  ana   lópez '), 'Ana López');
    assert.equal(nombrePresentable('ANA\tLÓPEZ\nRUIZ'), 'Ana López Ruiz');
  });

  test('vacío, null, undefined y números', () => {
    for (const valor of ['', '   ', null, undefined]) assert.equal(nombrePresentable(valor), '', String(valor));
    assert.equal(nombrePresentable(123), '123');
  });
});

describe('nombreSiEstaEnMayusculas', () => {
  test('solo cambia los textos que están todos en mayúsculas', () => {
    assert.equal(nombreSiEstaEnMayusculas('JOSÉ PÉREZ'), 'José Pérez');
    assert.equal(nombreSiEstaEnMayusculas('Asistente TI'), 'Asistente TI');
    assert.equal(nombreSiEstaEnMayusculas('María López'), 'María López');
  });

  test('vacío, null y undefined devuelven ""', () => {
    for (const valor of ['', null, undefined]) assert.equal(nombreSiEstaEnMayusculas(valor), '', String(valor));
  });
});

describe('sinEmojis', () => {
  test('quita emojis sueltos, compuestos y con tono de piel', () => {
    assert.equal(sinEmojis('Hola 👋 mundo'), 'Hola mundo');
    assert.equal(sinEmojis('👨‍💻 Listo'), 'Listo');
    assert.equal(sinEmojis('👍🏽 Gracias'), 'Gracias');
    assert.equal(sinEmojis('❤️ Gracias'), 'Gracias');
    assert.equal(sinEmojis('Listo ✅'), 'Listo');
    assert.equal(sinEmojis('🎉🎉🎉'), '');
  });

  test('conserva saltos de línea, acentos, ñ y signos', () => {
    assert.equal(sinEmojis('línea 1\nlínea 2 🎉'), 'línea 1\nlínea 2');
    assert.equal(sinEmojis('Hola\n👍 Gracias'), 'Hola\nGracias');
    assert.equal(sinEmojis('¿Ya quedó? Sí: áéíóú ñ, #12 @ana 50% (ok)'), '¿Ya quedó? Sí: áéíóú ñ, #12 @ana 50% (ok)');
  });

  test('null y undefined devuelven ""', () => {
    assert.equal(sinEmojis(null), '');
    assert.equal(sinEmojis(undefined), '');
  });

  // ERROR REAL (se ve en el chat: LiveChatView muestra los mensajes con sinEmojis): la expresión borra el emoji
  // Y el espacio que le sigue, así que si el emoji va pegado a la palabra anterior, las dos palabras se juntan.
  test('un emoji pegado a una palabra no debe juntarla con la siguiente', {
    todo: '"Ya quedó👍 gracias" se muestra como "Ya quedógracias"'
  }, () => {
    assert.equal(sinEmojis('Ya quedó👍 gracias'), 'Ya quedó gracias');
    assert.equal(sinEmojis('Gracias😊 que tengas buen día'), 'Gracias que tengas buen día');
  });

  // ERROR REAL: ©, ® y ™ cuentan como "Extended_Pictographic" en Unicode, así que también se borran
  // (con el espacio siguiente) en nombres de productos que los técnicos escriben en el chat.
  test('no debe borrar ©, ® ni ™ de nombres de productos', {
    todo: '"Office® 365" se muestra como "Office365" y "Windows™ 11" como "Windows11"'
  }, () => {
    assert.equal(sinEmojis('Office® 365'), 'Office® 365');
    assert.equal(sinEmojis('Windows™ 11'), 'Windows™ 11');
    assert.equal(sinEmojis('© 2026 Contactus'), '© 2026 Contactus');
  });
});
