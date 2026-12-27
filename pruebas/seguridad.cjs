// Pruebas de seguridad del servidor con MySQL simulado (no toca ninguna base de datos real).
// Ejecutar con: npm run test:seguridad
const Module = require('module');
const path = require('path');
const os = require('os');
const fs = require('fs');
const raiz = path.join(__dirname, '..');
const jwt = require(path.join(raiz, 'node_modules', 'jsonwebtoken'));
const { io: conectarSocket } = require(path.join(raiz, 'node_modules', 'socket.io-client'));

const PUERTO = 5397;
const SECRETO = 'secreto-de-prueba';
const huella = (guardada) => require('crypto').createHmac('sha256', SECRETO).update(guardada).digest('hex').slice(0, 16);
const consultas = [];

// Dueño (creador) de cada folio simulado. F4 tiene el nombre con otras mayúsculas y espacios.
const CREADORES = { F1: 'CLIENTE PRUEBA', F2: 'OTRA PERSONA', F3: 'CLIENTE PRUEBA', F4: '  Otra Persona ', F5: 'CLIENTE PRUEBA', F6: 'ADMIN PRUEBA' };
// Estado de los usuarios en la base simulada (las pruebas de avisos en vivo cambian al usuario 6)
const usuariosBd = [
  { id: 1, estatus: 'ACTIVO', nivel: 'ADMINISTRADOR', username: 'a', nombre: 'ADMIN', paterno: 'PRUEBA', password: 'clave-vieja' }, { id: 2, estatus: 'ACTIVO', nivel: 'CLIENTE' },
  { id: 3, estatus: 'INACTIVO', nivel: 'CLIENTE' }, { id: 4, estatus: 'ACTIVO', nivel: 'CLIENTE' },
  { id: 5, estatus: 'ACTIVO', nivel: 'CLIENTE', username: 'otra.persona', nombre: 'OTRA', paterno: 'PERSONA', password: 'clave-otra' }, { id: 6, estatus: 'ACTIVO', nivel: 'ADMINISTRADOR' }
];
let foliosDelDia = 0; // cada ticket nuevo recibe un folio distinto
let fallarAlGuardarCategorias = false;

const responder = (q, params) => {
  if (fallarAlGuardarCategorias && /^INSERT INTO categorias/.test(q)) return new Error('Detalle interno: tabla sav.categorias');
  if (/^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER)/i.test(q)) return { insertId: 7, affectedRows: 1 };
  if (/SHOW COLUMNS FROM/.test(q)) return ['id', 'folio', 'creador', 'estatus', 'tipo_solicitud'].map(Field => ({ Field }));
  if (/SELECT creador FROM tickets WHERE folio/.test(q)) {
    const c = CREADORES[String(params[0])];
    return c ? [{ creador: c }] : [];
  }
  if (/SELECT \* FROM tickets WHERE folio/.test(q) && String(params[0]) === 'F6') return [{ id: 6, folio: 'F6', creador: CREADORES.F6, estatus: 'En Proceso', tecnico: 'OTRO TECNICO' }];
  if (/SELECT \* FROM tickets WHERE folio/.test(q)) return String(params[0]) === 'F5' ? [{ id: 5, folio: 'F5', creador: CREADORES.F1, estatus: 'Cerrado', tecnico: 'Sin Asignar' }] : String(params[0]) === 'F3' ? [{ id: 3, folio: 'F3', creador: CREADORES.F3, estatus: 'Abierto', tecnico: 'Sin Asignar' }] : [];
  if (/SELECT folio(, creador)? FROM tickets WHERE folio/.test(q)) {
    const c = CREADORES[String(params[0])];
    return c ? [{ folio: String(params[0]), creador: c }] : [];
  }
  if (/SELECT folio FROM tickets WHERE DATE\(fecha\)/.test(q)) return Array.from({ length: foliosDelDia++ }, (_, i) => ({ folio: `X${i}` }));
  if (/SELECT COUNT\(\*\) AS totalSistema/.test(q)) return [{ totalSistema: 2 }];
  if (/GROUP_CONCAT\(folio/.test(q)) return [{ campana: 'CAMPAÑA PRUEBA', categoria: 'RED', total: 3, folios: 'F1,F2,F9', primero: null }];
  if (/SELECT COUNT\(\*\) AS total FROM ticket_adjuntos/.test(q)) return [{ total: 0 }];
  if (/FROM ticket_adjuntos WHERE id/.test(q)) return [{ id: 9, folio: 'F2', nombre_archivo: 'x.pdf', nombre_original: 'x.pdf', tipo: 'application/pdf' }];
  if (/FROM usuarios WHERE username/.test(q)) return [];
  if (/SELECT id, [\w, ]*username, nombre, paterno FROM usuarios$/.test(q)) return usuariosBd.map(u => ({ ...u }));
  if (/SELECT \* FROM usuarios$/.test(q)) return [
    { id: 1, username: 'a', password: '$2b$10$xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', nombre: 'ADMIN', paterno: 'PRUEBA', nivel: 'ADMINISTRADOR', estatus: 'ACTIVO', campana: 'X', gruposAsignados: '["SOPORTE"]' }
  ];
  if (/SELECT \* FROM actividades WHERE id/.test(q) && ['31', '32'].includes(String(params[0]))) {
    return [{ id: Number(params[0]), titulo: 'Revisar', creado_por: 'JEFE DE TURNO', asignado_a: String(params[0]) === '31' ? 'tecnico.saliente' : 'Tecnico Saliente', items: '[{"id":"p1","texto":"paso","hecho":false}]' }];
  }
  // El comentario del buzón lo escribió OTRA PERSONA; su usuario quedó guardado con otras mayúsculas
  if (/SELECT username, tipo FROM buzon_sugerencias WHERE id/.test(q)) return [{ username: 'Otra.Persona', tipo: 'SUGERENCIA' }];
  if (/FROM buzon_sugerencias/.test(q) && /^\s*SELECT/i.test(q)) return [];
  if (/^\s*(SELECT|SHOW)/i.test(q)) return [];
  return [];
};
const falso = {
  query(sql, params, cb) {
    if (typeof params === 'function') { cb = params; params = []; }
    const q = String(sql).replace(/\s+/g, ' ');
    consultas.push({ q, params });
    const r = responder(q, params || []);
    setImmediate(() => cb && (r instanceof Error ? cb(r) : cb(null, r, [])));
    return { on() {} };
  },
  connect(cb) { cb && cb(null); }, on() {}, end() {}, ping(cb) { cb && cb(null); }, escape: (x) => `'${x}'`,
  getConnection(cb) { cb(null, { release() {}, destroy() {}, query: this.query }); }
};
const original = Module._load;
Module._load = function (request, ...resto) {
  if (request === 'mysql2') return { createConnection: () => falso, createPool: () => falso };
  return original.call(this, request, ...resto);
};
Object.assign(process.env, {
  DB_HOST: 'x', DB_USER: 'x', DB_PASSWORD: 'x', DB_NAME: 'x', CENTINELA_HOST: 'x', CENTINELA_USER: 'x', CENTINELA_PASSWORD: 'x', CENTINELA_DB: 'x',
  JWT_SECRET: SECRETO, PORT: String(PUERTO), UPLOADS_DIR: path.join(os.tmpdir(), 'cti-uploads-prueba')
});
process.on('uncaughtException', (e) => { console.log('EXCEPCIÓN NO CAPTURADA:', e.stack); process.exit(1); });
process.chdir(raiz);
const log = console.log; console.log = () => {}; console.warn = () => {}; console.error = () => {};
require(path.join(raiz, 'server.cjs'));

const cookie = (datos) => 'cti_sesion=' + jwt.sign(datos, SECRETO);
const admin = cookie({ id: 1, username: 'a', nivel: 'ADMINISTRADOR', nombre: 'ADMIN PRUEBA' });
const cliente = cookie({ id: 2, username: 'c', nivel: 'CLIENTE', nombre: 'CLIENTE PRUEBA' });
const otraPersona = cookie({ id: 5, username: 'otra.persona', nivel: 'CLIENTE', nombre: 'OTRA PERSONA' });
const tecnicoSaliente = cookie({ id: 6, username: 'tecnico.saliente', nivel: 'ADMINISTRADOR', nombre: 'TECNICO SALIENTE' });
const llamar = async (metodo, ruta, ck, body, extra = {}) => {
  const res = await fetch(`http://127.0.0.1:${PUERTO}${ruta}`, {
    method: metodo, headers: { 'Content-Type': 'application/json', ...(ck ? { Cookie: ck } : {}), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let j = null; try { j = await res.clone().json(); } catch (e) { /* no es JSON */ }
  return [res.status, j];
};
let fallas = 0;
const ok = (c, n, e = '') => { if (!c) fallas++; log(c ? 'OK ' : 'FALLA', n, e); };
const ultimoInsertChat = () => consultas.filter(c => /INSERT INTO mensajes_chat/.test(c.q)).pop();
const esperar = (ms) => new Promise(r => setTimeout(r, ms));

// Socket.io: abre una conexión con la cookie indicada y anota todo lo que le llega
// (`recibidos` se vacía en cada paso; `historial` guarda todo para la revisión final)
const abrirSocket = (ck, opciones = {}) => new Promise((resolve, reject) => {
  const s = conectarSocket(`http://127.0.0.1:${PUERTO}`, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: ck ? { Cookie: ck } : {}, ...opciones });
  s.recibidos = [];
  s.historial = [];
  s.onAny((ev, d) => { s.recibidos.push({ ev, d }); s.historial.push({ ev, d }); });
  s.once('connect', () => resolve(s));
  s.once('connect_error', (e) => { s.close(); reject(e); });
});
const veces = (s, ev, folio) => s.recibidos.filter(r => r.ev === ev && (folio === undefined || (r.d && r.d.folio === folio))).length;
// Espera a que lleguen los avisos esperados y deja un margen para cualquiera que no debería llegar
const esperarAvisos = async (listo) => {
  const limite = Date.now() + 2000;
  while (!listo() && Date.now() < limite) await esperar(20);
  await esperar(150);
};

setTimeout(async () => {
  try {
    let s, j;
    // --- sin sesión no se entra a nada
    [s] = await llamar('GET', '/api/chat/F1');
    ok(s === 401, 'sin sesión: chat 401', s);
    [s] = await llamar('GET', '/api/usuarios');
    ok(s === 401, 'sin sesión: usuarios 401', s);

    // --- las reglas de permisos no se saltan cambiando mayúsculas/minúsculas en la ruta
    for (const ruta of ['/API/usuarios', '/Api/tickets', '/api/USUARIOS', '/API/tickets', '/CTI/API/buzon', '/USUARIOS', '/API/actividades']) {
      [s] = await llamar('GET', ruta);
      ok(s === 401 || s === 404, `sin sesión: GET ${ruta} no entrega datos`, s);
    }
    const antes = consultas.length;
    for (const [m, ruta, cuerpo] of [['POST', '/API/usuarios', { username: 'intruso', password: 'x', nivel: 'ADMINISTRADOR' }], ['PUT', '/API/usuarios/1', { password: 'x' }], ['DELETE', '/API/tickets/F1'], ['DELETE', '/API/usuarios/1'], ['DELETE', '/CTI/API/buzon/1']]) {
      [s] = await llamar(m, ruta, undefined, cuerpo);
      ok(s === 401 || s === 404, `sin sesión: ${m} ${ruta} rechazado`, s);
    }
    ok(!consultas.slice(antes).some(c => /^\s*(INSERT|UPDATE|DELETE)/i.test(c.q) && /usuarios|tickets|buzon/i.test(c.q)), 'sin sesión: ninguna escritura llegó a la base con rutas en mayúsculas');
    for (const [m, ruta] of [['GET', '/API/kpis/tiempos'], ['GET', '/api/KPIS/tiempos'], ['GET', '/api/ASISTENTE/config'], ['DELETE', '/API/usuarios/1'], ['POST', '/API/categorias/sincronizar'], ['GET', '/API/actividades']]) {
      [s] = await llamar(m, ruta, cliente, m === 'POST' ? {} : undefined);
      ok(s === 403 || s === 404, `cliente: ${m} ${ruta} no pasa como ruta de cliente`, s);
    }

    // --- chat: cada quien solo en sus folios
    [s] = await llamar('GET', '/api/chat/F1', cliente);
    ok(s === 200, 'cliente lee el chat de su folio', s);
    [s] = await llamar('GET', '/api/chat/F2', cliente);
    ok(s === 403, 'cliente NO lee el chat de otro folio', s);
    [s, j] = await llamar('GET', '/api/chat/NOEXISTE', cliente);
    ok(s === 200 && Array.isArray(j) && j.length === 0, 'folio inexistente: lista vacía sin revelar nada', s);
    [s] = await llamar('GET', '/api/chat/F2', admin);
    ok(s === 200, 'soporte lee cualquier chat', s);
    [s] = await llamar('POST', '/api/chat', cliente, { folio: 'F2', remitente: 'CLIENTE PRUEBA', texto: 'hola' });
    ok(s === 403, 'cliente NO escribe en el folio de otro', s);
    consultas.length = 0;
    [s] = await llamar('POST', '/api/chat', cliente, { folio: 'F1', remitente: 'Sistema', texto: 'me hago pasar por el sistema' });
    ok(s === 200 && ultimoInsertChat() && ultimoInsertChat().params[1] === 'CLIENTE PRUEBA', 'el remitente de un cliente sale de su sesión (no puede ser «Sistema»)', JSON.stringify(ultimoInsertChat() && ultimoInsertChat().params));
    consultas.length = 0;
    [s] = await llamar('POST', '/api/chat', admin, { folio: 'F1', remitente: 'Sistema', texto: 'mensaje del sistema' });
    ok(s === 200 && ultimoInsertChat() && ultimoInsertChat().params[1] === 'Sistema', 'soporte sí puede enviar como «Sistema»');
    consultas.length = 0;
    [s] = await llamar('POST', '/api/chat', admin, { folio: 'F1', remitente: 'OTRA PERSONA', texto: 'suplantación' });
    ok(s === 200 && ultimoInsertChat() && ultimoInsertChat().params[1] === 'ADMIN PRUEBA', 'soporte tampoco puede escribir a nombre de otra persona');
    [s] = await llamar('POST', '/api/chat', cliente, { folio: 'F1', texto: '   ' });
    ok(s === 400, 'mensaje vacío 400', s);

    // --- adjuntos
    [s] = await llamar('GET', '/api/tickets/F2/adjuntos', cliente);
    ok(s === 403, 'cliente NO lista adjuntos de otro folio', s);
    [s] = await llamar('GET', '/api/tickets/F1/adjuntos', cliente);
    ok(s === 200, 'cliente lista adjuntos de su folio', s);
    [s] = await llamar('GET', '/api/adjuntos/9', cliente);
    ok(s === 403, 'cliente NO descarga un adjunto de otro folio', s);
    [s] = await llamar('POST', '/api/tickets/F2/adjuntos', cliente, {});
    ok(s === 403, 'cliente NO sube adjuntos al folio de otro', s);

    // --- buzón
    consultas.length = 0;
    await llamar('GET', '/api/buzon', cliente);
    const b = consultas.find(c => /FROM buzon_sugerencias/.test(c.q));
    ok(b && /WHERE LOWER\(username\)/.test(b.q) && b.params[0] === 'c', 'cliente solo ve su buzón');
    consultas.length = 0;
    await llamar('GET', '/api/buzon', admin);
    const b2 = consultas.find(c => /FROM buzon_sugerencias/.test(c.q));
    ok(b2 && !/WHERE/.test(b2.q), 'soporte ve todo el buzón');
    consultas.length = 0;
    [s] = await llamar('POST', '/api/buzon', cliente, { usuario: 'OTRA PERSONA', username: 'otro', mensaje: 'hola', tipo: 'SUGERENCIA' });
    const ib = consultas.find(c => /INSERT INTO buzon_sugerencias/.test(c.q));
    ok(s === 200 && ib && ib.params[0] === 'CLIENTE PRUEBA' && ib.params[1] === 'c', 'el buzón toma el autor de la sesión, no del navegador', JSON.stringify(ib && ib.params));
    [s] = await llamar('PUT', '/api/buzon/1', cliente, { estatus: 'REVISADO' });
    ok(s === 403, 'cliente no responde el buzón', s);

    // --- KPIs y usuarios
    [s] = await llamar('GET', '/api/kpis/tiempos', cliente);
    ok(s === 403, 'cliente no ve KPIs', s);
    [s] = await llamar('GET', '/api/kpis/tiempos', admin);
    ok(s === 200, 'soporte ve KPIs', s);
    [s] = await llamar('GET', '/api/asistente/urgentes', cliente);
    ok(s === 403, 'cliente no ve los casos urgentes de soporte', s);
    [s] = await llamar('GET', '/api/asistente/urgentes', admin);
    ok(s === 200, 'soporte ve los casos urgentes', s);
    [s, j] = await llamar('GET', '/api/usuarios', cliente);
    ok(s === 200 && Array.isArray(j) && j[0] && !('gruposAsignados' in j[0]) && !('password' in j[0]), 'cliente recibe usuarios sin grupos ni contraseña');
    [s, j] = await llamar('GET', '/api/usuarios', admin);
    ok(s === 200 && j[0] && 'gruposAsignados' in j[0] && !('password' in j[0]), 'soporte recibe grupos y nunca contraseñas');

    // --- sesión vigente (los usuarios se refrescan a los 2 s de arrancar)
    await new Promise(r => setTimeout(r, 2300));
    [s] = await llamar('GET', '/api/chat/F1', cookie({ id: 3, username: 'x', nivel: 'CLIENTE', nombre: 'CLIENTE PRUEBA' }));
    ok(s === 401, 'usuario dado de baja pierde el acceso aunque su sesión no haya vencido', s);
    [s] = await llamar('GET', '/api/kpis/tiempos', cookie({ id: 4, username: 'y', nivel: 'ADMINISTRADOR', nombre: 'EX ADMIN' }));
    ok(s === 403, 'quien dejó de ser administrador pierde esos permisos de inmediato', s);
    [s] = await llamar('GET', '/api/chat/F1', cookie({ id: 99, username: 'z', nivel: 'CLIENTE', nombre: 'CLIENTE PRUEBA', iat: Math.floor(Date.now() / 1000) - 3600 }));
    ok(s === 401, 'usuario eliminado pierde el acceso', s);

    // --- la sesión se cierra al cambiar la contraseña
    const haceUnaHora = Math.floor(Date.now() / 1000) - 3600;
    const datosAdmin = { id: 1, username: 'a', nivel: 'ADMINISTRADOR', nombre: 'ADMIN PRUEBA', iat: haceUnaHora };
    [s] = await llamar('GET', '/api/kpis/tiempos', cookie({ ...datosAdmin, huella: huella('clave-vieja') }));
    ok(s === 200, 'sesión con la contraseña vigente: entra', s);
    [s] = await llamar('GET', '/api/kpis/tiempos', cookie({ ...datosAdmin, huella: huella('otra-mas-vieja') }));
    ok(s === 401, 'sesión iniciada con una contraseña anterior: 401', s);
    [s, j] = await llamar('GET', '/api/me', cookie({ ...datosAdmin, huella: huella('otra-mas-vieja') }));
    ok(s === 200 && j && j.user === null, '/api/me tampoco reconoce una sesión con contraseña anterior', JSON.stringify(j));
    const propia = await fetch(`http://127.0.0.1:${PUERTO}/api/usuarios/1`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: cookie({ ...datosAdmin, huella: huella('clave-vieja') }) },
      body: JSON.stringify({ nombre: 'ADMIN', paterno: 'PRUEBA', username: 'a', estatus: 'ACTIVO', nivel: 'ADMINISTRADOR', password: 'clave-nueva' })
    });
    ok(propia.status === 200 && /cti_sesion=/.test(propia.headers.get('set-cookie') || ''), 'quien cambia su propia contraseña recibe una sesión nueva y no se queda fuera', propia.status);

    // --- nadie se quita a sí mismo el acceso de administrador
    let antesPropia = consultas.length;
    [s, j] = await llamar('DELETE', '/api/usuarios/1', admin);
    ok(s === 400 && /propia cuenta/.test(j.error) && !consultas.slice(antesPropia).some(c => /^DELETE FROM usuarios/.test(c.q)), 'un administrador no puede eliminar su propia cuenta', `${s} ${j && j.error}`);
    const yoMismo = { nombre: 'ADMIN', paterno: 'PRUEBA', username: 'a', estatus: 'ACTIVO', nivel: 'ADMINISTRADOR' };
    antesPropia = consultas.length;
    [s] = await llamar('PUT', '/api/usuarios/1', admin, { ...yoMismo, nivel: 'CLIENTE' });
    let [s2] = await llamar('PUT', '/api/usuarios/1', admin, { ...yoMismo, estatus: 'INACTIVO' });
    ok(s === 400 && s2 === 400 && !consultas.slice(antesPropia).some(c => /^UPDATE usuarios/.test(c.q)), 'un administrador no puede quitarse el permiso ni darse de baja', `${s} ${s2}`);
    [s] = await llamar('PUT', '/api/usuarios/1', admin, yoMismo);
    [s2] = await llamar('DELETE', '/api/usuarios/4', admin);
    ok(s === 200 && s2 === 200, 'sí puede editar sus datos y eliminar otras cuentas', `${s} ${s2}`);

    // --- actividades: las asignadas con el usuario (dato anterior) o con el nombre son de la misma persona
    [s] = await llamar('PUT', '/api/actividades/31/items/p1', tecnicoSaliente, { hecho: true });
    [s2] = await llamar('PUT', '/api/actividades/32/items/p1', tecnicoSaliente, { hecho: true });
    ok(s === 200 && s2 === 200, 'el técnico asignado marca los pasos aunque la actividad tenga guardado su usuario', `${s} ${s2}`);
    [s] = await llamar('PUT', '/api/actividades/31/items/p1', admin, { hecho: true });
    ok(s === 403, 'otro técnico no puede marcar pasos ajenos', s);

    // --- usuarios repetidos
    [s, j] = await llamar('POST', '/api/usuarios', admin, { nombre: 'Otra', paterno: ' persona', username: 'nuevo', password: 'x' });
    ok(s === 409 && /mismo|ese nombre/.test(j.error), 'no se da de alta a alguien con el mismo nombre y apellido', `${s} ${j && j.error}`);
    [s, j] = await llamar('POST', '/api/usuarios', admin, { nombre: 'Nueva', paterno: 'Persona', username: 'OTRA.persona', password: 'x' });
    ok(s === 409 && /ya existe/.test(j.error), 'no se repite el usuario con el que se entra', `${s} ${j && j.error}`);
    [s] = await llamar('PUT', '/api/usuarios/5', admin, { nombre: 'OTRA', paterno: 'PERSONA', username: 'otra.persona', estatus: 'ACTIVO', nivel: 'CLIENTE' });
    ok(s === 200, 'editar a una persona sin cambiarle el nombre sigue funcionando', s);
    [s, j] = await llamar('GET', '/api/usuarios', cliente);
    ok(s === 200 && j.every(u => !('username' in u)), 'un cliente no recibe el usuario con el que entran los demás');

    // --- folios creados al mismo tiempo
    foliosDelDia = 40;
    const alMismoTiempo = await Promise.all(Array.from({ length: 6 }, () => { foliosDelDia = 40; return llamar('POST', '/api/tickets', admin, { creador: 'ADMIN PRUEBA', asunto: 'A la vez', categoria: 'OTRA' }); }));
    const foliosNuevos = alMismoTiempo.map(r => r[1] && r[1].folio);
    ok(new Set(foliosNuevos).size === 6 && foliosNuevos.every(Boolean), 'seis solicitudes creadas a la vez reciben folios distintos', foliosNuevos.join(','));

    // --- un cliente solo decide los datos de su reporte
    consultas.length = 0;
    await llamar('POST', '/api/tickets', cliente, { asunto: 'Sin red', categoria: 'RED', grupo: 'DESARROLLO', prioridad: 'ALTA', notas: [{ texto: 'x' }], encuesta_respondida: 1, estatus: 'Cerrado', tecnico: 'ALGUIEN' });
    const alta = consultas.find(c => /INSERT INTO tickets/.test(c.q));
    const guardado = alta && alta.params;
    ok(guardado && guardado.creador === 'CLIENTE PRUEBA' && guardado.tipo_solicitud === 'REPORTE' && !['DESARROLLO', 'ALTA', 'ALGUIEN'].some(v => Object.values(guardado).includes(v)), 'el alta de un cliente ignora grupo, prioridad, técnico y notas', JSON.stringify(guardado));

    // --- chat de una solicitud cerrada
    consultas.length = 0;
    [s] = await llamar('POST', '/api/chat', cliente, { folio: 'F5', texto: 'ya quedó solucionado', hora: '99:99' });
    const chatCerrado = consultas.filter(c => /INSERT INTO mensajes_chat/.test(c.q));
    ok(s === 200 && chatCerrado.length === 1 && !consultas.some(c => /UPDATE tickets/.test(c.q)), 'en una solicitud cerrada el asistente no contesta ni la vuelve a cerrar', chatCerrado.length);
    ok(chatCerrado[0] && /^\d{2}:\d{2}$/.test(chatCerrado[0].params[3]) && chatCerrado[0].params[3] !== '99:99', 'la hora del chat la pone el servidor');

    // --- categorías: se guardan completas o no se guardan
    consultas.length = 0;
    fallarAlGuardarCategorias = true;
    [s, j] = await llamar('POST', '/api/categorias/sincronizar', admin, []);
    ok(s === 200 && consultas.some(c => /^COMMIT/.test(c.q)), 'categorías: guardar confirma la operación', s);
    process.env.SLA_CLAVE = 'clave-sla';
    consultas.length = 0;
    [s, j] = await llamar('POST', '/api/categorias/sincronizar', admin, [{ id: 1, nombre: 'RED', sla: 2 }], { 'X-Clave-SLA': 'clave-sla' });
    ok(s === 500 && consultas.some(c => /^ROLLBACK/.test(c.q)) && !consultas.some(c => /^COMMIT/.test(c.q)), 'categorías: si falla al guardar se conserva el catálogo anterior', s);
    ok(j && !/interno|sav\./i.test(j.error), 'un error de la base no muestra detalles internos', j && j.error);
    fallarAlGuardarCategorias = false;
    consultas.length = 0;
    [s] = await llamar('POST', '/api/categorias/sincronizar', admin, [{ id: 1, nombre: '  ', sla: 2 }], { 'X-Clave-SLA': 'clave-sla' });
    ok(s === 400 && !consultas.some(c => /^DELETE/.test(c.q)), 'categorías: una sin nombre se rechaza antes de tocar la base', s);

    // --- archivos del portal
    let r = await fetch(`http://127.0.0.1:${PUERTO}/CTI/assets/Vista-vieja.js`);
    ok(r.status === 404 && !/html/.test(r.headers.get('content-type')), 'un archivo de una versión anterior responde 404 y no la página de inicio', `${r.status} ${r.headers.get('content-type')}`);
    [s, j] = await llamar('GET', '/api/no-existe', admin);
    ok(s === 404 && j && j.error, 'una ruta inexistente de la API responde en JSON', s);
    const armado = path.join(raiz, 'dist', 'assets');
    const js = fs.existsSync(armado) && fs.readdirSync(armado).find(a => a.endsWith('.js'));
    if (js) {
      r = await fetch(`http://127.0.0.1:${PUERTO}/CTI/assets/${js}`, { headers: { 'Accept-Encoding': 'gzip' } });
      ok(/immutable/.test(r.headers.get('cache-control')) && r.headers.get('content-encoding') === 'gzip', 'los archivos con código en el nombre van comprimidos y se guardan en el navegador', `${r.headers.get('cache-control')} ${r.headers.get('content-encoding')}`);
      r = await fetch(`http://127.0.0.1:${PUERTO}/CTI/`);
      ok(r.headers.get('cache-control') === 'no-cache', 'la página de inicio se revisa siempre', r.headers.get('cache-control'));
    }

    // --- avisos en vivo (Socket.io): cada quien recibe solo lo suyo; soporte recibe todo
    const sinSesionRechazado = await abrirSocket(null).then(x => { x.close(); return false; }, () => true);
    ok(sinSesionRechazado, 'socket: sin sesión no se conecta');
    const sAdmin = await abrirSocket(admin);
    const sCliente = await abrirSocket(cliente, { reconnection: true, reconnectionDelay: 50, reconnectionDelayMax: 100 });
    const sOtra = await abrirSocket(otraPersona);
    const conectados = [sAdmin, sCliente, sOtra];
    const limpiar = () => conectados.forEach(x => { x.recibidos = []; });
    const detalle = () => JSON.stringify({ cliente: sCliente.recibidos, otra: sOtra.recibidos });

    limpiar();
    await llamar('POST', '/api/chat', admin, { folio: 'F2', texto: 'respuesta para otra persona' });
    await esperarAvisos(() => veces(sAdmin, 'nuevoMensajeChat', 'F2') && veces(sOtra, 'nuevoMensajeChat', 'F2'));
    ok(veces(sOtra, 'nuevoMensajeChat', 'F2') === 1 && veces(sAdmin, 'nuevoMensajeChat', 'F2') === 1, 'socket: el chat de un folio llega a su dueño y a soporte', detalle());
    ok(sCliente.recibidos.length === 0, 'socket: un cliente NO recibe el chat de un folio ajeno', detalle());

    limpiar();
    await llamar('POST', '/api/chat', cliente, { folio: 'F1', texto: 'sigue fallando' });
    await esperarAvisos(() => veces(sCliente, 'nuevoMensajeChat', 'F1') && veces(sAdmin, 'nuevoMensajeChat', 'F1'));
    ok(veces(sCliente, 'nuevoMensajeChat', 'F1') === 1 && veces(sAdmin, 'nuevoMensajeChat', 'F1') === 1 && sOtra.recibidos.length === 0, 'socket: el cliente SÍ recibe el chat de su folio (y otro cliente no)', detalle());

    limpiar();
    [s] = await llamar('POST', '/api/chat', cliente, { folio: 'F3', texto: 'ya revisé el cable' });
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', 'F3') && veces(sAdmin, 'ticketActualizado', 'F3'));
    ok(s === 200 && veces(sCliente, 'nuevoMensajeChat', 'F3') === 2 && veces(sCliente, 'ticketActualizado', 'F3') === 1 && sOtra.recibidos.length === 0, 'socket: la respuesta automática del chat avisa al dueño y a soporte, no a otros', detalle());

    limpiar();
    await llamar('POST', '/api/chat', admin, { folio: 'F4', texto: 'hola' });
    await esperarAvisos(() => veces(sOtra, 'nuevoMensajeChat', 'F4'));
    [s] = await llamar('GET', '/api/chat/F4', otraPersona);
    ok(veces(sOtra, 'nuevoMensajeChat', 'F4') === 1 && s === 200 && sCliente.recibidos.length === 0, 'socket: el dueño se reconoce sin importar mayúsculas ni espacios, igual que al abrir el folio', detalle());

    limpiar();
    [s, j] = await llamar('POST', '/api/tickets', cliente, { creador: 'OTRA PERSONA', asunto: 'No abre el correo', categoria: 'SOFTWARE', subcategoria: 'Correo', campana: 'X' });
    const folioCliente = j && j.folio;
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', folioCliente) && veces(sAdmin, 'ticketActualizado', folioCliente));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', folioCliente) === 1 && veces(sAdmin, 'ticketActualizado', folioCliente) === 1 && sOtra.recibidos.length === 0, 'socket: el ticket nuevo de un cliente le avisa a él y a soporte, aunque mande otro creador', detalle());

    limpiar();
    [s, j] = await llamar('POST', '/api/tickets', cliente, { tipo_solicitud: 'CENTINELA', equipo: 'PC-01', subcategoria: 'Mouse', asunto: 'Reemplazo de mouse' });
    const folioCentinela = j && j.folio;
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', folioCentinela) && veces(sAdmin, 'ticketActualizado', folioCentinela));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', folioCentinela) === 1 && veces(sAdmin, 'ticketActualizado', folioCentinela) === 1 && sOtra.recibidos.length === 0, 'socket: un reporte Centinela avisa a quien lo creó y a soporte', detalle());

    limpiar();
    [s, j] = await llamar('POST', '/api/tickets', admin, { creador: 'ADMIN PRUEBA', asunto: 'Sin red', categoria: 'RED', subcategoria: 'Internet', campana: 'CAMPAÑA PRUEBA' });
    const folioAdmin = j && j.folio;
    await esperarAvisos(() => veces(sAdmin, 'ticketActualizado', folioAdmin) && veces(sAdmin, 'incidenteMasivo'));
    ok(s === 200 && veces(sAdmin, 'ticketActualizado', folioAdmin) === 1, 'socket: un administrador dueño de su propio ticket recibe el aviso una sola vez', JSON.stringify(sAdmin.recibidos));
    ok(veces(sAdmin, 'incidenteMasivo') === 1 && sCliente.recibidos.length === 0 && sOtra.recibidos.length === 0, 'socket: el incidente masivo (folios de varias personas) solo llega a soporte', detalle());

    limpiar();
    [s] = await llamar('PUT', '/api/tickets/F3', admin, { creador: 'OTRA PERSONA' });
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', 'F3') && veces(sOtra, 'ticketActualizado', 'F3'));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', 'F3') === 1 && veces(sOtra, 'ticketActualizado', 'F3') === 1 && veces(sAdmin, 'ticketActualizado', 'F3') === 1, 'socket: si soporte cambia el creador, se avisa a quien lo tenía, a quien lo recibe y a soporte (una vez)', detalle());

    limpiar();
    const antesDeTomar = consultas.length;
    [s] = await llamar('PUT', '/api/tickets/F3', admin, { tecnico: 'ADMIN PRUEBA', estatus: 'En Proceso', tomar: true });
    const alTomar = consultas.slice(antesDeTomar).find(c => /^UPDATE tickets SET/.test(c.q));
    ok(s === 200 && alTomar && /TRIM\(tecnico\) IN/.test(alTomar.q) && alTomar.params[0].tomar === undefined, 'tomar un ticket libre: se guarda solo si sigue libre', `(${s}) ${alTomar && alTomar.q}`);
    [s, j] = await llamar('PUT', '/api/tickets/F6', admin, { tecnico: 'ADMIN PRUEBA', estatus: 'En Proceso', tomar: true });
    ok(s === 409 && /OTRO TECNICO/.test(j && j.error), 'tomar un ticket que ya tiene otro técnico: se rechaza y dice quién lo tiene', `(${s}) ${JSON.stringify(j)}`);
    [s] = await llamar('PUT', '/api/tickets/F6', admin, { tecnico: 'ADMIN PRUEBA' });
    ok(s === 200, 'reasignar desde «Gestionar» sigue permitido aunque tenga técnico', `(${s})`);
    [s] = await llamar('PUT', '/api/tickets/F5', admin, { tecnico: 'ADMIN PRUEBA', estatus: 'En Proceso', tomar: true });
    ok(s === 409, 'tomar un ticket cerrado: se rechaza', `(${s})`);
    await esperar(200);

    limpiar();
    [s] = await llamar('POST', '/api/tickets/masivo', admin, { folios: ['F3'], estatus: 'En Proceso' });
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', 'F3') && veces(sAdmin, 'ticketActualizado', 'F3'));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', 'F3') === 1 && veces(sAdmin, 'ticketActualizado', 'F3') === 1 && sOtra.recibidos.length === 0, 'socket: la edición masiva avisa a cada dueño y a soporte', detalle());

    limpiar();
    [s, j] = await llamar('POST', '/api/tickets/F3/copiar', admin, { copias: 1 });
    const folioCopia = j && j.folios && j.folios[0];
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', folioCopia) && veces(sAdmin, 'ticketActualizado', folioCopia));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', folioCopia) === 1 && veces(sAdmin, 'ticketActualizado', folioCopia) === 1 && sOtra.recibidos.length === 0, 'socket: la copia de un ticket avisa a su dueño y a soporte', detalle());

    limpiar();
    consultas.length = 0;
    const subida = await fetch(`http://127.0.0.1:${PUERTO}/api/tickets/F1/adjuntos`, { method: 'POST', headers: { Cookie: cliente, 'Content-Type': 'application/octet-stream', 'X-Nombre-Archivo': 'prueba.txt' }, body: Buffer.from('hola') });
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', 'F1') && veces(sAdmin, 'ticketActualizado', 'F1'));
    ok(subida.status === 200 && veces(sCliente, 'ticketActualizado', 'F1') === 1 && veces(sAdmin, 'ticketActualizado', 'F1') === 1 && sOtra.recibidos.length === 0, 'socket: un adjunto nuevo avisa al dueño y a soporte', detalle());
    const adjuntoSubido = consultas.find(c => /INSERT INTO ticket_adjuntos/.test(c.q));
    if (adjuntoSubido) fs.rmSync(path.join(process.env.UPLOADS_DIR, adjuntoSubido.params[2]), { force: true });

    limpiar();
    [s] = await llamar('DELETE', '/api/adjuntos/9', admin);
    await esperarAvisos(() => veces(sOtra, 'ticketActualizado', 'F2') && veces(sAdmin, 'ticketActualizado', 'F2'));
    ok(s === 200 && veces(sOtra, 'ticketActualizado', 'F2') === 1 && veces(sAdmin, 'ticketActualizado', 'F2') === 1 && sCliente.recibidos.length === 0, 'socket: borrar un adjunto avisa al dueño del folio y a soporte, no a otros', detalle());

    limpiar();
    [s] = await llamar('DELETE', '/api/tickets/F3', admin);
    await esperarAvisos(() => veces(sCliente, 'ticketActualizado', 'F3') && veces(sAdmin, 'ticketActualizado', 'F3'));
    ok(s === 200 && veces(sCliente, 'ticketActualizado', 'F3') === 1 && veces(sAdmin, 'ticketActualizado', 'F3') === 1 && sOtra.recibidos.length === 0, 'socket: eliminar un ticket avisa a quien lo creó y a soporte', detalle());

    limpiar();
    await llamar('POST', '/api/buzon', cliente, { mensaje: 'sugerencia', tipo: 'SUGERENCIA' });
    await esperarAvisos(() => veces(sAdmin, 'nuevoFeedbackBuzon') && veces(sCliente, 'nuevoFeedbackBuzon'));
    ok(veces(sAdmin, 'nuevoFeedbackBuzon') === 1 && veces(sCliente, 'nuevoFeedbackBuzon') === 1 && sOtra.recibidos.length === 0, 'socket: un comentario nuevo del buzón llega a soporte y a su autor, no a otros', detalle());

    limpiar();
    await llamar('PUT', '/api/buzon/1', admin, { estatus: 'REVISADO', respuesta_admin: 'gracias' });
    await esperarAvisos(() => veces(sOtra, 'buzonRespondido') && veces(sAdmin, 'buzonRespondido'));
    ok(veces(sOtra, 'buzonRespondido') === 1 && veces(sOtra, 'actualizacionBuzon') === 1 && veces(sAdmin, 'buzonRespondido') === 1, 'socket: la respuesta del buzón llega a su autor (sin importar mayúsculas del usuario) y a soporte', detalle());
    ok(sCliente.recibidos.length === 0, 'socket: la respuesta del buzón no llega a otros clientes', detalle());

    limpiar();
    await llamar('POST', '/api/actividades', admin, { titulo: 'Revisar switch', asignado_a: 'CLIENTE PRUEBA', items: [{ texto: 'paso' }] });
    await esperarAvisos(() => veces(sAdmin, 'actividadesCambio'));
    ok(veces(sAdmin, 'actividadesCambio') === 1 && sCliente.recibidos.length === 0 && sOtra.recibidos.length === 0, 'socket: las actividades solo llegan a soporte (un cliente no puede verlas aunque se le asignen)', detalle());

    // Un cliente no puede meterse a otras salas: las pone el servidor según la sesión y no atiende peticiones del navegador
    limpiar();
    for (const ev of ['join', 'unirse', 'unirseFolio', 'joinRoom', 'subscribe', 'suscribir']) {
      for (const sala of ['F2', 'folio:F2', 'persona:otra persona', 'usuario:otra.persona', 'soporte']) sCliente.emit(ev, sala);
    }
    await esperar(100);
    await llamar('POST', '/api/chat', admin, { folio: 'F2', texto: 'otro mensaje ajeno' });
    await llamar('POST', '/api/actividades', admin, { titulo: 'Otra', asignado_a: 'ADMIN PRUEBA', items: [{ texto: 'paso' }] });
    await esperarAvisos(() => veces(sOtra, 'nuevoMensajeChat', 'F2') && veces(sAdmin, 'actividadesCambio'));
    ok(sCliente.connected && sCliente.recibidos.length === 0, 'socket: un cliente no puede unirse a la sala de un folio ajeno ni a la de soporte', detalle());

    // Corte de red: el cliente se reconecta solo y el servidor le vuelve a asignar sus salas
    const idAntes = sCliente.id;
    const reconectado = new Promise(r => sCliente.once('connect', r));
    sCliente.io.engine.close();
    await Promise.race([reconectado, esperar(3000)]);
    ok(sCliente.connected && sCliente.id !== idAntes, 'socket: el cliente se reconecta con una conexión nueva', `${idAntes} -> ${sCliente.id}`);
    limpiar();
    await llamar('POST', '/api/chat', admin, { folio: 'F1', texto: 'tras reconectar' });
    await llamar('POST', '/api/chat', admin, { folio: 'F2', texto: 'ajeno tras reconectar' });
    await esperarAvisos(() => veces(sCliente, 'nuevoMensajeChat', 'F1') && veces(sOtra, 'nuevoMensajeChat', 'F2'));
    ok(veces(sCliente, 'nuevoMensajeChat', 'F1') === 1 && veces(sCliente, 'nuevoMensajeChat', 'F2') === 0, 'socket: tras reconectar sigue recibiendo lo suyo y nada ajeno', detalle());

    // Cambios de nivel o baja con la conexión abierta: se aplican al refrescar el estado de los usuarios
    const sTecnico = await abrirSocket(tecnicoSaliente);
    conectados.push(sTecnico);
    limpiar();
    await llamar('POST', '/api/chat', admin, { folio: 'F1', texto: 'aviso para soporte' });
    await esperarAvisos(() => veces(sTecnico, 'nuevoMensajeChat', 'F1'));
    ok(veces(sTecnico, 'nuevoMensajeChat', 'F1') === 1, 'socket: un administrador recibe los avisos de cualquier folio', JSON.stringify(sTecnico.recibidos));
    usuariosBd.find(u => u.id === 6).nivel = 'CLIENTE';
    [s] = await llamar('PUT', '/api/usuarios/6', admin, { nombre: 'TECNICO', paterno: 'SALIENTE', username: 'tecnico.saliente', estatus: 'ACTIVO', nivel: 'CLIENTE' });
    await esperar(200);
    limpiar();
    await llamar('POST', '/api/chat', admin, { folio: 'F1', texto: 'ya no es para soporte saliente' });
    await esperarAvisos(() => veces(sCliente, 'nuevoMensajeChat', 'F1'));
    ok(s === 200 && sTecnico.connected && sTecnico.recibidos.length === 0, 'socket: quien deja de ser administrador deja de recibir los avisos de soporte sin reconectar', JSON.stringify(sTecnico.recibidos));
    usuariosBd.find(u => u.id === 6).estatus = 'INACTIVO';
    const cerrado = new Promise(r => sTecnico.once('disconnect', r));
    await llamar('PUT', '/api/usuarios/6', admin, { nombre: 'TECNICO', paterno: 'SALIENTE', username: 'tecnico.saliente', estatus: 'INACTIVO', nivel: 'CLIENTE' });
    const motivo = await Promise.race([cerrado, esperar(2000).then(() => 'sigue conectado')]);
    const reintento = await abrirSocket(tecnicoSaliente).then(x => { x.close(); return 'se conectó'; }, () => 'rechazado');
    ok(motivo === 'io server disconnect' && reintento === 'rechazado', 'socket: un usuario dado de baja pierde su conexión en vivo y no puede volver a conectarse', `${motivo} / ${reintento}`);

    // Revisión final: en todas las pruebas anteriores, ningún cliente recibió avisos de soporte ni de folios ajenos
    const ajenos = (sock, propios) => sock.historial.filter(r => ['incidenteMasivo', 'urgenteFueraHorario', 'actividadesCambio', 'ticketNuevo'].includes(r.ev) || (r.d && r.d.folio && !propios.includes(r.d.folio)));
    const ajenosCliente = ajenos(sCliente, ['F1', 'F3', folioCliente, folioCentinela, folioCopia]);
    const ajenosOtra = ajenos(sOtra, ['F2', 'F3', 'F4']);
    ok(ajenosCliente.length === 0 && ajenosOtra.length === 0, 'socket: ningún cliente recibió avisos de soporte ni de folios ajenos en toda la prueba', JSON.stringify({ ajenosCliente, ajenosOtra }));
    conectados.forEach(x => x.close());

    // --- centro de ayuda, notas internas, reapertura, avisos y contraseña propia
    for (const [metodo, ruta] of [['GET', '/api/ayuda'], ['GET', '/api/notificaciones'], ['POST', '/api/tickets/F1/reabrir'], ['PUT', '/api/me/password']]) {
      [s] = await llamar(metodo, ruta, null, metodo === 'GET' ? undefined : {});
      ok(s === 401, `sin sesión: ${metodo} ${ruta} 401`, s);
    }
    for (const [metodo, ruta, cuerpo] of [['POST', '/api/ayuda', { titulo: 'Un artículo', contenido: 'Texto de prueba largo' }], ['PUT', '/api/ayuda/1', { titulo: 'Un artículo', contenido: 'Texto de prueba largo' }], ['DELETE', '/api/ayuda/1'], ['POST', '/api/tickets/F1/notas', { texto: 'hola' }], ['DELETE', '/api/tickets/F1/notas/1']]) {
      const antes = consultas.length;
      [s] = await llamar(metodo, ruta, cliente, cuerpo);
      ok(s === 403 && !consultas.slice(antes).some(c => /^(INSERT|UPDATE|DELETE)/i.test(c.q)), `un cliente no puede: ${metodo} ${ruta}`, s);
    }
    [s] = await llamar('POST', '/api/tickets/F2/reabrir', cliente, { motivo: 'quiero ver lo ajeno' });
    ok(s === 403 || s === 404, 'un cliente no reabre la solicitud de otra persona', s);
    [s] = await llamar('POST', '/api/tickets/F5/reabrir', cliente, { motivo: 'no' });
    ok(s === 400, 'reabrir pide contar qué sigue fallando', s);
    {
      const antes = consultas.length;
      await llamar('GET', '/api/notificaciones?username=otra.persona', cliente);
      await llamar('POST', '/api/notificaciones/leidas', cliente, { username: 'otra.persona', folio: 'F2' });
      const propias = consultas.slice(antes).filter(c => /notificaciones/.test(c.q));
      ok(propias.length >= 2 && propias.every(c => /username = \?/.test(c.q) && c.params.includes('c') && !c.params.includes('otra.persona')), 'los avisos son siempre los de la propia sesión', JSON.stringify(propias.map(c => c.params)));
    }

    // --- errores sin detalles internos
    const mal = await fetch(`http://127.0.0.1:${PUERTO}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cliente }, body: '{esto no es json' });
    const txtMal = await mal.text();
    ok(mal.status === 400 && /formato/.test(txtMal) && !/\bat \w|node_modules|server\.cjs/.test(txtMal), 'un JSON roto responde 400 sin mostrar el stack', `${mal.status} ${txtMal.slice(0, 80)}`);

    // --- límite de intentos por usuario (cada intento llega desde otra IP para saltar el límite por IP)
    let ultimo;
    for (let i = 0; i < 22; i++) {
      [ultimo, j] = await llamar('POST', '/api/login', null, { username: 'victima', password: 'mala' + i }, { 'X-Forwarded-For': `10.0.0.${i + 1}` });
    }
    ok(ultimo === 429 && j && /este usuario/.test(j.error || ''), 'tras muchos fallos el usuario se bloquea aunque cambien de IP', `${ultimo} ${j && j.error}`);
  } catch (e) { log('ERROR de prueba:', e.stack); fallas++; }
  log(fallas ? fallas + ' FALLAS' : 'TODO OK');
  process.exit(fallas ? 1 : 0);
}, 1500);
