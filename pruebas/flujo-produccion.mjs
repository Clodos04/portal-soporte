// Prueba de flujo completo contra un portal YA DESPLEGADO (API real). Crea un folio de prueba, lo atiende, lo cierra y lo borra.
// Uso (con cuentas de prueba, un cliente y un administrador; nunca con cuentas reales):
//   BASE=http://servidor U_CLI=usuario_cliente U_ADM=usuario_admin P=contrasena node pruebas/flujo-produccion.mjs
// Escribe y borra datos en esa base: úsalo solo donde se pueda. Borra al final lo que crea.
if (!process.env.BASE || !process.env.U_CLI || !process.env.U_ADM || !process.env.P) {
  console.error('Faltan variables: BASE, U_CLI, U_ADM y P. Ejemplo en el encabezado de este archivo.');
  process.exit(2);
}
const BASE = process.env.BASE.replace(/\/$/, '');
let ok = 0, mal = 0;
const check = (nombre, cond, extra = '') => { cond ? ok++ : mal++; console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}${extra ? ' -> ' + extra : ''}`); };

async function entrar(username, password) {
  const r = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
  const cookie = (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
  return { status: r.status, cookie };
}
const crear = (cookie) => async (ruta, opt = {}) => {
  const r = await fetch(`${BASE}${ruta}`, { ...opt, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(opt.headers || {}) }, body: opt.body ? JSON.stringify(opt.body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 150); }
  return { status: r.status, j };
};

const cli = await entrar(process.env.U_CLI, process.env.P);
const adm = await entrar(process.env.U_ADM, process.env.P);
check('login cliente', cli.status === 200 && !!cli.cookie);
check('login admin', adm.status === 200 && !!adm.cookie);
const C = crear(cli.cookie), A = crear(adm.cookie), N = crear('');
const NOMBRE_CLI = (await C('/api/me')).j.user.name, NOMBRE_ADM = (await A('/api/me')).j.user.name;

const hora = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City', hour12: false });
console.log('Hora de México:', hora);

const creados = { folios: [], buzon: [], actividades: [] };
try {
  // --- Sin sesión ---
  for (const ruta of ['/api/tickets', '/api/usuarios', '/api/asistente/config', '/api/kpis/tiempos', '/api/buzon']) {
    const r = await N(ruta); check(`sin sesión ${ruta} → 401`, r.status === 401, r.status);
  }
  // Intentos fallidos con usuario inexistente (no bloquea a las cuentas reales)
  const mal1 = await entrar('usuario_que_no_existe_xyz', 'mala');
  check('login con datos falsos → 401', mal1.status === 401, mal1.status);

  // --- Cliente crea su ticket (con intento de manipular campos) ---
  const nuevo = await C('/api/tickets', { method: 'POST', body: {
    campana: 'OPERACIONES', categoria: 'DISPOSITIVOS', subcategoria: 'DIADEMA', elemento: 'Ninguno', equipo: 'PRUEBA-AUTO-01',
    asunto: 'PRUEBA AUTOMATICA - borrar', descripcion: 'Ticket de prueba automatizada, se borra al terminar.',
    creador: 'OTRA PERSONA', estatus: 'Cerrado', colorEstatus: 'bg-red-600', tecnico: 'ALGUIEN', resolucion: 'x'
  } });
  check('cliente crea ticket', nuevo.status === 200 && !!nuevo.j.folio, JSON.stringify(nuevo.j).slice(0, 160));
  const folio = nuevo.j.folio;
  if (!folio) throw new Error('sin folio, se detiene');
  creados.folios.push(folio);
  console.log('Folio de prueba:', folio, nuevo.j.fueraDeHorario ? '(cerrado por fuera de horario)' : '');

  const lista = await C('/api/tickets');
  const mio = Array.isArray(lista.j) ? lista.j.find(t => t.folio === folio) : null;
  check('cliente ve su ticket', !!mio);
  check('el cliente solo ve sus tickets', Array.isArray(lista.j) && lista.j.every(t => t.creador === NOMBRE_CLI), `ve ${Array.isArray(lista.j) ? lista.j.length : '?'}`);
  if (mio) {
    check('creador forzado a la sesión', mio.creador === NOMBRE_CLI, mio.creador);
    if (!nuevo.j.fueraDeHorario) {
      check('estatus forzado a Abierto', mio.estatus === 'Abierto', mio.estatus);
      check('técnico forzado a Sin Asignar', mio.tecnico === 'Sin Asignar', mio.tecnico);
    }
  }

  // --- Chat ---
  const chat0 = await C(`/api/chat/${folio}`);
  check('cliente lee el chat de su folio', chat0.status === 200 && Array.isArray(chat0.j) && chat0.j.length >= 1, `${Array.isArray(chat0.j) ? chat0.j.length : '?'} mensajes`);
  if (Array.isArray(chat0.j) && chat0.j[0]) console.log('   Primer mensaje:', String(chat0.j[0].texto).replace(/\s+/g, ' ').slice(0, 160));
  const env = await C('/api/chat', { method: 'POST', body: { folio, remitente: 'SOPORTE FALSO', texto: 'no se escucha nada' } });
  check('cliente envía mensaje', env.status === 200, env.status);
  const chat1 = await C(`/api/chat/${folio}`);
  const suyo = Array.isArray(chat1.j) ? chat1.j.find(m => m.texto === 'no se escucha nada') : null;
  check('remitente sale de la sesión (no suplantable)', !!suyo && suyo.remitente === NOMBRE_CLI, suyo && suyo.remitente);
  const respSistema = Array.isArray(chat1.j) ? chat1.j.filter(m => m.remitente === 'Sistema') : [];
  check('el asistente respondió', respSistema.length >= 2 || nuevo.j.fueraDeHorario, `${respSistema.length} mensajes de Sistema`);
  if (respSistema.length) console.log('   Último del asistente:', String(respSistema[respSistema.length - 1].texto).replace(/\s+/g, ' ').slice(0, 200));

  // --- Aislamiento: cliente vs. ticket ajeno ---
  const todos = await A('/api/tickets');
  check('admin lista todos los tickets', todos.status === 200 && Array.isArray(todos.j) && todos.j.length > 1, `${Array.isArray(todos.j) ? todos.j.length : '?'}`);
  const ajeno = Array.isArray(todos.j) ? todos.j.find(t => t.creador !== NOMBRE_CLI) : null;
  if (ajeno) {
    const r1 = await C(`/api/chat/${ajeno.folio}`); check('cliente NO lee chat ajeno', r1.status === 403, r1.status);
    const r2 = await C('/api/chat', { method: 'POST', body: { folio: ajeno.folio, texto: 'hola' } }); check('cliente NO escribe en chat ajeno', r2.status === 403, r2.status);
    const r3 = await C(`/api/tickets/${ajeno.folio}/historial`); check('cliente NO ve historial ajeno', [403, 404].includes(r3.status), r3.status);
    const r4 = await C(`/api/tickets/${ajeno.folio}`, { method: 'PUT', body: { estatus: 'Cerrado' } }); check('cliente NO edita ticket ajeno', [403, 404].includes(r4.status), r4.status);
    const r5 = await C(`/api/tickets/${ajeno.folio}`, { method: 'DELETE' }); check('cliente NO borra ticket ajeno', r5.status === 403, r5.status);
  }

  // --- Rutas de administración con cliente ---
  for (const [m, ruta] of [['GET', '/api/asistente/config'], ['GET', '/api/asistente/metricas'], ['GET', '/api/kpis/tiempos'], ['POST', '/api/categorias/sincronizar'], ['DELETE', '/api/usuarios/1'], ['GET', '/api/asistente/consejos']]) {
    const r = await C(ruta, { method: m, body: m === 'POST' ? {} : undefined }); check(`cliente ${m} ${ruta} → 403`, r.status === 403, r.status);
  }
  const us = await C('/api/usuarios');
  check('cliente no recibe contraseñas en usuarios', !JSON.stringify(us.j).toLowerCase().includes('"password"'));
  const usA = await A('/api/usuarios');
  check('admin no recibe contraseñas en usuarios', !JSON.stringify(usA.j).toLowerCase().includes('"password"'));

  // --- Admin atiende el ticket ---
  const tom = await A(`/api/tickets/${folio}`, { method: 'PUT', body: { tecnico: NOMBRE_ADM, estatus: 'En Proceso', colorEstatus: 'bg-orange-500' } });
  check('admin toma el ticket (En Proceso)', tom.status === 200, JSON.stringify(tom.j).slice(0, 120));
  const msgA = await A('/api/chat', { method: 'POST', body: { folio, texto: 'Hola, soy soporte (prueba).' } });
  check('admin escribe en el chat', msgA.status === 200, msgA.status);
  const hist = await A(`/api/tickets/${folio}/historial`);
  check('historial registra cambios', hist.status === 200 && Array.isArray(hist.j) && hist.j.length >= 2, `${Array.isArray(hist.j) ? hist.j.length : '?'} registros`);
  const cerr = await A(`/api/tickets/${folio}`, { method: 'PUT', body: { estatus: 'Cerrado', colorEstatus: 'bg-red-500', resolucion: 'Prueba terminada' } });
  check('admin cierra el ticket', cerr.status === 200, JSON.stringify(cerr.j).slice(0, 120));

  // --- Encuesta del cliente ---
  const enc = await C('/api/encuestas', { method: 'POST', body: { folio, calificacion: 5, comentarios: 'Prueba automatizada' } });
  check('cliente califica el ticket cerrado', enc.status === 200, `${enc.status} ${JSON.stringify(enc.j).slice(0, 120)}`);
  const enc2 = await C('/api/encuestas', { method: 'POST', body: { folio, calificacion: 4 } });
  check('no se puede calificar dos veces', enc2.status === 409 || enc2.status === 400, enc2.status);

  // --- Asistente (admin) ---
  for (const ruta of ['/api/asistente/config', '/api/asistente/metricas?dias=30', '/api/asistente/urgentes', '/api/asistente/incidentes', '/api/asistente/consejos', '/api/asistente/sin-coincidencia?dias=30', '/api/kpis/tiempos', '/api/encuestas/reporte', '/api/actividades', '/api/buzon']) {
    const r = await A(ruta); check(`admin GET ${ruta}`, r.status === 200, r.status);
  }
  const cfg = await A('/api/asistente/config');
  console.log('   Config del asistente:', JSON.stringify(cfg.j).slice(0, 260));
  const sim = await A('/api/asistente/simular', { method: 'POST', body: { categoria: 'DISPOSITIVOS', subcategoria: 'DIADEMA', respuestas: ['no se escucha'] } });
  check('simulador del asistente responde', sim.status === 200, `${sim.status} ${JSON.stringify(sim.j).slice(0, 100)}`);

  // --- Buzón ---
  const bz = await C('/api/buzon', { method: 'POST', body: { campana: 'OPERACIONES', tipo: 'SUGERENCIA', mensaje: 'PRUEBA AUTOMATICA - borrar' } });
  check('cliente envía al buzón', bz.status === 200 && bz.j.success, bz.status);
  if (bz.j && bz.j.id) creados.buzon.push(bz.j.id);
  const bzC = await C('/api/buzon');
  check('cliente solo ve su buzón', Array.isArray(bzC.j) && bzC.j.every(x => String(x.username).toLowerCase() === process.env.U_CLI.toLowerCase()), `${Array.isArray(bzC.j) ? bzC.j.length : '?'}`);
  const bzR = await C(`/api/buzon/${bz.j.id}`, { method: 'PUT', body: { estatus: 'APLICADO' } });
  check('cliente NO responde el buzón', bzR.status === 403, bzR.status);
  const bzA = await A(`/api/buzon/${bz.j.id}`, { method: 'PUT', body: { estatus: 'REVISADO', respuesta_admin: 'Gracias (prueba)' } });
  check('admin responde el buzón', bzA.status === 200, bzA.status);

  // --- Actividades ---
  const ac = await A('/api/actividades', { method: 'POST', body: { titulo: 'PRUEBA AUTOMATICA - borrar', asignado_a: NOMBRE_ADM, items: [{ id: null, texto: 'Paso de prueba' }] } });
  check('admin crea actividad', ac.status === 200 && !!ac.j.id, `${ac.status} ${JSON.stringify(ac.j).slice(0, 100)}`);
  if (ac.j && ac.j.id) creados.actividades.push(ac.j.id);
} catch (e) {
  mal++; console.log('FALLA interrumpido:', e.message);
} finally {
  // --- Limpieza ---
  for (const f of creados.folios) { const r = await A(`/api/tickets/${f}`, { method: 'DELETE' }); console.log(`limpieza ticket ${f}:`, r.status); }
  for (const id of creados.buzon) { const r = await A(`/api/buzon/${id}`, { method: 'DELETE' }); console.log(`limpieza buzón ${id}:`, r.status); }
  for (const id of creados.actividades) { const r = await A(`/api/actividades/${id}`, { method: 'DELETE' }); console.log(`limpieza actividad ${id}:`, r.status); }
  for (const f of creados.folios) {
    const r = await A('/api/tickets'); const sigue = Array.isArray(r.j) && r.j.some(t => t.folio === f);
    check(`ticket ${f} ya no existe`, !sigue);
    const c = await A(`/api/chat/${f}`); check(`chat de ${f} borrado`, Array.isArray(c.j) ? c.j.length === 0 : true, c.status);
  }
  console.log(`\nResultado: ${ok} OK, ${mal} FALLA`);
}
