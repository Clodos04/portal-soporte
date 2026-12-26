// Pruebas de la exportación a CSV (src/utils/exportar.js) y de la validación de adjuntos (src/utils/adjuntos.js).
// exportarCSV descarga el archivo creando un enlace en la página; aquí se simulan solo `document` y
// URL.createObjectURL para leer lo que se descargaría, sin tocar el código de producción.
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { exportarCSV } from '../src/utils/exportar.js';
import { formatearTamano, validarAdjunto, MAX_ADJUNTO_MB, TIPOS_ADJUNTO } from '../src/utils/adjuntos.js';
import { leerCsv } from './frontend-apoyo.mjs';

/** Ejecuta exportarCSV y devuelve el archivo generado (bytes y texto) y lo que pasó con el enlace de descarga. */
async function generarCsv(filas, columnas, nombreBase) {
  const descarga = { blob: null, enlace: null, etiqueta: null, agregado: false, quitado: false, clics: 0, revocado: null };
  const documentoOriginal = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const { createObjectURL, revokeObjectURL } = URL;
  globalThis.document = {
    createElement(etiqueta) {
      descarga.etiqueta = etiqueta;
      descarga.enlace = { href: '', download: '', click() { descarga.clics += 1; } };
      return descarga.enlace;
    },
    body: {
      appendChild(nodo) { descarga.agregado = nodo === descarga.enlace; },
      removeChild(nodo) { descarga.quitado = nodo === descarga.enlace; }
    }
  };
  URL.createObjectURL = (blob) => { descarga.blob = blob; return 'blob:prueba'; };
  URL.revokeObjectURL = (url) => { descarga.revocado = url; };
  try {
    exportarCSV(filas, columnas, nombreBase);
  } finally {
    if (documentoOriginal) Object.defineProperty(globalThis, 'document', documentoOriginal);
    else delete globalThis.document;
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
  }
  // Se lee en bytes para ver el BOM (decodificar con blob.text() lo quitaría)
  const bytes = new Uint8Array(await descarga.blob.arrayBuffer());
  const texto = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  return { ...descarga, bytes, texto, sinBom: texto.replace(/^\uFEFF/, '') };
}

const columna = (titulo, campo) => ({ titulo, valor: (fila) => fila[campo] });
/** Celdas de la columna «T» (sin el encabezado) al exportar cada valor en su propia fila. */
const celdasExportadas = async (valores) => {
  const { sinBom } = await generarCsv(valores.map((t) => ({ t })), [columna('T', 't')]);
  return leerCsv(sinBom).slice(1).map((fila) => {
    assert.equal(fila.length, 1, `la fila se partió en ${fila.length} celdas: ${JSON.stringify(fila)}`);
    return fila[0];
  });
};

describe('exportarCSV: formato del archivo', () => {
  test('UTF-8 con BOM (para que Excel lea los acentos), separador coma y filas con CRLF', async () => {
    const csv = await generarCsv([{ folio: 1, nombre: 'Ana' }, { folio: 2, nombre: 'Luis' }], [columna('Folio', 'folio'), columna('Nombre', 'nombre')]);
    assert.deepEqual([...csv.bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'el archivo empieza con el BOM de UTF-8');
    assert.equal(csv.sinBom, 'Folio,Nombre\r\n1,Ana\r\n2,Luis');
    assert.equal(csv.blob.type, 'text/csv;charset=utf-8;');
  });

  test('acentos, ñ y signos del español se conservan', async () => {
    const csv = await generarCsv([{ d: 'Técnico Ñúñez: ¿falla de audio? ¡Sí!' }], [columna('Descripción', 'd')]);
    assert.equal(csv.sinBom, 'Descripción\r\nTécnico Ñúñez: ¿falla de audio? ¡Sí!');
  });

  test('sin filas genera solo el encabezado', async () => {
    assert.equal((await generarCsv([], [columna('Folio', 'folio'), columna('Estatus', 'estatus')])).sinBom, 'Folio,Estatus');
  });

  test('el encabezado también se escapa', async () => {
    const csv = await generarCsv([{ a: 1 }], [{ titulo: 'Tiempo, en "horas"', valor: (f) => f.a }]);
    assert.equal(csv.sinBom, '"Tiempo, en ""horas"""\r\n1');
  });
});

describe('exportarCSV: contenido de las celdas', () => {
  test('comas, comillas y saltos de línea quedan dentro de su celda', async () => {
    const valores = ['a,b', 'dijo "hola"', 'línea 1\nlínea 2', 'con\r\nCRLF', 'retorno\rsolo', '"', '""', ',', 'normal'];
    assert.deepEqual(await celdasExportadas(valores), valores);
  });

  test('solo se ponen comillas cuando hacen falta, y la comilla se duplica', async () => {
    const { sinBom } = await generarCsv([{ a: 'normal', b: 'dijo "hola"', c: 'a,b' }], ['a', 'b', 'c'].map((k) => columna(k, k)));
    assert.equal(sinBom.split('\r\n')[1], 'normal,"dijo ""hola""","a,b"');
  });

  test('varias columnas con comas no se recorren', async () => {
    const { sinBom } = await generarCsv(
      [{ folio: '16102601', asunto: 'Mouse, teclado y monitor', equipo: 'B-02-061' }],
      [columna('Folio', 'folio'), columna('Asunto', 'asunto'), columna('Equipo', 'equipo')]
    );
    assert.deepEqual(leerCsv(sinBom), [['Folio', 'Asunto', 'Equipo'], ['16102601', 'Mouse, teclado y monitor', 'B-02-061']]);
  });

  test('null y undefined quedan vacíos; 0 y false sí se escriben', async () => {
    const csv = await generarCsv([{ a: null, b: undefined, c: 0, d: false }], ['a', 'b', 'c', 'd'].map((k) => columna(k, k)));
    assert.equal(csv.sinBom, 'a,b,c,d\r\n,,0,false');
  });

  test('listas y objetos se escriben como JSON, bien escapado', async () => {
    assert.deepEqual(await celdasExportadas([['SOPORTE', 'REDES'], { a: 1 }]), ['["SOPORTE","REDES"]', '{"a":1}']);
  });

  test('neutraliza fórmulas de Excel (=, +, -, @, tabulador, retorno) anteponiendo un apóstrofo', async () => {
    const peligrosos = ['=HYPERLINK("http://x.com","clic")', '=1+1', '+52 55 1234 5678', '-2+3', '@SUMA(A1:A9)', '\t=1+1', '\r=1+1'];
    const celdas = await celdasExportadas(peligrosos);
    assert.deepEqual(celdas, peligrosos.map((v) => `'${v}`));
    for (const celda of celdas) assert.doesNotMatch(celda, /^[=+\-@\t\r]/, JSON.stringify(celda));
  });

  test('un =, +, - o @ en medio del texto no se toca', async () => {
    const valores = ['total = 5', 'ana@empresa.com', '2+2', 'B-02-061', 'Mouse - no funciona'];
    assert.deepEqual(await celdasExportadas(valores), valores);
  });

  // Excel convierte en número una celda que solo tiene dígitos (aunque vaya entre comillas) y borra
  // los ceros a la izquierda. Los folios de los días 1 al 9 empiezan con 0 (DDMMAA + consecutivo), así que se
  // exportan como ="09112604", que Excel muestra completo.
  test('un folio con cero inicial («09112604») llega a Excel como texto', async () => {
    const [celda] = await celdasExportadas(['09112604']);
    assert.match(celda, /09112604/, 'el folio debe seguir completo');
    assert.doesNotMatch(celda, /^\d+$/, 'una celda de solo dígitos la convierte Excel en número y pierde el 0 inicial');
    assert.equal(celda, '="09112604"');
    assert.deepEqual(await celdasExportadas(['16102601', '0', '0.5', '="09"&A1']), ['16102601', '0', '0.5', '\'="09"&A1'], 'lo demás no cambia y una fórmula escrita por alguien sigue neutralizada');
  });
});

describe('exportarCSV: descarga', () => {
  test('descarga con nombre «base_fecha.csv», hace un clic y limpia el enlace y la memoria', async () => {
    const csv = await generarCsv([{ a: 1 }], [columna('A', 'a')], 'solicitudes');
    assert.equal(csv.etiqueta, 'a');
    assert.match(csv.enlace.download, /^solicitudes_\d{12}\.csv$/);
    assert.equal(csv.enlace.href, 'blob:prueba');
    assert.equal(csv.clics, 1);
    assert.ok(csv.agregado && csv.quitado, 'el enlace se agrega a la página y se quita después');
    assert.equal(csv.revocado, 'blob:prueba', 'libera la memoria del archivo');
  });

  test('sin nombre usa «reporte»', async () => {
    assert.match((await generarCsv([], [columna('A', 'a')])).enlace.download, /^reporte_\d{12}\.csv$/);
  });

  // ERROR REAL (menor): la fecha del nombre sale de toISOString(), que está en hora de Greenwich (UTC). En México
  // (UTC-6) la hora del nombre va 6 h adelantada y, desde las 18:00, también el día.
  test('la fecha del nombre del archivo debe ser la hora de México, no la de Greenwich', async (t) => {
    const zonaOriginal = process.env.TZ;
    process.env.TZ = 'America/Mexico_City';
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 18, 1, 0) }); // 17/dic/2026 19:00 en México
    try {
      const csv = await generarCsv([], [columna('A', 'a')], 'reporte');
      assert.equal(csv.enlace.download, 'reporte_202612171900.csv');
    } finally {
      if (zonaOriginal === undefined) delete process.env.TZ;
      else process.env.TZ = zonaOriginal;
    }
  });
});

describe('adjuntos', () => {
  test('formatearTamano: KB (mínimo 1) y MB con un decimal', () => {
    const casos = [[0, '1 KB'], [500, '1 KB'], [1536, '2 KB'], [1048575, '1024 KB'], [1048576, '1.0 MB'], [5.5 * 1048576, '5.5 MB']];
    for (const [bytes, texto] of casos) assert.equal(formatearTamano(bytes), texto, String(bytes));
  });

  test('validarAdjunto acepta los tipos permitidos sin importar mayúsculas, hasta el límite exacto', () => {
    assert.equal(validarAdjunto(null), null);
    for (const ext of TIPOS_ADJUNTO.split(',')) assert.equal(validarAdjunto({ name: `archivo${ext}`, size: 10 }), null, ext);
    assert.equal(validarAdjunto({ name: 'captura.PNG', size: 1000 }), null);
    assert.equal(validarAdjunto({ name: 'reporte.final.xlsx', size: 1000 }), null);
    assert.equal(validarAdjunto({ name: 'limite.pdf', size: MAX_ADJUNTO_MB * 1048576 }), null);
  });

  test('validarAdjunto rechaza archivos de más de 10 MB o de tipo no permitido', () => {
    assert.equal(MAX_ADJUNTO_MB, 10);
    assert.match(validarAdjunto({ name: 'grande.pdf', size: MAX_ADJUNTO_MB * 1048576 + 1 }), /«grande\.pdf» pesa más de 10 MB/);
    for (const nombre of ['virus.exe', 'script.js', 'truco.pdf.exe', 'sinextension', 'pagina.html']) {
      assert.match(validarAdjunto({ name: nombre, size: 10 }), /tipo de archivo no permitido/, nombre);
    }
  });
});
