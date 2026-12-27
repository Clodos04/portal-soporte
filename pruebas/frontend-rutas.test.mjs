// Pruebas de las direcciones del portal (src/utils/rutas.js): #/solicitudes, #/chat/<folio>, #/admin/...
// Ejecutar con: npm run test:frontend
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { construirHash, interpretarHash, esVistaAdmin } from '../src/utils/rutas.js';
import { leerFuente } from './frontend-apoyo.mjs';

const CLIENTE = { esAdmin: false };
const ADMIN = { esAdmin: true };

// Dirección esperada de cada pantalla (si una cambia a propósito, actualizar aquí)
const RUTAS_GENERALES = {
  inicio: '#/',
  solicitudes: '#/solicitudes',
  'nueva-solicitud': '#/nueva',
  'live-chat': '#/chat',
  'encuesta-ti': '#/encuesta',
  buzon: '#/buzon',
  ayuda: '#/ayuda',
  actividades: '#/actividades'
};
const RUTAS_ADMIN = {
  'admin-reportes': '#/admin/reportes',
  'admin-usuarios': '#/admin/usuarios',
  'admin-grupos': '#/admin/grupos',
  'admin-categorias': '#/admin/categorias',
  'admin-campanas': '#/admin/campanas',
  'admin-asistente': '#/admin/asistente',
  'centinela-detalles': '#/admin/centinela'
};
const SIN_FOLIO = { folioChat: null, folioTicket: null, articulo: null };

// Pantallas que la interfaz realmente usa, leídas del código (así una pantalla nueva sin ruta se detecta sola)
const coincidencias = (texto, regex) => [...texto.matchAll(regex)].map((m) => m[1]);
const app = leerFuente('App.jsx');
const VISTAS_DE_APP = new Set([
  ...coincidencias(app, /currentView === '([\w-]+)'/g),
  ...coincidencias(app, /setCurrentView\('([\w-]+)'\)/g)
]);
const VISTAS_DEL_MENU = coincidencias(leerFuente('components/Menu.jsx'), /vista="([\w-]+)"/g);
const VISTAS_DEL_BUSCADOR = coincidencias(leerFuente('components/Buscador.jsx'), /\bid: '([\w-]+)'/g);
// En App.jsx: {currentView === 'x' && user?.role === 'support' && (...)} = pantalla que solo se dibuja a soporte
const SOLO_SOPORTE_EN_APP = coincidencias(app, /currentView === '([\w-]+)' && user\?\.role === 'support'/g);

describe('construirHash', () => {
  test('cada pantalla tiene su dirección', () => {
    for (const [vista, hash] of Object.entries({ ...RUTAS_GENERALES, ...RUTAS_ADMIN })) {
      assert.equal(construirHash(vista), hash, vista);
    }
  });

  test('«admin-asistente» y «actividades» tienen ruta propia (antes caían al inicio y no se podían abrir)', () => {
    assert.equal(construirHash('admin-asistente'), '#/admin/asistente');
    assert.equal(construirHash('actividades'), '#/actividades');
    assert.equal(interpretarHash('#/admin/asistente', ADMIN).vista, 'admin-asistente');
    assert.equal(interpretarHash('#/actividades', ADMIN).vista, 'actividades');
  });

  test('una pantalla desconocida lleva al inicio', () => {
    assert.equal(construirHash('no-existe'), '#/');
    assert.equal(construirHash(undefined), '#/');
  });

  test('el chat y el ticket abierto llevan su folio; sin folio, solo la pantalla', () => {
    assert.equal(construirHash('live-chat', { folioChat: '16102601' }), '#/chat/16102601');
    assert.equal(construirHash('solicitudes', { folioTicket: '16102601' }), '#/solicitudes/16102601');
    assert.equal(construirHash('live-chat', { folioChat: null }), '#/chat');
    assert.equal(construirHash('solicitudes', {}), '#/solicitudes');
    // Un folio numérico se escribe igual y regresa como texto (App.jsx compara con String(folio))
    assert.equal(construirHash('solicitudes', { folioTicket: 16102601 }), '#/solicitudes/16102601');
    assert.equal(interpretarHash(construirHash('live-chat', { folioChat: 16102601 }), CLIENTE).folioChat, '16102601');
  });

  test('el folio solo se agrega en su propia pantalla', () => {
    assert.equal(construirHash('inicio', { folioChat: '1', folioTicket: '2' }), '#/');
    assert.equal(construirHash('solicitudes', { folioChat: '1' }), '#/solicitudes');
    assert.equal(construirHash('live-chat', { folioTicket: '2' }), '#/chat');
    assert.equal(construirHash('admin-reportes', { folioTicket: '2' }), '#/admin/reportes');
  });

  test('un folio con caracteres especiales va y vuelve igual', () => {
    for (const folio of ['A/B', 'con espacio', 'raro?#&=', 'ñandú', '100%', '16102601']) {
      assert.deepEqual(interpretarHash(construirHash('solicitudes', { folioTicket: folio }), CLIENTE),
        { vista: 'solicitudes', folioChat: null, folioTicket: folio, articulo: null }, folio);
      assert.deepEqual(interpretarHash(construirHash('live-chat', { folioChat: folio }), CLIENTE),
        { vista: 'live-chat', folioChat: folio, folioTicket: null, articulo: null }, folio);
    }
  });
});

describe('interpretarHash', () => {
  test('cada dirección regresa a su pantalla (administrador)', () => {
    for (const [vista, hash] of Object.entries({ ...RUTAS_GENERALES, ...RUTAS_ADMIN })) {
      const esperada = vista === 'live-chat' ? 'solicitudes' : vista; // un chat sin folio no tiene sentido
      assert.equal(interpretarHash(hash, ADMIN).vista, esperada, hash);
    }
  });

  test('un cliente no puede entrar a pantallas de administrador (ni con / final o ?parámetros)', () => {
    const intentos = [...Object.values(RUTAS_ADMIN), '#/admin/supervisor', '#/admin/reportes/', '#/admin/usuarios?x=1', '#admin/grupos'];
    for (const hash of intentos) {
      assert.deepEqual(interpretarHash(hash, CLIENTE), { vista: 'inicio', ...SIN_FOLIO }, hash);
    }
    // Sin la opción esAdmin también se trata como cliente
    assert.equal(interpretarHash('#/admin/usuarios', {}).vista, 'inicio');
  });

  test('el administrador sí entra a sus pantallas', () => {
    for (const [vista, hash] of Object.entries(RUTAS_ADMIN)) {
      assert.deepEqual(interpretarHash(hash, ADMIN), { vista, ...SIN_FOLIO }, hash);
    }
  });

  test('el enlace antiguo #/admin/supervisor abre Reportes (y la interfaz ya escribe #/admin/reportes)', () => {
    assert.equal(interpretarHash('#/admin/supervisor', ADMIN).vista, 'admin-reportes');
    assert.equal(construirHash(interpretarHash('#/admin/supervisor', ADMIN).vista), '#/admin/reportes');
  });

  test('chat y ticket con folio en la dirección', () => {
    assert.deepEqual(interpretarHash('#/chat/16102601', CLIENTE), { vista: 'live-chat', folioChat: '16102601', folioTicket: null, articulo: null });
    assert.deepEqual(interpretarHash('#/solicitudes/16102601', CLIENTE), { vista: 'solicitudes', folioChat: null, folioTicket: '16102601', articulo: null });
  });

  test('un artículo de ayuda tiene su propia dirección, y la antigua «Guía de ayuda» abre el centro de ayuda', () => {
    assert.equal(construirHash('ayuda', { articulo: 12 }), '#/ayuda/12');
    assert.equal(construirHash('ayuda', { articulo: null, folioTicket: '9' }), '#/ayuda');
    assert.equal(construirHash('inicio', { articulo: 12 }), '#/');
    assert.deepEqual(interpretarHash('#/ayuda/12', CLIENTE), { vista: 'ayuda', folioChat: null, folioTicket: null, articulo: '12' });
    assert.deepEqual(interpretarHash('#/guia', CLIENTE), { vista: 'ayuda', ...SIN_FOLIO });
  });

  test('#/chat sin folio manda al listado de solicitudes', () => {
    assert.deepEqual(interpretarHash('#/chat', CLIENTE), { vista: 'solicitudes', ...SIN_FOLIO });
    assert.deepEqual(interpretarHash('#/chat/', CLIENTE), { vista: 'solicitudes', ...SIN_FOLIO });
  });

  test('un folio solo se reconoce en chat, solicitudes y ayuda', () => {
    for (const hash of ['#/nueva/123', '#/buzon/123', '#/admin/reportes/123', '#/solicitudes/1/2', '#/chat/1/2']) {
      assert.deepEqual(interpretarHash(hash, ADMIN), { vista: 'inicio', ...SIN_FOLIO }, hash);
    }
  });

  test('dirección vacía o desconocida lleva al inicio', () => {
    for (const hash of ['', '#', '#/', '#//', undefined, null, '#/no-existe', '#/admin', '#/admin/no-existe', '#/constructor', '#/__proto__']) {
      assert.deepEqual(interpretarHash(hash, ADMIN), { vista: 'inicio', ...SIN_FOLIO }, String(hash));
    }
  });

  test('tolera barras de más, falta de «/» inicial y parámetros después de «?»', () => {
    assert.equal(interpretarHash('#/buzon///', CLIENTE).vista, 'buzon');
    assert.equal(interpretarHash('#buzon', CLIENTE).vista, 'buzon');
    assert.equal(interpretarHash('#/admin/reportes?pestana=satisfaccion', ADMIN).vista, 'admin-reportes');
    assert.deepEqual(interpretarHash('#/solicitudes/123/?x=1', CLIENTE), { vista: 'solicitudes', folioChat: null, folioTicket: '123', articulo: null });
    assert.deepEqual(interpretarHash('#/solicitudes//123', CLIENTE), { vista: 'solicitudes', folioChat: null, folioTicket: '123', articulo: null });
  });

  test('un folio con «%» mal formado no rompe la página (se usa tal cual)', () => {
    assert.deepEqual(interpretarHash('#/chat/%E0%A4%A', CLIENTE), { vista: 'live-chat', folioChat: '%E0%A4%A', folioTicket: null, articulo: null });
    assert.deepEqual(interpretarHash('#/solicitudes/100%', CLIENTE), { vista: 'solicitudes', folioChat: null, folioTicket: '100%', articulo: null });
  });
});

describe('esVistaAdmin', () => {
  test('reconoce las pantallas de administrador y nada más', () => {
    for (const vista of Object.keys(RUTAS_ADMIN)) assert.equal(esVistaAdmin(vista), true, vista);
    // «actividades» queda fuera a propósito: ver la prueba pendiente (todo) al final de este archivo
    for (const vista of Object.keys(RUTAS_GENERALES)) {
      if (vista !== 'actividades') assert.equal(esVistaAdmin(vista), false, vista);
    }
  });
});

describe('rutas.js y la interfaz (App.jsx, Menu.jsx, Buscador.jsx) conocen las mismas pantallas', () => {
  test('se encontraron las pantallas en el código (si falla, cambió la forma de App.jsx y hay que ajustar esta prueba)', () => {
    assert.ok(VISTAS_DE_APP.size >= 10, `solo se encontraron ${VISTAS_DE_APP.size} pantallas en App.jsx`);
    assert.ok(VISTAS_DEL_MENU.length >= 5, 'no se encontraron los enlaces de Menu.jsx');
    assert.ok(VISTAS_DEL_BUSCADOR.length >= 5, 'no se encontraron los destinos de Buscador.jsx');
    assert.ok(SOLO_SOPORTE_EN_APP.includes('admin-asistente'), 'no se encontraron las pantallas que App.jsx solo dibuja a soporte');
  });

  test('cada pantalla a la que se puede ir tiene su propia ruta y regresa a la misma pantalla', () => {
    const todas = new Set([...VISTAS_DE_APP, ...VISTAS_DEL_MENU, ...VISTAS_DEL_BUSCADOR]);
    for (const vista of todas) {
      const hash = construirHash(vista, vista === 'live-chat' ? { folioChat: '16102601' } : {});
      if (vista !== 'inicio') {
        assert.notEqual(hash, '#/', `«${vista}» no tiene ruta en rutas.js: al abrirla, la dirección vuelve a #/ y la pantalla se cierra`);
      }
      assert.equal(interpretarHash(hash, ADMIN).vista, vista, `«${vista}» (${hash}) no regresa a su pantalla`);
    }
  });

  // ERROR REAL: App.jsx solo dibuja Actividades a soporte (user?.role === 'support') y el menú solo la muestra a
  // administradores, pero rutas.js no la protege: un cliente que abre #/actividades (enlace compartido o favorito)
  // queda en esa pantalla con el contenido vacío, en lugar de ir al inicio como en las pantallas de administración.
  test('una pantalla que App.jsx solo dibuja a soporte no se abre para un cliente desde la dirección', () => {
    for (const vista of SOLO_SOPORTE_EN_APP) {
      const hash = construirHash(vista);
      assert.equal(interpretarHash(hash, CLIENTE).vista, 'inicio', `un cliente que abre ${hash} queda en «${vista}», que App.jsx no le dibuja`);
    }
  });
});
