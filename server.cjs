require('dotenv').config();
const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

// Importamos las respuestas automáticas y lógica de Centinela / Chat
const {
  obtenerMensajeCentinela,
  armarResolucionCentinela,
  obtenerFlujoPreguntas,
  evaluarSiguienteRespuestaChat,
  estaFueraDeHorario,
  ventanaFueraDeHorario,
  mensajeFueraDeHorario,
  resolucionFueraDeHorario,
  agregarAvisoEspera,
  umbralEspera: umbralEsperaActual,
  obtenerConfigAsistente,
  motivoSinAtencion,
  esUrgente,
  mensajeUrgenteFueraDeHorario,
  aplicarConfigAsistente,
  agregarNota,
  avisoFolioDuplicado,
  CONSEJOS_BASE,
  consejoParaTicket,
  sinAcentos
} = require('./respuestasChat.cjs');

// ============================================================================
// CONFIGURACIÓN DE SEGURIDAD (variables de entorno, ver .env.example)
// ============================================================================
const requeridas = ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'CENTINELA_HOST', 'CENTINELA_USER', 'CENTINELA_PASSWORD', 'CENTINELA_DB'];
const faltantes = requeridas.filter(k => !process.env[k]);
if (faltantes.length > 0) {
  console.error(`Faltan variables de entorno obligatorias: ${faltantes.join(', ')}. Revisa .env.example`);
  process.exit(1);
}

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  JWT_SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('⚠️  JWT_SECRET no definido: se generó uno temporal (las sesiones se cierran al reiniciar el servidor).');
}
const COOKIE_NAME = 'cti_sesion';
const SESSION_HORAS = Number(process.env.SESSION_HORAS) || 12;
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.COOKIE_SECURE === 'true',
  maxAge: SESSION_HORAS * 60 * 60 * 1000
};
// Orígenes externos permitidos (el portal se sirve desde el mismo origen, por lo que normalmente queda vacío)
const ORIGENES_PERMITIDOS = (process.env.CORS_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);

const app = express();
// Las rutas distinguen mayúsculas: sin esto, /API/usuarios llegaba al mismo handler que /api/usuarios pero saltaba las reglas de permisos
app.set('case sensitive routing', true);
// El portal corre detrás de Traefik (Easypanel): sin esto todos los usuarios comparten la IP del proxy
// y los límites de intentos (login, clave de SLA) bloquearían a todos a la vez.
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ORIGENES_PERMITIDOS.length > 0 ? ORIGENES_PERMITIDOS : false,
    methods: ["GET", "POST", "PUT", "DELETE"],
    credentials: true
  }
});

// Un error de la base se anota en el log y al navegador le llega un texto entendible, sin detalles internos.
const errorServidor = (res, err, extra = {}) => {
  console.error(`Error en ${res.req ? `${res.req.method} ${res.req.path}` : 'el servidor'}:`, (err && err.message) || err);
  return res.status(500).json({ error: 'El servidor tuvo un problema. Inténtalo de nuevo en un momento.', ...extra });
};

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false, hsts: false }));
app.use(compression()); // el portal y las listas viajan comprimidos (cerca de la cuarta parte del tamaño)
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(cors({ origin: ORIGENES_PERMITIDOS.length > 0 ? ORIGENES_PERMITIDOS : false, credentials: true }));

// ESTO HACE QUE LA CARPETA PUBLIC SEA ACCESIBLE PÚBLICAMENTE (Soluciona el audio 404)
app.use(express.static(path.join(__dirname, 'public')));

// `timezone: 'Z'`: las fechas se guardan ya en hora de México y deben leerse tal cual están escritas.
// Sin esto se recorrían 6 horas si el servidor corre en un equipo que no está en UTC (el contenedor de hoy sí lo está).
// 1. Conexión principal para Tickets y lógica general (sav) – pool con reconexión automática
const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT || 3306,
  waitForConnections: true,
  connectionLimit: 10,
  enableKeepAlive: true,
  timezone: 'Z'
});

// 2. Conexión dedicada para Centinela (usar un usuario de SOLO LECTURA, no root)
const dbCentinela = mysql.createPool({
  host: process.env.CENTINELA_HOST,
  user: process.env.CENTINELA_USER,
  password: process.env.CENTINELA_PASSWORD,
  database: process.env.CENTINELA_DB,
  port: process.env.CENTINELA_PORT || 3306,
  waitForConnections: true,
  connectionLimit: 5,
  enableKeepAlive: true,
  timezone: 'Z'
});

db.getConnection((err, conn) => {
  if (conn) conn.release();
  if (err) {
    console.error('Error BD Tickets:', err);
  } else {
    console.log('Conectado a BD Tickets (sav)');
    // Crear automáticamente la tabla buzon_sugerencias si no existe
    const sqlTablaBuzon = `
      CREATE TABLE IF NOT EXISTS buzon_sugerencias (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario VARCHAR(150) NOT NULL,
        username VARCHAR(100) DEFAULT '',
        campana VARCHAR(100) DEFAULT 'General',
        tipo VARCHAR(50) DEFAULT 'SUGERENCIA',
        mensaje TEXT NOT NULL,
        estatus VARCHAR(50) DEFAULT 'PENDIENTE',
        respuesta_admin TEXT,
        fecha_creacion DATETIME
      )
    `;
    db.query(sqlTablaBuzon, (errTabla) => {
      if (errTabla) console.error('Error al crear/verificar tabla buzon_sugerencias:', errTabla);
      else console.log('Tabla buzon_sugerencias verificada correctamente en BD sav');
    });
    // Actividades: listas de tareas (checklist) asignadas a técnicos
    db.query(`
      CREATE TABLE IF NOT EXISTS actividades (
        id INT AUTO_INCREMENT PRIMARY KEY,
        titulo VARCHAR(200) NOT NULL,
        descripcion TEXT,
        asignado_a VARCHAR(150) NOT NULL,
        creado_por VARCHAR(150) NOT NULL,
        fecha_limite DATE NULL,
        items LONGTEXT,
        fecha_creacion DATETIME,
        fecha_completada DATETIME NULL
      )
    `, (errAct) => {
      if (errAct) console.error('Error al crear/verificar tabla actividades:', errAct);
    });
  }
});

dbCentinela.getConnection((err, conn) => {
  if (conn) conn.release();
  if (err) console.error('Error BD Centinela:', err);
  else console.log('Conectado a Servidor Centinela (Base de datos: Centinela)');
});

// ============================================================================
// AUTENTICACIÓN Y AUTORIZACIÓN (JWT en cookie httpOnly)
// ============================================================================
// Huella de la contraseña guardada: viaja en la sesión y deja de coincidir en cuanto la contraseña cambia.
// Es un HMAC recortado: con ella no se puede obtener ni la contraseña ni su hash.
const huellaPassword = (guardada) => crypto.createHmac('sha256', JWT_SECRET).update(String(guardada || '')).digest('hex').slice(0, 16);

const emitirSesion = (res, usuario) => {
  const huella = huellaPassword(usuario.passwordGuardada);
  estadoUsuarios.set(Number(usuario.id), { id: usuario.id, activo: true, admin: usuario.nivelNormalizado === 'ADMINISTRADOR', huella, username: usuario.username, nombre: usuario.nombreCompleto });
  const token = jwt.sign(
    { id: usuario.id, username: usuario.username, nivel: usuario.nivelNormalizado, nombre: usuario.nombreCompleto, huella },
    JWT_SECRET,
    { expiresIn: `${SESSION_HORAS}h` }
  );
  res.cookie(COOKIE_NAME, token, COOKIE_OPTS);
};

const leerSesion = (token) => {
  try { return jwt.verify(token, JWT_SECRET); } catch (e) { return null; }
};

// Estado vigente de cada usuario: quien se da de baja, se elimina o cambia de nivel lo pierde en menos de un minuto,
// sin esperar a que venza su sesión. Si la base de datos no responde se usa lo que dice la sesión.
const estadoUsuarios = new Map();
let estadoUsuariosListo = false;
let ultimoRefrescoUsuarios = 0;
let inicioRefrescoUsuarios = 0;
const refrescarEstadoUsuarios = () => {
  const inicio = Date.now();
  db.query('SELECT id, estatus, nivel, password, username, nombre, paterno FROM usuarios', (err, filas) => {
    if (err || !Array.isArray(filas) || filas.length === 0) return;
    estadoUsuarios.clear();
    filas.forEach(u => estadoUsuarios.set(Number(u.id), {
      id: u.id, activo: String(u.estatus || '').toUpperCase() === 'ACTIVO', admin: String(u.nivel || '').toUpperCase().includes('ADMIN'),
      huella: huellaPassword(u.password), username: u.username, nombre: `${u.nombre || ''} ${u.paterno || ''}`.trim()
    }));
    inicioRefrescoUsuarios = inicio;
    estadoUsuariosListo = true;
    ultimoRefrescoUsuarios = Date.now();
    revisarSalasConectadas(); // los avisos en vivo siguen el mismo estado que la API
  });
};
setInterval(refrescarEstadoUsuarios, 60 * 1000).unref();
setTimeout(refrescarEstadoUsuarios, 2000).unref();
const sesionVigente = (sesion) => {
  if (!sesion || !estadoUsuariosListo) return sesion;
  const e = estadoUsuarios.get(Number(sesion.id));
  if (!e) return (sesion.iat * 1000 < ultimoRefrescoUsuarios) ? null : sesion; // eliminado después de iniciar sesión
  if (!e.activo) return null;
  // La contraseña cambió después de iniciar esta sesión: hay que entrar con la nueva. Una sesión recién emitida
  // (posterior a la última lectura de usuarios) no se descarta. Las sesiones anteriores a esta versión no traen huella.
  if (sesion.huella && e.huella && sesion.huella !== e.huella && (sesion.iat + 1) * 1000 <= inicioRefrescoUsuarios) return null;
  // El nombre y el usuario vigentes: si soporte los corrige, la sesión abierta sigue viendo sus solicitudes
  return { ...sesion, nivel: e.admin ? 'ADMINISTRADOR' : 'CLIENTE', nombre: e.nombre || sesion.nombre, username: e.username || sesion.username };
};
// Persona activa a partir de su nombre completo (los tickets guardan nombres, no usuarios)
const usuarioPorNombre = (nombre) => {
  const buscado = claveNombre(nombre);
  if (!buscado) return null;
  return [...estadoUsuarios.values()].find(u => u.activo && claveNombre(u.nombre) === buscado) || null;
};

// Intentos fallidos por nombre de usuario (además del límite por IP): frena a quien prueba contraseñas desde varias IP
const intentosPorUsuario = new Map();
const VENTANA_LOGIN_MS = 15 * 60 * 1000;
const MAX_INTENTOS_USUARIO = 20;
const usuarioBloqueado = (usuario) => {
  const k = String(usuario).toLowerCase();
  const r = intentosPorUsuario.get(k);
  if (!r) return false;
  if (Date.now() - r.desde > VENTANA_LOGIN_MS) { intentosPorUsuario.delete(k); return false; }
  return r.n >= MAX_INTENTOS_USUARIO;
};
const registrarFalloLogin = (usuario, ip) => {
  const k = String(usuario).toLowerCase();
  if (intentosPorUsuario.size > 5000) intentosPorUsuario.clear();
  const r = intentosPorUsuario.get(k);
  if (!r || Date.now() - r.desde > VENTANA_LOGIN_MS) intentosPorUsuario.set(k, { n: 1, desde: Date.now() });
  else r.n += 1;
  console.warn(`Intento de acceso fallido: usuario "${String(usuario).slice(0, 40)}" desde ${ip}`);
};

const requireAuth = (req, res, next) => {
  const sesion = sesionVigente(leerSesion(req.cookies && req.cookies[COOKIE_NAME]));
  if (!sesion) return res.status(401).json({ error: 'Sesión no válida o expirada. Inicia sesión de nuevo.' });
  req.sesion = sesion;
  next();
};

const requireAdmin = (req, res, next) => {
  requireAuth(req, res, () => {
    if (req.sesion.nivel !== 'ADMINISTRADOR') return res.status(403).json({ error: 'No tienes permisos para esta acción.' });
    next();
  });
};

// Definición compartida con scripts/migrar-passwords.cjs (mismo patrón de hash y mismo costo de bcrypt)
const { esHashBcrypt, hashPassword } = require('./passwords.cjs');
const cuentas = require('./servidor/cuenta.cjs');

// Nunca exponer la contraseña al cliente
const sanitizarUsuario = (u) => {
  const { password, ...resto } = u;
  return resto;
};

const parseJsonSeguro = (v) => {
  if (typeof v !== 'string') return v || [];
  try { return JSON.parse(v || '[]'); } catch (e) { return []; }
};

// Evita "mass assignment": solo se escriben columnas que realmente existen en la tabla (y nunca `id`)
const columnasTabla = {};
const leerColumnas = (tabla, listo = () => {}) => {
  db.query(`SHOW COLUMNS FROM ${tabla}`, (err, cols) => {
    if (err) return console.error(`No se pudieron leer columnas de ${tabla}:`, err.message);
    columnasTabla[tabla] = new Set(cols.map(c => c.Field));
    listo();
  });
};
const tieneColumna = (tabla, columna) => !!columnasTabla[tabla] && columnasTabla[tabla].has(columna);
// Columnas que agregan las versiones nuevas. Solo se crean las que falten; nunca se borra ni se cambia una existente.
// Si el usuario de la base no tiene permiso, el portal sigue funcionando sin ellas.
const COLUMNAS_NUEVAS = [
  ['prioridad', 'VARCHAR(20) NULL'],
  ['fecha_asignacion', 'DATETIME NULL'],
  ['fecha_reapertura', 'DATETIME NULL'],
  ['reaperturas', 'INT NOT NULL DEFAULT 0']
];
leerColumnas('encuestas');
leerColumnas('tickets', () => {
  const faltan = COLUMNAS_NUEVAS.filter(([columna]) => !tieneColumna('tickets', columna));
  if (faltan.length === 0) return;
  db.query(`ALTER TABLE tickets ${faltan.map(([columna, tipo]) => `ADD COLUMN ${columna} ${tipo}`).join(', ')}`, (err) => {
    if (err) return console.error('No se pudieron agregar columnas a tickets:', err.message);
    console.log(`Columnas agregadas a tickets: ${faltan.map(([columna]) => columna).join(', ')}`);
    leerColumnas('tickets');
  });
});
// Tickets cerrados antes de existir fecha_cierre: se toma su última modificación (solo rellena los vacíos).
setTimeout(() => {
  if (tieneColumna('tickets', 'fecha_cierre')) {
    db.query("UPDATE tickets SET fecha_cierre = updated_at WHERE LOWER(estatus) LIKE '%cerrado%' AND fecha_cierre IS NULL AND updated_at IS NOT NULL", (err) => {
      if (err) console.error('No se pudo rellenar fecha_cierre:', err.message);
    });
  }
}, 5000);
// Índices que aceleran las consultas más frecuentes (lista de tickets, cola sin técnico, folio duplicado y chat).
// Se crean una sola vez y se omite cualquier columna que no exista; un fallo aquí nunca detiene el servidor.
const INDICES_RECOMENDADOS = [
  ['tickets', 'idx_tickets_created', ['created_at']],
  ['tickets', 'idx_tickets_estatus', ['estatus']],
  ['tickets', 'idx_tickets_creador_equipo', ['creador', 'equipo', 'subcategoria']],
  ['tickets', 'idx_tickets_campana_cat', ['campana', 'categoria']],
  ['mensajes_chat', 'idx_mensajes_folio', ['folio']]
];
const asegurarIndices = () => {
  INDICES_RECOMENDADOS.forEach(([tabla, nombre, columnas]) => {
    db.query('SELECT COLUMN_NAME AS c, DATA_TYPE AS t, CHARACTER_MAXIMUM_LENGTH AS l FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?', [tabla], (err, cols) => {
      if (err || !Array.isArray(cols) || !cols.length) return;
      const porNombre = {};
      cols.forEach(c => { porNombre[c.c] = c; });
      if (!columnas.every(c => porNombre[c])) return;
      db.query('SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?', [tabla, nombre], (e2, r2) => {
        if (e2 || !r2 || !r2[0] || Number(r2[0].n) > 0) return;
        // Los campos de texto largo necesitan un largo de prefijo
        const lista = columnas.map(c => {
          const info = porNombre[c];
          return /text|blob/i.test(info.t) ? `\`${c}\`(60)` : (info.l && info.l > 100 ? `\`${c}\`(100)` : `\`${c}\``);
        }).join(', ');
        db.query(`CREATE INDEX ${nombre} ON ${tabla} (${lista})`, (e3) => {
          if (e3) console.error(`No se pudo crear el índice ${nombre}:`, e3.message);
          else console.log(`Índice ${nombre} creado en ${tabla}`);
        });
      });
    });
  });
};
setTimeout(asegurarIndices, 8000);
const filtrarColumnas = (tabla, datos) => {
  const permitidas = columnasTabla[tabla];
  if (!permitidas) return datos;
  const limpio = {};
  Object.keys(datos).forEach(k => { if (k !== 'id' && permitidas.has(k)) limpio[k] = datos[k]; });
  return limpio;
};

// ============================================================================
// AUDITORÍA DE TICKETS: quién cambió qué y cuándo
// ============================================================================
db.query(`
  CREATE TABLE IF NOT EXISTS auditoria_tickets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(30) NOT NULL,
    usuario VARCHAR(150) NOT NULL,
    accion VARCHAR(40) NOT NULL,
    campo VARCHAR(60) DEFAULT NULL,
    valor_anterior TEXT,
    valor_nuevo TEXT,
    fecha DATETIME NOT NULL,
    INDEX idx_auditoria_folio (folio),
    INDEX idx_auditoria_fecha (fecha)
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla auditoria_tickets:', err.message); });

const CAMPOS_AUDITADOS = ['estatus', 'tecnico', 'grupo', 'categoria', 'subcategoria', 'elemento', 'equipo', 'resolucion', 'asunto', 'prioridad'];

const registrarAuditoria = (folio, usuario, accion, cambios = [{}]) => {
  const fecha = obtenerFechaMySQL();
  const filas = cambios.map(c => [String(folio), usuario || 'Sistema', accion, c.campo || null,
    c.anterior === undefined || c.anterior === null ? null : String(c.anterior).slice(0, 2000),
    c.nuevo === undefined || c.nuevo === null ? null : String(c.nuevo).slice(0, 2000), fecha]);
  if (filas.length === 0) return;
  db.query('INSERT INTO auditoria_tickets (folio, usuario, accion, campo, valor_anterior, valor_nuevo, fecha) VALUES ?', [filas], (err) => {
    if (err) console.error('No se pudo registrar auditoría:', err.message);
  });
};

const nombreActor = (req) => (req.sesion && (req.sesion.nombre || req.sesion.username)) || 'Sistema';

// ============================================================================
// AVISOS EN VIVO (Socket.io): cada aviso llega solo a quien le corresponde
// ============================================================================
// El servidor pone cada conexión en sus salas a partir de la sesión; el navegador no puede elegirlas ni pedir otras.
//   'soporte'             administradores: reciben todos los avisos.
//   'usuario:<username>'  la persona por su usuario: avisos de su buzón (buzon_sugerencias.username).
//   'persona:<nombre>'    la persona por su nombre completo: avisos de sus tickets. Es el mismo criterio con el que
//                         autorizarFolio y la lista de tickets deciden de quién es un folio (tickets.creador), así que
//                         el aviso de un folio llega exactamente a quien puede abrirlo.
// Al reconectar, la conexión nueva vuelve a pasar por aquí y recupera sus salas. Cada vez que se refresca el estado
// de los usuarios se revisan: quien deja de ser administrador sale de 'soporte' y quien es dado de baja se desconecta.

// Normalización con la que se decide de quién es un ticket (lista de tickets, autorizarFolio y encuesta). La sala
// 'persona:' usa la misma, así que quién puede abrir un folio y quién recibe sus avisos no pueden separarse.
const claveNombre = (v) => String(v || '').trim().toLowerCase();
const salaUsuario = (username) => (claveNombre(username) ? `usuario:${claveNombre(username)}` : null);
const salaPersona = (nombre) => (claveNombre(nombre) ? `persona:${claveNombre(nombre)}` : null);

// Emite a soporte y a las salas indicadas (las vacías se ignoran; quien está en varias lo recibe una sola vez)
const emitirA = (salas, evento, datos) => {
  const destino = io.to([...new Set(['soporte', ...salas.filter(Boolean)])]);
  if (datos === undefined) destino.emit(evento);
  else destino.emit(evento, datos);
};

// Aviso de un ticket (cambio o mensaje de chat): a soporte y a quien lo creó. `creadores` son los nombres que ya
// conoce la ruta; si no los conoce (undefined), se busca el creador en la base.
const avisarTicket = (evento, folio, creadores) => {
  if (creadores !== undefined) {
    emitirA(creadores.map(salaPersona), evento, { folio });
    return;
  }
  db.query('SELECT creador FROM tickets WHERE folio = ? LIMIT 1', [String(folio || '')], (err, filas) => {
    emitirA(!err && filas && filas[0] ? [salaPersona(filas[0].creador)] : [], evento, { folio });
  });
};

// Aviso del buzón: a soporte y a quien escribió el comentario (por su usuario)
const avisarBuzon = (evento, username, datos) => emitirA([salaUsuario(username)], evento, datos);

// Conexiones en tiempo real: requieren sesión válida. La cookie se lee con el mismo cookie-parser que la API.
const leerCookiesSocket = cookieParser();
io.use((socket, next) => {
  leerCookiesSocket(socket.request, null, () => {
    const token = socket.request.cookies && socket.request.cookies[COOKIE_NAME];
    const sesion = sesionVigente(leerSesion(token));
    if (!sesion) return next(new Error('No autorizado'));
    socket.data.sesion = sesion;
    socket.data.token = token;
    socket.join([sesion.nivel === 'ADMINISTRADOR' ? 'soporte' : null, salaUsuario(sesion.username), salaPersona(sesion.nombre)].filter(Boolean));
    next();
  });
});

// Revisa las conexiones abiertas con el estado vigente de cada usuario (se llama cada vez que se refresca)
const revisarSalasConectadas = () => {
  try {
    for (const socket of [...io.of('/').sockets.values()]) {
      const sesion = sesionVigente(leerSesion(socket.data.token));
      if (!sesion) { socket.disconnect(true); continue; }
      socket.data.sesion = sesion;
      if (sesion.nivel === 'ADMINISTRADOR') socket.join('soporte');
      else socket.leave('soporte');
      // Si cambió su nombre o su usuario, pasa a las salas nuevas
      const propias = [salaUsuario(sesion.username), salaPersona(sesion.nombre)].filter(Boolean);
      [...socket.rooms].filter(sala => /^(usuario|persona):/.test(sala) && !propias.includes(sala)).forEach(sala => socket.leave(sala));
      propias.forEach(sala => socket.join(sala));
    }
  } catch (e) { console.error('No se pudieron revisar las conexiones en vivo:', e.message); }
};

io.on('connection', (socket) => {
  console.log(`🔌 Cliente conectado en tiempo real: ${socket.id}`);

  socket.on('disconnect', () => {
    console.log(`🔌 Cliente desconectado: ${socket.id}`);
  });
});

// ============================================================================
// FUNCIONES DE FECHA Y HORA EXACTA DE MÉXICO
// ============================================================================
const obtenerFechaHoraMexico = () => {
  const ahora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Mexico_City' }));
  const yyyy = ahora.getFullYear();
  const mm = String(ahora.getMonth() + 1).padStart(2, '0');
  const dd = String(ahora.getDate()).padStart(2, '0');
  const hh = String(ahora.getHours()).padStart(2, '0');
  const min = String(ahora.getMinutes()).padStart(2, '0');
  const ss = String(ahora.getSeconds()).padStart(2, '0');
  return {
    fechaSolo: `${yyyy}-${mm}-${dd}`,
    diaSemana: ahora.getDay(),
    fechaHora: `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`,
    horaCorta: `${hh}:${min}`,
    prefijoFolio: `${dd}${mm}${String(yyyy).slice(-2)}`
  };
};

const obtenerFechaMySQL = () => obtenerFechaHoraMexico().fechaHora;

// Login (Soportando solo CLIENTE y ADMINISTRADOR)
const limitadorLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos fallidos. Espera 15 minutos e inténtalo de nuevo.' }
});

// Cambiar la propia contraseña pide la actual: también se limita para que nadie la adivine en una sesión ajena
const limitadorPassword = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 8, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => `cuenta-${req.sesion.id}`,
  message: { error: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.' }
});

const handleLogin = (req, res) => {
  const username = String((req.body && req.body.username) || '');
  const password = String((req.body && req.body.password) || '');
  if (!username || !password) return res.status(400).json({ error: 'Usuario y contraseña son obligatorios.' });
  if (usuarioBloqueado(username)) return res.status(429).json({ error: 'Demasiados intentos fallidos para este usuario. Espera 15 minutos e inténtalo de nuevo.' });

  db.query('SELECT * FROM usuarios WHERE username = ? AND estatus = "ACTIVO" LIMIT 1', [username], (err, results) => {
    if (err) return res.status(500).json({ error: 'Error en el servidor' });
    if (results.length === 0) { registrarFalloLogin(username, req.ip); return res.status(401).json({ error: 'Credenciales incorrectas o usuario inactivo.' }); }
    const usuario = results[0];

    // Compatibilidad: si la contraseña aún está en texto plano, se valida y se migra a bcrypt automáticamente.
    if (!cuentas.coincidePassword(password, usuario.password)) { registrarFalloLogin(username, req.ip); return res.status(401).json({ error: 'Credenciales incorrectas o usuario inactivo.' }); }
    intentosPorUsuario.delete(username.toLowerCase());

    if (esHashBcrypt(usuario.password)) return responderLogin(res, usuario, usuario.password);
    const hash = hashPassword(password);
    db.query('UPDATE usuarios SET password = ? WHERE id = ?', [hash, usuario.id], (errMig) => {
      if (errMig) console.error('No se pudo migrar la contraseña a bcrypt:', errMig.message);
      responderLogin(res, usuario, errMig ? usuario.password : hash);
    });
  });
};

const responderLogin = (res, usuario, passwordGuardada) => {
    const nivelUpper = (usuario.nivel || '').toUpperCase();
    const rolNormalizado = nivelUpper.includes('ADMIN') ? 'support' : 'client';
    emitirSesion(res, {
      id: usuario.id,
      username: usuario.username,
      nivelNormalizado: nivelUpper.includes('ADMIN') ? 'ADMINISTRADOR' : 'CLIENTE',
      nombreCompleto: `${usuario.nombre || ''} ${usuario.paterno || ''}`.trim(),
      passwordGuardada
    });

    res.json({
      success: true,
      user: {
        id: usuario.id,
        name: `${usuario.nombre || ''} ${usuario.paterno || ''}`.trim(),
        role: rolNormalizado,
        username: usuario.username,
        nivel: nivelUpper.includes('ADMIN') ? 'ADMINISTRADOR' : 'CLIENTE',
        gruposAsignados: usuario.gruposAsignados,
        campana: usuario.campana || 'General',
        nombre: usuario.nombre || '',
        paterno: usuario.paterno || '',
        materno: usuario.materno || ''
      }
    });
};
app.post(['/api/login', '/login'], limitadorLogin, handleLogin);

app.post(['/api/logout', '/logout'], (req, res) => {
  res.clearCookie(COOKIE_NAME, { ...COOKIE_OPTS, maxAge: undefined });
  res.json({ success: true });
});

// A partir de aquí TODA la API requiere sesión. Las rutas de escritura sensibles piden además rol ADMINISTRADOR.
const rutasAdminEscritura = [
  { metodo: 'POST', ruta: /^\/(api\/)?tickets\/masivo\/?$/ },
  { metodo: 'POST', ruta: /^\/(api\/)?tickets\/[^/]+\/copiar\/?$/ },
  { metodo: 'DELETE', ruta: /^\/(api\/)?tickets\/[^/]+\/?$/ },
  { metodo: 'PUT', ruta: /^\/(api\/)?tickets\/[^/]+\/?$/ },
  { metodo: 'POST', ruta: /^\/(api\/)?usuarios\/?$/ },
  { metodo: 'PUT', ruta: /^\/(api\/)?usuarios\/[^/]+\/?$/ },
  { metodo: 'DELETE', ruta: /^\/(api\/)?usuarios\/[^/]+\/?$/ },
  { metodo: 'POST', ruta: /^\/(api\/)?grupos\/?$/ },
  { metodo: 'DELETE', ruta: /^\/(api\/)?grupos\/[^/]+\/?$/ },
  { metodo: 'POST', ruta: /^\/(api\/)?categorias\/sincronizar\/?$/ },
  { metodo: 'PUT', ruta: /^\/(CTI\/)?(api\/)?buzon\/[^/]+\/?$/ },
  { metodo: 'DELETE', ruta: /^\/(CTI\/)?(api\/)?buzon\/[^/]+\/?$/ },
  { metodo: 'GET', ruta: /^\/(api\/)?tickets\/[^/]+\/historial\/?$/ },
  { metodo: 'GET', ruta: /^\/(api\/)?kpis\/tiempos\/?$/ },
  // Actividades: solo soporte (los clientes no ven ni la lista)
  { metodo: 'GET', ruta: /^\/(api\/)?actividades(\/.*)?$/ },
  { metodo: 'POST', ruta: /^\/(api\/)?actividades(\/.*)?$/ },
  { metodo: 'PUT', ruta: /^\/(api\/)?actividades(\/.*)?$/ },
  { metodo: 'DELETE', ruta: /^\/(api\/)?actividades(\/.*)?$/ }
];
app.use((req, res, next) => {
  // Se compara siempre en minúsculas (y con una sola barra), por si una ruta llegara escrita de otra forma
  const ruta = req.path.toLowerCase().replace(/\/{2,}/g, '/');
  const esApi = ruta.startsWith('/api/') || ruta.startsWith('/cti/api/') ||
    /^\/(tickets|usuarios|grupos|categorias|subcategorias|elementos|campanas|centinela|chat|encuestas|kpis|buzon|actividades|asistente)(\/|$)/.test(ruta);
  if (!esApi || ruta === '/api/login' || ruta === '/login' || ruta === '/api/logout' || ruta === '/logout' || ruta === '/api/me' || ruta === '/me' || ruta === '/api/health') return next();
  const requiereAdmin = rutasAdminEscritura.some(r => r.metodo === req.method && r.ruta.test(ruta));
  return (requiereAdmin ? requireAdmin : requireAuth)(req, res, next);
});

// Estado de salud para monitoreo (UptimeRobot, Uptime Kuma, Easypanel…). Sin sesión y sin datos sensibles:
// solo dice si el portal y sus bases de datos responden. Devuelve 503 si la BD principal falla.
const limitadorSalud = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
const probarBD = (pool) => new Promise((resolve) => {
  const limite = setTimeout(() => resolve(false), 3000);
  pool.query('SELECT 1', (err) => { clearTimeout(limite); resolve(!err); });
});
app.get('/api/health', limitadorSalud, async (req, res) => {
  const [principal, centinela] = await Promise.all([probarBD(db), probarBD(dbCentinela)]);
  const estado = principal ? (centinela ? 'ok' : 'degradado') : 'caido';
  res.status(principal ? 200 : 503).json({
    estado,
    baseDatos: principal ? 'ok' : 'error',
    centinela: centinela ? 'ok' : 'error',
    tiempoActivoSegundos: Math.round(process.uptime())
  });
});

// Sesión actual (permite restaurar la sesión al recargar la página)
// Sin sesión responde 200 con user:null (así el navegador no registra un error 401 al abrir el login)
app.get(['/api/me', '/me'], (req, res) => {
  const s = sesionVigente(leerSesion(req.cookies && req.cookies[COOKIE_NAME]));
  if (!s) return res.json({ user: null });
  db.query('SELECT * FROM usuarios WHERE id = ? AND estatus = "ACTIVO" LIMIT 1', [s.id], (err, results) => {
    if (err) return res.status(500).json({ error: 'Error en el servidor' });
    if (results.length === 0) return res.json({ user: null });
    const u = results[0];
    const esAdmin = (u.nivel || '').toUpperCase().includes('ADMIN');
    res.json({ user: {
      id: u.id, username: u.username, name: `${u.nombre || ''} ${u.paterno || ''}`.trim(),
      role: esAdmin ? 'support' : 'client', nivel: esAdmin ? 'ADMINISTRADOR' : 'CLIENTE',
      campana: u.campana || 'General', nombre: u.nombre || '', paterno: u.paterno || '', materno: u.materno || '',
      gruposAsignados: parseJsonSeguro(u.gruposAsignados)
    } });
  });
});

// Tickets (CRUD)
app.get(['/api/tickets', '/tickets'], (req, res) => {
  // Un cliente solo recibe los tickets que él creó; el administrador recibe todos
  const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
  const miNombre = claveNombre(req.sesion && req.sesion.nombre);
  const soloMios = esAdminSesion ? '' : 'LOWER(TRIM(creador)) = ?'; // el filtro de formatear() queda como segunda revisión
  const paramsMios = esAdminSesion ? [] : [miNombre];
  const formatear = (results) => results
    .filter(t => esAdminSesion || (miNombre && claveNombre(t.creador) === miNombre))
    .map(t => ({ ...t, notas: esAdminSesion ? parseJsonSeguro(t.notas) : [] })); // las notas internas son solo de soporte

  // Carga reciente: /api/tickets?reciente=90 devuelve TODOS los tickets activos más los cerrados en los últimos
  // N días (1–3650). La cabecera X-Total-Count trae el total de la tabla para avisar que hay historial sin cargar.
  if (req.query.reciente !== undefined) {
    const dias = Math.min(Math.max(parseInt(req.query.reciente, 10) || 90, 1), 3650);
    const momentoCierre = tieneColumna('tickets', 'fecha_cierre')
      ? 'COALESCE(fecha_cierre, updated_at, created_at)' : 'COALESCE(updated_at, created_at)';
    // Importante: NO devolver el resultado de db.query (Express 5 lo trataría como promesa y mysql2 lanza un error)
    db.query(`SELECT COUNT(*) AS total FROM tickets ${soloMios && `WHERE ${soloMios}`}`, paramsMios, (errCount, cnt) => {
      if (errCount) return errorServidor(res, errCount);
      db.query(`SELECT * FROM tickets WHERE ${soloMios && `${soloMios} AND `}(LOWER(estatus) NOT LIKE '%cerrado%' OR ${momentoCierre} >= DATE_SUB(NOW(), INTERVAL ? DAY)) ORDER BY id DESC`, [...paramsMios, dias], (err, results) => {
        if (err) return errorServidor(res, err);
        res.set('X-Total-Count', String(cnt[0].total));
        res.json(formatear(results));
      });
    });
    return;
  }

  // Paginación opcional: /api/tickets?limit=50&page=1&estatus=activos|cerrados&q=texto
  // Sin "limit" se devuelve la lista completa (compatibilidad con el portal actual).
  if (req.query.limit !== undefined) {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const condiciones = soloMios ? [soloMios] : [];
    const params = [...paramsMios];
    if (req.query.estatus === 'cerrados') condiciones.push("LOWER(estatus) LIKE '%cerrado%'");
    if (req.query.estatus === 'activos') condiciones.push("LOWER(estatus) NOT LIKE '%cerrado%'");
    const q = String(req.query.q || '').trim();
    if (q) {
      condiciones.push('(folio LIKE ? OR asunto LIKE ? OR creador LIKE ? OR equipo LIKE ? OR tecnico LIKE ? OR categoria LIKE ?)');
      for (let i = 0; i < 6; i++) params.push(`%${q}%`);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    db.query(`SELECT COUNT(*) AS total FROM tickets ${where}`, params, (errCount, cnt) => {
      if (errCount) return errorServidor(res, errCount);
      db.query(`SELECT * FROM tickets ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit], (err, results) => {
        if (err) return errorServidor(res, err);
        res.set('X-Total-Count', String(cnt[0].total));
        res.json(formatear(results));
      });
    });
    return;
  }

  db.query(`SELECT * FROM tickets ${soloMios && `WHERE ${soloMios} `}ORDER BY id DESC`, paramsMios, (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(formatear(results));
  });
});

app.get(['/api/tickets/contar-hoy', '/tickets/contar-hoy'], (req, res) => {
  const { fechaSolo, prefijoFolio } = obtenerFechaHoraMexico();
  const query = "SELECT COUNT(*) as total FROM tickets WHERE DATE(fecha) = ?";
  db.query(query, [fechaSolo], (err, results) => {
    if (err) return errorServidor(res, err);
    res.json({ totalHoy: results[0].total, fechaHoy: fechaSolo, prefijoFolio });
  });
});

const continuarInsercionTicket = (ticketData, res, actor = 'Sistema', opcionesCreacion = {}) => {
  const sesion = res.req.sesion;
  const { fechaSolo, fechaHora, horaCorta, diaSemana } = obtenerFechaHoraMexico();
  const anioMesActual = fechaSolo.slice(0, 7);
  const catUpper = (ticketData.categoria || '').toUpperCase();
  const esDispositivo = catUpper.includes('DISPOSITIVO') || catUpper.includes('HARDWARE');

  // Fuera de horario (por defecto 22:00 a 08:00, hora de México) el ticket de un cliente nace cerrado
  const ventana = ventanaFueraDeHorario();
  const aplicaHorario = !opcionesCreacion.esAdmin && ticketData.tipo_solicitud !== 'CENTINELA';
  const motivoHorario = aplicaHorario ? motivoSinAtencion(parseInt(horaCorta.slice(0, 2), 10), ventana, { dow: diaSemana, iso: fechaSolo }) : null;
  // Urgente: lo marcado en Ajustes o una falla masiva (varios reportes iguales en pocos minutos) no se cierra
  const urgenteConfigurado = !!motivoHorario && esUrgente(ticketData);

  const guardarTicketYPrimerMensaje = (folioPrevio = null, entorno = {}) => {
    const abiertosSinTecnico = entorno.sinTecnico || 0;
    const masivo = !!motivoHorario && !!entorno.masivo;
    const urgente = urgenteConfigurado || masivo;
    const fueraDeHorario = !!motivoHorario && !urgente;
    const flujo = obtenerFlujoPreguntas(ticketData, folioPrevio, { consejos: consejosCache });
    let primerMensaje;
    if (fueraDeHorario) primerMensaje = mensajeFueraDeHorario(ticketData.folio, ventana, motivoHorario);
    else {
      primerMensaje = agregarNota(agregarAvisoEspera(flujo[0], abiertosSinTecnico), entorno.duplicado ? avisoFolioDuplicado(entorno.duplicado) : '');
      if (urgente) primerMensaje = agregarNota(primerMensaje, mensajeUrgenteFueraDeHorario(ventana, masivo));
    }
    if (fueraDeHorario) {
      ticketData.estatus = 'Cerrado';
      ticketData.colorEstatus = 'bg-red-600';
      ticketData.resolucion = resolucionFueraDeHorario(ventana, motivoHorario);
      ticketData.fecha_cierre = fechaHora;
    }

    for (let key in ticketData) {
      if (typeof ticketData[key] === 'object' && ticketData[key] !== null) {
        ticketData[key] = JSON.stringify(ticketData[key]);
      }
    }
    ticketData.fecha = fechaSolo;
    ticketData.created_at = fechaHora;
    if (hayTecnico(ticketData.tecnico)) ticketData.fecha_asignacion = fechaHora;

    db.query('INSERT INTO tickets SET ?', filtrarColumnas('tickets', ticketData), (err, result) => {
      if (err) return errorServidor(res, err);
      db.query('INSERT INTO mensajes_chat (folio, remitente, texto, hora) VALUES (?, ?, ?, ?)', [ticketData.folio, 'Sistema', primerMensaje, horaCorta], () => {
        avisarTicket('ticketActualizado', ticketData.folio, [ticketData.creador]);
        if (!fueraDeHorario) { alCrearTicketAsistente(ticketData); anunciarTicketNuevo(ticketData); avisos.cambioTicket({ ...ticketData, tecnico: '' }, { tecnico: ticketData.tecnico }, sesion); }
        else registrarAuditoria(ticketData.folio, 'Sistema', 'CIERRE_AUTOMATICO', [{ campo: 'estatus', anterior: 'Abierto', nuevo: 'Cerrado (fuera de horario)' }]);
        if (urgente) {
          registrarAuditoria(ticketData.folio, 'Sistema', 'URGENTE_FUERA_HORARIO', [{ campo: 'motivo', anterior: null, nuevo: masivo ? 'falla masiva' : 'categoría urgente' }]);
          io.to('soporte').emit('urgenteFueraHorario', { folio: ticketData.folio });
        }
        registrarAuditoria(ticketData.folio, actor, 'CREADO', [{ campo: 'asunto', anterior: null, nuevo: ticketData.asunto || ticketData.subcategoria || '' }]);
        res.json({ message: 'Ticket creado exitosamente', id: result.insertId, folio: ticketData.folio, fecha: fechaSolo, folioPrevio, fueraDeHorario });
      });
    });
  };

  if (esDispositivo && ticketData.equipo && ticketData.equipo !== 'Ninguno' && ticketData.subcategoria) {
    const queryPrevio = `
      SELECT folio FROM tickets 
      WHERE equipo = ? 
      AND subcategoria = ? 
      AND fecha LIKE ? 
      ORDER BY id ASC LIMIT 1
    `;
    db.query(queryPrevio, [ticketData.equipo, ticketData.subcategoria, `${anioMesActual}%`], (errPrev, resPrev) => {
      const folioAnterior = (!errPrev && resPrev && resPrev.length > 0) ? resPrev[0].folio : null;
      datosDeEntorno(ticketData, (e) => guardarTicketYPrimerMensaje(folioAnterior, e));
    });
  } else {
    datosDeEntorno(ticketData, (e) => guardarTicketYPrimerMensaje(null, e));
  }
};

// Cuántas solicitudes abiertas siguen sin técnico (para avisar si hay mucha espera)
const contarSinTecnico = (cb) => {
  db.query("SELECT COUNT(*) AS n FROM tickets WHERE LOWER(estatus) NOT LIKE '%cerrado%' AND (tecnico IS NULL OR tecnico = '' OR tecnico = 'Sin Asignar')", (err, filas) => {
    cb(!err && filas && filas[0] ? Number(filas[0].n) || 0 : 0);
  });
};

// Datos del entorno para el primer mensaje: cola de espera y si la misma persona ya tiene ese mismo reporte abierto
// ¿Ya hay varios reportes iguales (misma campaña y categoría) en los últimos minutos, estén abiertos o cerrados por horario?
const hayFallaMasiva = (ticketData, cb) => {
  if (!ticketData.campana || !ticketData.categoria) return cb(false);
  db.query("SELECT COUNT(*) AS n FROM tickets WHERE campana = ? AND categoria = ? AND created_at >= ? AND COALESCE(tipo_solicitud, '') <> 'CENTINELA'",
    [ticketData.campana, ticketData.categoria, haceMinutos(INCIDENTE_MINUTOS)], (err, f) => {
      cb(!err && f && f[0] ? Number(f[0].n) >= INCIDENTE_MINIMO - 1 : false);
    });
};

const datosDeEntorno = (ticketData, cb) => {
  contarSinTecnico((sinTecnico) => hayFallaMasiva(ticketData, (masivo) => {
    const equipo = String(ticketData.equipo || '').trim();
    if (!ticketData.creador || !equipo || equipo === 'Ninguno' || !ticketData.subcategoria) return cb({ sinTecnico, duplicado: null, masivo });
    db.query("SELECT folio FROM tickets WHERE creador = ? AND equipo = ? AND subcategoria = ? AND LOWER(estatus) NOT LIKE '%cerrado%' AND folio <> ? ORDER BY id DESC LIMIT 1",
      [ticketData.creador, equipo, ticketData.subcategoria, String(ticketData.folio || '')], (err, filas) => {
        cb({ sinTecnico, duplicado: !err && filas && filas[0] ? filas[0].folio : null, masivo });
      });
  }));
};

// Siguiente folio DDMMYYNN. Entre leer la base y guardar el ticket pasan unos milisegundos: si dos personas crean
// una solicitud a la vez, las dos leerían el mismo último número. Por eso el servidor recuerda el último que entregó hoy.
let ultimoFolioEntregado = { prefijo: '', numero: 0 };
const siguienteFolio = (foliosDeHoy, prefijo) => {
  let numero = foliosDeHoy.length;
  foliosDeHoy.forEach(r => {
    const folio = String(r.folio || '');
    if (!folio.startsWith(prefijo) || folio.length < 8) return;
    const n = parseInt(folio.slice(6), 10);
    if (!isNaN(n) && n > numero) numero = n;
  });
  if (ultimoFolioEntregado.prefijo === prefijo) numero = Math.max(numero, ultimoFolioEntregado.numero);
  ultimoFolioEntregado = { prefijo, numero: numero + 1 };
  return `${prefijo}${String(numero + 1).padStart(2, '0')}`; // Ej: 16102601
};

// Folios que ya se usaron hoy, incluidos los de tickets eliminados: si se reutilizara un folio, el ticket nuevo
// heredaría el historial de cambios del anterior.
const foliosDeHoy = (fechaSolo, prefijo, cb) => {
  db.query('SELECT folio FROM tickets WHERE DATE(fecha) = ? OR folio LIKE ?', [fechaSolo, `${prefijo}%`], (err, filas) => {
    if (err) return cb(err);
    db.query('SELECT DISTINCT folio FROM auditoria_tickets WHERE folio LIKE ?', [`${prefijo}%`], (errAud, usados) => {
      const folios = new Set(filas.map(r => String(r.folio)));
      if (!errAud && Array.isArray(usados)) usados.forEach(r => folios.add(String(r.folio)));
      cb(null, [...folios].map(folio => ({ folio })));
    });
  });
};

// ---- Prioridad: sale del elemento elegido en el catálogo; soporte la puede cambiar en cada ticket ----
const PRIORIDADES = ['BAJA', 'MEDIA', 'ALTA', 'URGENTE'];
let prioridadesCatalogo = new Map(); // "categoria|subcategoria|elemento" -> prioridad
const claveCatalogo = (...partes) => partes.map(p => sinAcentos(String(p || '')).trim().toUpperCase()).join('|');
const cargarPrioridades = () => {
  db.query('SELECT nombre, subcategorias FROM categorias', (err, filas) => {
    if (err || !Array.isArray(filas)) return;
    const mapa = new Map();
    filas.forEach(cat => parseJsonSeguro(cat.subcategorias).forEach(sub => {
      if (!sub || !Array.isArray(sub.elementos)) return;
      sub.elementos.forEach(el => { if (el && PRIORIDADES.includes(el.prioridad)) mapa.set(claveCatalogo(cat.nombre, sub.nombre, el.nombre), el.prioridad); });
    }));
    prioridadesCatalogo = mapa;
  });
};
cargarPrioridades();
const prioridadInicial = (t) => {
  if (PRIORIDADES.includes(t.prioridad)) return t.prioridad;
  if (esUrgente(t)) return 'URGENTE';
  return prioridadesCatalogo.get(claveCatalogo(t.categoria, t.subcategoria, t.elemento)) || 'MEDIA';
};

// Lo que decide el servidor y nunca se acepta del navegador
const CAMPOS_DEL_SERVIDOR = ['fecha_cierre', 'fecha_asignacion', 'fecha_reapertura', 'reaperturas'];
const estaCerrado = (estatus) => String(estatus || '').toLowerCase().includes('cerrado');
const hayTecnico = (tecnico) => !['', 'sin asignar', 'pendiente', 'ninguno'].includes(claveNombre(tecnico));

/** Fechas que cambian junto con el estado o el técnico de un ticket. */
const fechasPorCambio = (anterior, cambios, ahora) => {
  const fechas = {};
  if (!anterior) return fechas;
  const eraCerrado = estaCerrado(anterior.estatus);
  if (cambios.estatus !== undefined) {
    // El SLA se mide hasta el cierre: se fija al cerrar y se limpia al reabrir. Editar un ticket ya cerrado no lo mueve.
    if (!estaCerrado(cambios.estatus)) {
      fechas.fecha_cierre = null;
      if (eraCerrado) Object.assign(fechas, { fecha_reapertura: ahora, reaperturas: (Number(anterior.reaperturas) || 0) + 1 });
    } else if (!eraCerrado) fechas.fecha_cierre = ahora;
    else if (!anterior.fecha_cierre) fechas.fecha_cierre = anterior.updated_at; // cerrado antes de existir esta columna
  }
  // Primera atención: la primera vez que alguien lo toma
  const loToman = (cambios.tecnico !== undefined && hayTecnico(cambios.tecnico)) || /proceso/i.test(cambios.estatus || '');
  if (loToman && !anterior.fecha_asignacion && !hayTecnico(anterior.tecnico) && !eraCerrado) fechas.fecha_asignacion = ahora;
  return fechas;
};

// Aviso en vivo a soporte: llegó una solicitud (o alguien reabrió la suya)
const anunciarTicketNuevo = (t, reabierto = false) => io.to('soporte').emit('ticketNuevo', {
  folio: t.folio, asunto: t.asunto || t.subcategoria || '', creador: t.creador || '', campana: t.campana || '', prioridad: t.prioridad || '', tecnico: hayTecnico(t.tecnico) ? t.tecnico : '', reabierto
});

// Lo único que un cliente decide al crear su solicitud; cualquier otro campo que mande se ignora.
const CAMPOS_CLIENTE_TICKET = ['asunto', 'descripcion', 'campana', 'equipo', 'nivel', 'modo', 'categoria', 'subcategoria', 'elemento', 'tipo_solicitud'];
const datosDeCliente = (cuerpo) => {
  const datos = {};
  CAMPOS_CLIENTE_TICKET.forEach(k => { if (cuerpo[k] !== undefined) datos[k] = cuerpo[k]; });
  const esCentinela = cuerpo.tipo_solicitud === 'CENTINELA';
  return { ...datos, tipo_solicitud: esCentinela ? 'CENTINELA' : 'REPORTE', grupo: esCentinela ? 'CENTINELA' : 'Soporte Técnico' };
};

app.post(['/api/tickets', '/tickets'], (req, res) => {
  const ticketData = req.sesion.nivel === 'ADMINISTRADOR' ? { ...req.body } : datosDeCliente(req.body || {});
  delete ticketData.archivos;
  delete ticketData.yaGuardadoEnBD;
  CAMPOS_DEL_SERVIDOR.forEach(k => delete ticketData[k]);
  ticketData.prioridad = prioridadInicial(ticketData);
  // Un cliente siempre crea un ticket abierto, sin técnico y a su propio nombre; solo soporte decide eso
  if (!(req.sesion && req.sesion.nivel === 'ADMINISTRADOR')) {
    ticketData.estatus = 'Abierto';
    ticketData.colorEstatus = 'bg-green-500';
    ticketData.tecnico = 'Sin Asignar';
    ticketData.resolucion = '';
    if (req.sesion && req.sesion.nombre) ticketData.creador = req.sesion.nombre;
  }

  const { fechaSolo, fechaHora, horaCorta, prefijoFolio } = obtenerFechaHoraMexico();

  // Los folios de hoy, para dar el siguiente DDMMYYNN sin repetir
  foliosDeHoy(fechaSolo, prefijoFolio, (errCount, rowsHoy) => {
    if (errCount) return errorServidor(res, errCount);

    // Forzamos siempre el formato DDMMYYNN generado por el servidor
    ticketData.folio = siguienteFolio(rowsHoy, prefijoFolio);

    if (ticketData.tipo_solicitud === 'CENTINELA' && ticketData.equipo && ticketData.subcategoria) {
      const anioMesActual = fechaSolo.slice(0, 7);

      const queryMesActual = `
        SELECT * FROM tickets 
        WHERE equipo = ? 
        AND subcategoria = ? 
        AND fecha LIKE ?
        ORDER BY (tipo_solicitud = 'CENTINELA') DESC, id ASC LIMIT 1
      `;

      db.query(queryMesActual, [ticketData.equipo, ticketData.subcategoria, `${anioMesActual}%`], (err, results) => {
        if (err) return errorServidor(res, err);
        
        const esSubsecuente = results.length > 0;
        const folioAnterior = esSubsecuente ? results[0].folio : null;
        const resolucionAnterior = esSubsecuente ? String(results[0].resolucion || '').trim() : '';

        for (let key in ticketData) {
          if (typeof ticketData[key] === 'object' && ticketData[key] !== null) {
            ticketData[key] = JSON.stringify(ticketData[key]);
          }
        }
        ticketData.fecha = fechaSolo;
        ticketData.created_at = fechaHora;

        db.query('INSERT INTO tickets SET ?', filtrarColumnas('tickets', ticketData), (err, result) => {
          if (err) return errorServidor(res, err);

          const nuevoFolio = ticketData.folio;
          const textoMensaje = obtenerMensajeCentinela(nuevoFolio, esSubsecuente, folioAnterior, resolucionAnterior);

          if (esSubsecuente) {
            const horaMexActual = obtenerFechaMySQL();
            // Se cierra con la solución que se dio en el primer folio de esa falla
            const resolucionCierre = armarResolucionCentinela(folioAnterior, resolucionAnterior);
            db.query("UPDATE tickets SET estatus = 'Cerrado', colorEstatus = 'bg-red-600', resolucion = ?, updated_at = ?, fecha_cierre = ? WHERE folio = ?", [resolucionCierre, horaMexActual, horaMexActual, nuevoFolio], (errCierre) => {
              // Si la columna fecha_cierre aún no existe (migración pendiente), se cierra igual sin ella
              if (errCierre) db.query("UPDATE tickets SET estatus = 'Cerrado', colorEstatus = 'bg-red-600', resolucion = ?, updated_at = ? WHERE folio = ?", [resolucionCierre, horaMexActual, nuevoFolio]);
            });
            registrarAuditoria(nuevoFolio, 'Sistema', 'CIERRE_AUTOMATICO', [{ campo: 'estatus', anterior: 'Abierto', nuevo: 'Cerrado (reporte subsecuente del mes)' }]);
          }

          db.query('INSERT INTO mensajes_chat (folio, remitente, texto, hora) VALUES (?, ?, ?, ?)', [nuevoFolio, 'Sistema', textoMensaje, horaCorta], (errChat) => {
            if (errChat) console.error("Error al registrar mensaje en chat:", errChat);
            avisarTicket('ticketActualizado', nuevoFolio, [ticketData.creador]);
            if (!esSubsecuente) anunciarTicketNuevo(ticketData);
            registrarAuditoria(nuevoFolio, nombreActor(req), 'CREADO', [{ campo: 'asunto', anterior: null, nuevo: ticketData.asunto || ticketData.subcategoria || '' }]);
            res.json({ message: 'Ticket creado exitosamente', id: result.insertId, folio: nuevoFolio, esSubsecuente, fecha: fechaSolo });
          });
        });
      });
    } else {
      continuarInsercionTicket(ticketData, res, nombreActor(req), { esAdmin: !!(req.sesion && req.sesion.nivel === 'ADMINISTRADOR') });
    }
  });
});

app.put(['/api/tickets/:folio', '/tickets/:folio'], (req, res) => {
  const ticketData = { ...req.body };
  delete ticketData.folio;
  delete ticketData.archivos;
  delete ticketData.yaGuardadoEnBD;
  delete ticketData.notas; // tienen su propia ruta: así dos técnicos pueden escribir a la vez sin borrarse
  CAMPOS_DEL_SERVIDOR.forEach(k => delete ticketData[k]);
  if (ticketData.prioridad !== undefined && !PRIORIDADES.includes(ticketData.prioridad)) return res.status(400).json({ error: 'Esa prioridad no existe.' });
  // «Tomar ticket»: solo vale si nadie más lo tomó antes (dos técnicos pueden darle clic casi al mismo tiempo)
  const tomar = ticketData.tomar === true;
  delete ticketData.tomar;
  for (let key in ticketData) {
    if (typeof ticketData[key] === 'object' && ticketData[key] !== null) {
      ticketData[key] = JSON.stringify(ticketData[key]);
    }
  }
  ticketData.updated_at = obtenerFechaMySQL();
  const actor = nombreActor(req);

  // Se lee el ticket antes de actualizarlo para poder registrar qué campos cambiaron
  db.query('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [req.params.folio], (errPrev, prev) => {
    const anterior = (!errPrev && prev && prev.length > 0) ? prev[0] : null;

    if (tomar && anterior) {
      const duenio = claveNombre(anterior.tecnico);
      if (String(anterior.estatus || '').toLowerCase().includes('cerrado')) return res.status(409).json({ error: `El ticket #${req.params.folio} ya está cerrado.` });
      if (duenio && duenio !== 'sin asignar' && duenio !== claveNombre(ticketData.tecnico)) {
        return res.status(409).json({ error: `El ticket #${req.params.folio} ya lo tomó ${String(anterior.tecnico).trim()}.` });
      }
    }

    Object.assign(ticketData, fechasPorCambio(anterior, ticketData, ticketData.updated_at));

    const libre = tomar ? " AND (tecnico IS NULL OR TRIM(tecnico) IN ('', 'Sin Asignar') OR tecnico = ?)" : '';
    db.query(`UPDATE tickets SET ? WHERE folio = ?${libre}`, [filtrarColumnas('tickets', ticketData), req.params.folio, ...(tomar ? [ticketData.tecnico] : [])], (err, result) => {
      if (err) return errorServidor(res, err);
      if (tomar && anterior && result.affectedRows === 0) return res.status(409).json({ error: `Otro técnico acaba de tomar el ticket #${req.params.folio}.` });
      if (result.affectedRows === 0) return res.status(404).json({ error: 'No se encontró el ticket.' });

      if (anterior) {
        const cambios = CAMPOS_AUDITADOS
          .filter(c => ticketData[c] !== undefined && String(ticketData[c] ?? '') !== String(anterior[c] ?? ''))
          .map(c => ({ campo: c, anterior: anterior[c], nuevo: ticketData[c] }));
        const accion = cambios.some(c => c.campo === 'estatus') ? 'CAMBIO_ESTATUS'
          : cambios.some(c => c.campo === 'tecnico') ? 'ASIGNACION' : 'EDICION';
        registrarAuditoria(req.params.folio, actor, accion, cambios);
      }

      // Si soporte cambió el creador, se avisa a quien lo tenía y a quien lo recibe
      avisarTicket('ticketActualizado', req.params.folio, anterior ? [anterior.creador, ticketData.creador] : undefined);
      avisos.cambioTicket(anterior, ticketData, req.sesion);
      res.json({ message: 'Ticket actualizado correctamente' });
    });
  });
});

// ---------------------------------------------------------------------------
// Acciones sobre varios tickets (solo ADMINISTRADOR, ver reglas globales)
// ---------------------------------------------------------------------------
const consulta = (sql, params = []) => new Promise((resolve, reject) => {
  db.query(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
});

// Módulos aparte (carpeta servidor/)
const avisos = require('./servidor/notificaciones.cjs')({ app, consulta, io, salaUsuario, usuarioPorNombre, fechaActual: obtenerFechaMySQL, errorServidor });
require('./servidor/ayuda.cjs')({ app, consulta, requireAdmin, fechaActual: obtenerFechaMySQL, nombreActor, errorServidor });

// ---- Notas internas: solo soporte las ve. Se guardan en fila para que dos notas a la vez no se borren entre sí ----
let turnoNotas = Promise.resolve();
const cambiarNotas = (folio, cambio) => {
  const tarea = turnoNotas.then(async () => {
    const [t] = await consulta('SELECT notas FROM tickets WHERE folio = ? LIMIT 1', [folio]);
    if (!t) return null;
    const actuales = parseJsonSeguro(t.notas);
    const nuevas = cambio(Array.isArray(actuales) ? actuales : []);
    await consulta('UPDATE tickets SET notas = ? WHERE folio = ?', [JSON.stringify(nuevas), folio]);
    return nuevas;
  });
  turnoNotas = tarea.catch(() => {});
  return tarea;
};
app.post(['/api/tickets/:folio/notas', '/tickets/:folio/notas'], requireAdmin, async (req, res) => {
  const texto = String((req.body && req.body.texto) || '').trim().slice(0, 2000);
  if (!texto) return res.status(400).json({ error: 'Escribe la nota antes de guardarla.' });
  try {
    const nota = { id: crypto.randomBytes(6).toString('hex'), texto, autor: nombreActor(req), fecha: obtenerFechaMySQL() };
    const notas = await cambiarNotas(req.params.folio, (lista) => [...lista, nota].slice(-200));
    if (!notas) return res.status(404).json({ error: 'No se encontró el ticket.' });
    io.to('soporte').emit('ticketActualizado', { folio: req.params.folio });
    res.json({ notas });
  } catch (err) { errorServidor(res, err); }
});
app.delete(['/api/tickets/:folio/notas/:id', '/tickets/:folio/notas/:id'], requireAdmin, async (req, res) => {
  let ajena = false;
  try {
    const notas = await cambiarNotas(req.params.folio, (lista) => lista.filter(n => {
      if (!n || String(n.id) !== req.params.id) return true;
      ajena = claveNombre(n.autor) !== claveNombre(nombreActor(req));
      return ajena;
    }));
    if (!notas) return res.status(404).json({ error: 'No se encontró el ticket.' });
    if (ajena) return res.status(403).json({ error: 'Solo quien escribió la nota puede borrarla.' });
    io.to('soporte').emit('ticketActualizado', { folio: req.params.folio });
    res.json({ notas });
  } catch (err) { errorServidor(res, err); }
});

// ---- Reabrir: quien reportó (o soporte) la vuelve a abrir si la falla sigue, durante unos días después del cierre ----
const DIAS_PARA_REABRIR = parseInt(process.env.DIAS_PARA_REABRIR, 10) || 7;
app.post(['/api/tickets/:folio/reabrir', '/tickets/:folio/reabrir'], (req, res, next) => {
  autorizarFolio(req, res, req.params.folio, next);
}, async (req, res) => {
  const motivo = String((req.body && req.body.motivo) || '').trim().slice(0, 1000);
  if (motivo.length < 5) return res.status(400).json({ error: 'Cuenta qué sigue fallando para que el técnico pueda ayudarte.' });
  const { folio } = req.params;
  const esAdminSesion = req.sesion.nivel === 'ADMINISTRADOR';
  try {
    const [t] = await consulta('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [folio]);
    if (!t) return res.status(404).json({ error: 'No se encontró la solicitud.' });
    if (!estaCerrado(t.estatus)) return res.status(409).json({ error: 'Esta solicitud ya está abierta.' });
    if (!esAdminSesion) {
      if (t.tipo_solicitud === 'CENTINELA') return res.status(409).json({ error: 'Los reportes de piezas dañadas no se reabren: crea uno nuevo.' });
      const [{ dias }] = await consulta('SELECT TIMESTAMPDIFF(DAY, COALESCE(?, ?), ?) AS dias', [t.fecha_cierre || null, t.updated_at || t.created_at || null, obtenerFechaMySQL()]);
      if (Number(dias) >= DIAS_PARA_REABRIR) return res.status(409).json({ error: `Solo se puede reabrir durante los ${DIAS_PARA_REABRIR} días siguientes al cierre. Crea una solicitud nueva.` });
      const { fechaSolo, horaCorta, diaSemana } = obtenerFechaHoraMexico();
      if (motivoSinAtencion(parseInt(horaCorta.slice(0, 2), 10), ventanaFueraDeHorario(), { dow: diaSemana, iso: fechaSolo }) && !esUrgente(t)) {
        return res.status(409).json({ error: 'Soporte no está atendiendo en este momento. Vuelve a intentarlo dentro del horario de atención.' });
      }
    }
    // Regresa con el mismo técnico si sigue activo; si no, a la fila de espera
    const tecnico = hayTecnico(t.tecnico) && usuarioPorNombre(t.tecnico) ? t.tecnico : 'Sin Asignar';
    const estatus = hayTecnico(tecnico) ? 'En Proceso' : 'Abierto';
    const ahora = obtenerFechaMySQL();
    const datos = { estatus, colorEstatus: colorDeEstatus(estatus), tecnico, updated_at: ahora, ...fechasPorCambio(t, { estatus }, ahora) };
    const r = await consulta("UPDATE tickets SET ? WHERE folio = ? AND LOWER(estatus) LIKE '%cerrado%'", [filtrarColumnas('tickets', datos), folio]);
    if (r.affectedRows === 0) return res.status(409).json({ error: 'Esta solicitud ya está abierta.' });
    await consulta('INSERT INTO mensajes_chat (folio, remitente, texto, hora) VALUES (?, ?, ?, ?)', [folio, nombreActor(req), `Reabrí la solicitud: ${motivo}`, obtenerFechaHoraMexico().horaCorta]);
    registrarAuditoria(folio, nombreActor(req), 'REABIERTO', [{ campo: 'motivo', anterior: null, nuevo: motivo }]);
    avisarTicket('ticketActualizado', folio, [t.creador]);
    anunciarTicketNuevo({ ...t, ...datos }, true);
    avisos.reabierta({ ...t, tecnico }, motivo, req.sesion);
    if (esAdminSesion) avisos.cambioTicket(t, { estatus }, req.sesion);
    res.json({ message: 'Solicitud reabierta', estatus, tecnico, ...fechasPorCambio(t, { estatus }, ahora) });
  } catch (err) { errorServidor(res, err); }
});

const colorDeEstatus = (estatus) => {
  const e = String(estatus || '').toUpperCase();
  if (e === 'CERRADO') return 'bg-red-500';
  if (e === 'EN PROCESO') return 'bg-orange-500';
  return 'bg-green-500';
};

// Siguiente folio DDMMYYNN (mismo formato que al crear un ticket)
const generarFolio = async () => {
  const { fechaSolo, prefijoFolio } = obtenerFechaHoraMexico();
  const filas = await new Promise((resolve, reject) => foliosDeHoy(fechaSolo, prefijoFolio, (err, lista) => (err ? reject(err) : resolve(lista))));
  return siguienteFolio(filas, prefijoFolio);
};

const MAX_FOLIOS_MASIVO = 200;

// Asigna grupo, técnico, prioridad y/o estatus a varios folios a la vez. Cada cambio queda en la auditoría.
app.post(['/api/tickets/masivo', '/tickets/masivo'], async (req, res) => {
  const folios = Array.isArray(req.body && req.body.folios)
    ? [...new Set(req.body.folios.map(f => String(f).trim()).filter(Boolean))] : [];
  if (folios.length === 0) return res.status(400).json({ error: 'Selecciona al menos un folio.' });
  if (folios.length > MAX_FOLIOS_MASIVO) return res.status(400).json({ error: `Máximo ${MAX_FOLIOS_MASIVO} folios por operación.` });

  const cambios = {};
  ['grupo', 'tecnico', 'estatus', 'prioridad'].forEach(campo => {
    const valor = req.body[campo];
    if (typeof valor === 'string' && valor.trim() !== '') cambios[campo] = valor.trim().slice(0, 150);
  });
  if (Object.keys(cambios).length === 0) return res.status(400).json({ error: 'Indica qué cambiar: grupo, técnico, prioridad o estado.' });
  if (cambios.prioridad && !PRIORIDADES.includes(cambios.prioridad)) return res.status(400).json({ error: 'Esa prioridad no existe.' });
  if (cambios.estatus) cambios.colorEstatus = colorDeEstatus(cambios.estatus);

  const actor = nombreActor(req);
  const actualizados = [];
  const creadores = new Map(); // folio -> creador, para avisar a cada dueño
  const noEncontrados = [];
  try {
    for (const folio of folios) {
      const previo = await consulta('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [folio]);
      if (previo.length === 0) { noEncontrados.push(folio); continue; }
      const ahora = obtenerFechaMySQL();
      const datos = { ...cambios, updated_at: ahora, ...fechasPorCambio(previo[0], cambios, ahora) };
      await consulta('UPDATE tickets SET ? WHERE folio = ?', [filtrarColumnas('tickets', datos), folio]);
      const detalle = CAMPOS_AUDITADOS
        .filter(c => cambios[c] !== undefined && String(cambios[c]) !== String(previo[0][c] ?? ''))
        .map(c => ({ campo: c, anterior: previo[0][c], nuevo: cambios[c] }));
      if (detalle.length > 0) registrarAuditoria(folio, actor, 'EDICION_MASIVA', detalle);
      actualizados.push(folio);
      avisos.cambioTicket(previo[0], cambios, req.sesion);
      creadores.set(folio, previo[0].creador);
    }
  } catch (err) {
    return errorServidor(res, err, { actualizados });
  }
  actualizados.forEach(folio => avisarTicket('ticketActualizado', folio, [creadores.get(folio)]));
  res.json({ message: 'Folios actualizados', actualizados, noEncontrados });
});

// Crea copias de un ticket (mismo asunto, categoría, grupo, etc.) como solicitudes nuevas y abiertas.
app.post(['/api/tickets/:folio/copiar', '/tickets/:folio/copiar'], async (req, res) => {
  const copias = Math.min(Math.max(parseInt(req.body && req.body.copias, 10) || 1, 1), 10);
  const actor = nombreActor(req);
  try {
    const origen = await consulta('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [req.params.folio]);
    if (origen.length === 0) return res.status(404).json({ error: 'No se encontró el ticket.' });
    const { fechaSolo, fechaHora } = obtenerFechaHoraMexico();
    const nuevos = [];
    for (let i = 0; i < copias; i++) {
      const folio = await generarFolio();
      const datos = { ...origen[0] };
      ['id', 'notas', 'resolucion', 'updated_at', ...CAMPOS_DEL_SERVIDOR].forEach(k => delete datos[k]);
      Object.assign(datos, {
        folio, fecha: fechaSolo, created_at: fechaHora,
        estatus: 'Abierto', colorEstatus: 'bg-green-500', tecnico: 'Sin Asignar'
      });
      await consulta('INSERT INTO tickets SET ?', filtrarColumnas('tickets', datos));
      registrarAuditoria(folio, actor, 'CREADO', [{ campo: 'asunto', anterior: null, nuevo: `Copia del folio ${req.params.folio}` }]);
      nuevos.push(folio);
    }
    nuevos.forEach(folio => avisarTicket('ticketActualizado', folio, [origen[0].creador]));
    res.json({ message: 'Copias creadas', folios: nuevos });
  } catch (err) {
    errorServidor(res, err);
  }
});

// ---------------------------------------------------------------------------
// Archivos adjuntos de los tickets. Se guardan en disco (UPLOADS_DIR, ¡debe ser un volumen permanente!)
// y en la BD solo queda el registro. El archivo llega como binario crudo, con el nombre en una cabecera.
// ---------------------------------------------------------------------------
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, 'uploads'));
const ADJUNTO_MAX_BYTES = (parseInt(process.env.ADJUNTO_MAX_MB, 10) || 10) * 1024 * 1024;
const ADJUNTOS_POR_TICKET = 5;
const EXTENSIONES_ADJUNTO = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.csv': 'text/csv', '.log': 'text/plain',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip'
};
try { fs.mkdirSync(UPLOADS_DIR, { recursive: true }); } catch (e) { console.error('No se pudo crear la carpeta de adjuntos:', e.message); }

db.query(`
  CREATE TABLE IF NOT EXISTS ticket_adjuntos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(20) NOT NULL,
    nombre_original VARCHAR(255) NOT NULL,
    nombre_archivo VARCHAR(80) NOT NULL,
    tipo VARCHAR(100) NOT NULL,
    tamano INT NOT NULL,
    subido_por VARCHAR(150) DEFAULT '',
    created_at DATETIME,
    INDEX idx_adjuntos_folio (folio)
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla ticket_adjuntos:', err.message); });

const rawAdjunto = express.raw({ type: () => true, limit: ADJUNTO_MAX_BYTES });

app.post(['/api/tickets/:folio/adjuntos', '/tickets/:folio/adjuntos'], (req, res, next) => {
  autorizarFolio(req, res, req.params.folio, next);
}, (req, res, next) => {
  rawAdjunto(req, res, (err) => {
    if (err) return res.status(err.status === 413 ? 413 : 400).json({ error: err.status === 413 ? `El archivo supera el máximo de ${ADJUNTO_MAX_BYTES / 1024 / 1024} MB.` : 'No se pudo leer el archivo.' });
    next();
  });
}, async (req, res) => {
  try {
    const folio = req.params.folio;
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return res.status(400).json({ error: 'El archivo está vacío.' });
    let nombre = '';
    try { nombre = decodeURIComponent(String(req.headers['x-nombre-archivo'] || '')); } catch (e) { /* nombre inválido */ }
    // eslint-disable-next-line no-control-regex -- se quitan a propósito los caracteres de control del nombre de archivo
    nombre = path.basename(nombre).replace(/[\x00-\x1f]/g, '').slice(0, 200);
    const extension = path.extname(nombre).toLowerCase();
    if (!nombre || !EXTENSIONES_ADJUNTO[extension]) {
      return res.status(400).json({ error: 'Tipo de archivo no permitido. Usa imágenes, PDF, Office, TXT, CSV o ZIP.' });
    }
    const ticket = await consulta('SELECT folio, creador FROM tickets WHERE folio = ? LIMIT 1', [folio]);
    if (ticket.length === 0) return res.status(404).json({ error: 'No se encontró el ticket.' });
    const [{ total }] = await consulta('SELECT COUNT(*) AS total FROM ticket_adjuntos WHERE folio = ?', [folio]);
    if (total >= ADJUNTOS_POR_TICKET) return res.status(400).json({ error: `Máximo ${ADJUNTOS_POR_TICKET} archivos por ticket.` });

    const nombreArchivo = crypto.randomBytes(16).toString('hex') + extension;
    await fs.promises.writeFile(path.join(UPLOADS_DIR, nombreArchivo), buffer);
    const resultado = await consulta(
      'INSERT INTO ticket_adjuntos (folio, nombre_original, nombre_archivo, tipo, tamano, subido_por, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [folio, nombre, nombreArchivo, EXTENSIONES_ADJUNTO[extension], buffer.length, nombreActor(req), obtenerFechaMySQL()]
    );
    registrarAuditoria(folio, nombreActor(req), 'ADJUNTO', [{ campo: 'adjunto', anterior: null, nuevo: nombre }]);
    avisarTicket('ticketActualizado', folio, [ticket[0].creador]);
    res.json({ id: resultado.insertId, nombre, tamano: buffer.length });
  } catch (err) {
    console.error('Error al guardar adjunto:', err.message);
    res.status(500).json({ error: 'No se pudo guardar el archivo.' });
  }
});

app.get(['/api/tickets/:folio/adjuntos', '/tickets/:folio/adjuntos'], (req, res, next) => {
  autorizarFolio(req, res, req.params.folio, next, { vacio: true });
}, async (req, res) => {
  try {
    const filas = await consulta('SELECT id, nombre_original AS nombre, tipo, tamano, subido_por AS subidoPor, created_at AS fecha FROM ticket_adjuntos WHERE folio = ? ORDER BY id', [req.params.folio]);
    res.json(filas);
  } catch (err) { errorServidor(res, err); }
});

// Descarga siempre como archivo (attachment) y sin que el navegador adivine el tipo: un HTML subido no se ejecuta.
app.get(['/api/adjuntos/:id', '/adjuntos/:id'], async (req, res) => {
  try {
    const filas = await consulta('SELECT * FROM ticket_adjuntos WHERE id = ? LIMIT 1', [parseInt(req.params.id, 10) || 0]);
    if (filas.length === 0) return res.status(404).json({ error: 'Archivo no encontrado.' });
    const a = filas[0];
    autorizarFolio(req, res, a.folio, () => {
      const ruta = path.join(UPLOADS_DIR, path.basename(a.nombre_archivo));
      if (!fs.existsSync(ruta)) return res.status(404).json({ error: 'El archivo ya no está en el servidor.' });
      res.set('X-Content-Type-Options', 'nosniff');
      res.set('Content-Type', a.tipo);
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre_original)}`);
      fs.createReadStream(ruta).on('error', (e) => { console.error('No se pudo leer un adjunto:', e.message); res.destroy(); }).pipe(res);
    });
  } catch (err) { errorServidor(res, err); }
});

app.delete(['/api/adjuntos/:id', '/adjuntos/:id'], async (req, res) => {
  if (req.sesion.nivel !== 'ADMINISTRADOR') return res.status(403).json({ error: 'No tienes permisos para esta acción.' });
  try {
    const filas = await consulta('SELECT * FROM ticket_adjuntos WHERE id = ? LIMIT 1', [parseInt(req.params.id, 10) || 0]);
    if (filas.length === 0) return res.status(404).json({ error: 'Archivo no encontrado.' });
    await consulta('DELETE FROM ticket_adjuntos WHERE id = ?', [filas[0].id]);
    fs.promises.unlink(path.join(UPLOADS_DIR, path.basename(filas[0].nombre_archivo))).catch(() => {});
    registrarAuditoria(filas[0].folio, nombreActor(req), 'ADJUNTO_ELIMINADO', [{ campo: 'adjunto', anterior: filas[0].nombre_original, nuevo: null }]);
    avisarTicket('ticketActualizado', filas[0].folio);
    res.json({ message: 'Archivo eliminado' });
  } catch (err) { errorServidor(res, err); }
});

// Elimina un ticket. Antes se deja en la auditoría quién lo hizo y un resumen de lo que contenía.
app.delete(['/api/tickets/:folio', '/tickets/:folio'], async (req, res) => {
  try {
    const previo = await consulta('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [req.params.folio]);
    if (previo.length === 0) return res.status(404).json({ error: 'No se encontró el ticket.' });
    const t = previo[0];
    const resumen = [t.asunto, t.categoria, t.grupo, t.estatus, t.creador].filter(Boolean).join(' | ');
    registrarAuditoria(req.params.folio, nombreActor(req), 'ELIMINADO', [{ campo: 'ticket', anterior: resumen, nuevo: null }]);
    // Los archivos adjuntos se borran junto con el ticket, para no dejar archivos huérfanos en el disco
    const adjuntos = await consulta('SELECT nombre_archivo FROM ticket_adjuntos WHERE folio = ?', [req.params.folio]);
    await consulta('DELETE FROM ticket_adjuntos WHERE folio = ?', [req.params.folio]);
    adjuntos.forEach(a => fs.promises.unlink(path.join(UPLOADS_DIR, path.basename(a.nombre_archivo))).catch(() => {}));
    // El chat y el feedback de encuesta también se borran: si el folio se reutiliza, el ticket nuevo no hereda mensajes viejos
    await consulta('DELETE FROM mensajes_chat WHERE folio = ?', [req.params.folio]);
    await consulta('DELETE FROM encuesta_feedback WHERE folio = ?', [req.params.folio]).catch(() => {});
    await consulta('DELETE FROM tickets WHERE folio = ?', [req.params.folio]);
    avisarTicket('ticketActualizado', req.params.folio, [t.creador]);
    res.json({ message: 'Ticket eliminado' });
  } catch (err) {
    errorServidor(res, err);
  }
});

// Historial de cambios de un ticket (solo ADMINISTRADOR, ver reglas globales)
app.get(['/api/tickets/:folio/historial', '/tickets/:folio/historial'], (req, res) => {
  db.query('SELECT id, folio, usuario, accion, campo, valor_anterior, valor_nuevo, fecha FROM auditoria_tickets WHERE folio = ? ORDER BY id ASC',
    [req.params.folio], (err, results) => {
      if (err) return errorServidor(res, err);
      res.json(results);
    });
});

app.get(['/api/centinela/datos', '/centinela/datos'], (req, res) => {
  dbCentinela.query('SELECT idcamp, `desc` AS nombre FROM Camp', (err, campanasRes) => {
    if (err) return errorServidor(res, err);
    dbCentinela.query('SELECT idIPs, ip, Nodo AS equipo, camp AS idcamp FROM IPs WHERE Nodo IS NOT NULL AND Nodo != ""', (err, ipsRes) => {
      if (err) return errorServidor(res, err);
      const esAdminSesion = req.sesion.nivel === 'ADMINISTRADOR'; // la IP de cada equipo solo la necesita soporte
      res.json({ campanas: campanasRes, equipos: esAdminSesion ? ipsRes : ipsRes.map(({ ip, ...resto }) => resto) });
    });
  });
});

app.get(['/api/campanas', '/campanas'], (req, res) => {
  dbCentinela.query('SELECT `desc` AS nombre FROM Camp', (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(results.map(c => c.nombre));
  });
});

// Un cliente solo puede ver y escribir en las solicitudes que él creó; soporte, en todas.
const autorizarFolio = (req, res, folio, siguiente, opciones = {}) => {
  if (req.sesion && req.sesion.nivel === 'ADMINISTRADOR') return siguiente();
  db.query('SELECT creador FROM tickets WHERE folio = ? LIMIT 1', [String(folio || '')], (err, filas) => {
    if (err) return res.status(500).json({ error: 'Error en el servidor' });
    if (!filas || filas.length === 0) return opciones.vacio ? res.json([]) : res.status(404).json({ error: 'No se encontró la solicitud.' });
    const mio = claveNombre(req.sesion && req.sesion.nombre);
    if (!mio || claveNombre(filas[0].creador) !== mio) return res.status(403).json({ error: 'No tienes acceso a esta solicitud.' });
    siguiente();
  });
};

app.get(['/api/chat/:folio', '/chat/:folio'], (req, res) => {
  autorizarFolio(req, res, req.params.folio, () => {
    db.query('SELECT * FROM mensajes_chat WHERE folio = ? ORDER BY id ASC', [req.params.folio], (err, results) => {
      if (err) return res.status(500).json({ error: 'Error al obtener mensajes' });
      res.json(results);
    });
  }, { vacio: true });
});

app.post(['/api/chat', '/chat'], (req, res) => {
  const cuerpo = req.body || {};
  const folio = String(cuerpo.folio || '');
  const texto = String(cuerpo.texto == null ? '' : cuerpo.texto).slice(0, 2000);
  if (!folio || !texto.trim()) return res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
  // El remitente sale de la sesión: nadie puede escribir a nombre de otra persona. Solo soporte puede enviar como «Sistema».
  const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
  const pedido = String(cuerpo.remitente || '');
  const remitente = esAdminSesion && pedido.toUpperCase() === 'SISTEMA' ? 'Sistema' : nombreActor(req);
  autorizarFolio(req, res, folio, () => procesarMensajeChat(req, res, { folio, remitente, texto }));
});

// Quien reportó dijo qué tanto le afecta: se guarda como prioridad, salvo que soporte ya la haya cambiado
const guardarPrioridadIndicada = async (ticket, prioridad, quien) => {
  try {
    if (ticket.prioridad === prioridad) return;
    const [{ total }] = await consulta("SELECT COUNT(*) AS total FROM auditoria_tickets WHERE folio = ? AND campo = 'prioridad'", [ticket.folio]);
    if (Number(total) > 0) return;
    await consulta('UPDATE tickets SET prioridad = ? WHERE folio = ?', [prioridad, ticket.folio]);
    registrarAuditoria(ticket.folio, quien, 'EDICION', [{ campo: 'prioridad', anterior: ticket.prioridad, nuevo: prioridad }]);
    avisarTicket('ticketActualizado', ticket.folio, [ticket.creador]);
  } catch (err) { console.error('No se pudo guardar la prioridad indicada:', err); }
};

const procesarMensajeChat = (req, res, { folio, remitente, texto }) => {
  const { fechaSolo, horaCorta } = obtenerFechaHoraMexico();
  const horaActual = horaCorta; // la del servidor: el reloj de cada equipo puede estar mal
  const anioMesActual = fechaSolo.slice(0, 7);

  db.query('INSERT INTO mensajes_chat (folio, remitente, texto, hora) VALUES (?, ?, ?, ?)', [folio, remitente, texto, horaActual], (err, result) => {
    if (err) return res.status(500).json({ error: 'Error al guardar mensaje' });

    avisarTicket('nuevoMensajeChat', folio);
    if (remitente !== 'Sistema') avisos.mensajeChat(folio, texto, req.sesion);

    if (!remitente || remitente.toUpperCase() === 'SISTEMA') {
      return res.json({ success: true, id: result.insertId });
    }

    db.query('SELECT * FROM tickets WHERE folio = ? LIMIT 1', [folio], (errTicket, ticketsRes) => {
      if (errTicket || !ticketsRes || ticketsRes.length === 0) {
        return res.json({ success: true, id: result.insertId });
      }

      const ticket = ticketsRes[0];
      // En una solicitud ya cerrada el mensaje se guarda y soporte lo ve, pero el asistente no contesta ni la vuelve a cerrar
      if (String(ticket.estatus || '').toLowerCase().includes('cerrado')) return res.json({ success: true, id: result.insertId });

      // La pregunta «¿Confirmas que ya funciona?» no cuenta como paso del flujo
      db.query('SELECT COUNT(*) AS totalSistema FROM mensajes_chat WHERE folio = ? AND remitente = "Sistema" AND texto NOT LIKE "%Confirmas que ya funciona%"', [folio], (errCount, countRes) => {
        if (errCount || !countRes) {
          return res.json({ success: true, id: result.insertId });
        }

        const mensajesDelSistema = countRes[0].totalSistema;
      db.query('SELECT texto FROM mensajes_chat WHERE folio = ? AND remitente = "Sistema" ORDER BY id DESC LIMIT 1', [folio], (errUlt, ultRes) => {
        const ultimoSistema = !errUlt && ultRes && ultRes[0] ? ultRes[0].texto : '';

        const queryPrevio = `
          SELECT folio FROM tickets 
          WHERE equipo = ? 
          AND subcategoria = ? 
          AND fecha LIKE ? 
          AND id < ? 
          ORDER BY id ASC LIMIT 1
        `;

        db.query(queryPrevio, [ticket.equipo, ticket.subcategoria, `${anioMesActual}%`, ticket.id], (errPrev, resPrev) => {
          const folioAnteriorMes = (!errPrev && resPrev && resPrev.length > 0) ? resPrev[0].folio : null;

          const evaluacion = evaluarSiguienteRespuestaChat(ticket, remitente, texto, mensajesDelSistema, folioAnteriorMes, { consejos: consejosCache, ultimoSistema });

          if (evaluacion && evaluacion.textoRespuesta) {
            registrarUsoConsejo(folio, ticket, evaluacion);
            if (evaluacion.sinConsejo) registrarSinCoincidencia(folio, ticket, texto);
            if (evaluacion.prioridad && claveNombre(remitente) === claveNombre(ticket.creador)) guardarPrioridadIndicada(ticket, evaluacion.prioridad, remitente);
            if (evaluacion.cerrarTicket) {
              const horaMexActual = obtenerFechaMySQL();
              db.query("UPDATE tickets SET estatus = 'Cerrado', colorEstatus = 'bg-red-600', updated_at = ?, fecha_cierre = ? WHERE folio = ?", [horaMexActual, horaMexActual, folio], (errCierre) => {
                if (errCierre) db.query("UPDATE tickets SET estatus = 'Cerrado', colorEstatus = 'bg-red-600', updated_at = ? WHERE folio = ?", [horaMexActual, folio]);
              });
              registrarAuditoria(folio, 'Sistema', 'CIERRE_AUTOMATICO', [{ campo: 'estatus', anterior: ticket.estatus, nuevo: 'Cerrado (flujo de chat)' }]);
            }
            db.query('INSERT INTO mensajes_chat (folio, remitente, texto, hora) VALUES (?, ?, ?, ?)', [folio, 'Sistema', evaluacion.textoRespuesta, horaActual], () => {
              avisarTicket('nuevoMensajeChat', folio, [ticket.creador]);
              avisarTicket('ticketActualizado', folio, [ticket.creador]);
              return res.json({ success: true, id: result.insertId, cerradoAutomatico: evaluacion.cerrarTicket });
            });
          } else {
            return res.json({ success: true, id: result.insertId });
          }
        });
      });
      });
    });
  });
};

// Cambios de usuarios (alta, edición, baja): se actualiza al instante quién sigue activo y con qué nivel
app.use(['/api/usuarios', '/usuarios'], (req, res, next) => {
  if (req.method !== 'GET') res.on('finish', refrescarEstadoUsuarios);
  next();
});
cuentas.registrarRutas({ app, consulta, limitador: limitadorPassword, emitirSesion, refrescarEstadoUsuarios, errorServidor });

// Varias escrituras que van juntas: si una falla, no se guarda ninguna
const enTransaccion = (trabajo) => new Promise((resolve, reject) => {
  db.getConnection((errCon, con) => {
    if (errCon) return reject(errCon);
    const ejecutar = (sql, params = []) => new Promise((si, no) => con.query(sql, params, (err, filas) => (err ? no(err) : si(filas))));
    ejecutar('START TRANSACTION')
      .then(() => trabajo(ejecutar))
      .then(async (resultado) => { await ejecutar('COMMIT'); con.release(); resolve(resultado); })
      .catch(async (err) => {
        try { await ejecutar('ROLLBACK'); con.release(); } catch (e) { con.destroy(); }
        reject(err);
      });
  });
});

app.get(['/api/usuarios', '/usuarios'], (req, res) => {
  const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
  db.query('SELECT * FROM usuarios', (err, results) => {
    if (err) return errorServidor(res, err);
    const usuariosFormateados = results.map(u => {
      let grupos = u.gruposAsignados;
      if (typeof grupos === 'string') {
        try { grupos = JSON.parse(grupos); } catch (e) { grupos = []; }
      }
      const completo = { ...sanitizarUsuario(u), gruposAsignados: grupos || [] };
      if (esAdminSesion) return completo;
      // Un cliente solo necesita saber quién es quién, no los grupos ni otros datos internos
      const { id, nombre, paterno, materno, nivel, estatus, campana } = completo;
      const propio = Number(id) === Number(req.sesion.id) ? { username: completo.username } : {}; // el usuario con el que entran los demás no se comparte
      return { id, nombre, paterno, materno, nivel, estatus, campana, ...propio };
    });
    res.json(usuariosFormateados);
  });
});

// El portal reconoce de quién es un ticket por nombre y apellido: dos personas con el mismo nombre verían los tickets
// de la otra. También se evita repetir el usuario con el que se entra.
const revisarUsuarioRepetido = (datos, idPropio, res, siguiente) => {
  const username = claveNombre(datos.username);
  db.query('SELECT id, username, nombre, paterno FROM usuarios', (err, filas) => {
    if (err) return errorServidor(res, err);
    const completo = (u) => claveNombre(`${u.nombre || ''} ${u.paterno || ''}`).replace(/\s+/g, ' ');
    const otros = filas.filter(u => Number(u.id) !== Number(idPropio));
    const actual = filas.find(u => Number(u.id) === Number(idPropio)); // al editar sin cambiar esos datos no se estorba
    if ((!actual || claveNombre(actual.username) !== username) && otros.some(u => claveNombre(u.username) === username)) return res.status(409).json({ error: `El usuario «${String(datos.username).trim()}» ya existe. Elige otro.` });
    const nombre = completo(datos);
    if (nombre && (!actual || completo(actual) !== nombre) && otros.some(u => completo(u) === nombre)) {
      return res.status(409).json({ error: 'Ya hay una persona con ese nombre y apellido paterno. Agrega el segundo nombre para distinguirlas; si no, verían los tickets una de la otra.' });
    }
    siguiente(otros, actual);
  });
};

// Alta de usuario (solo ADMINISTRADOR, ver middleware global)
app.post(['/api/usuarios', '/usuarios'], (req, res) => {
  const { nombre, paterno, materno, campana, username, password, estatus, nivel, gruposAsignados } = req.body;
  if (!username || !String(username).trim() || !password || !String(password).trim()) {
    return res.status(400).json({ error: 'Usuario y contraseña son obligatorios.' });
  }
  const gruposStr = Array.isArray(gruposAsignados) ? JSON.stringify(gruposAsignados) : (gruposAsignados || '[]');
  revisarUsuarioRepetido(req.body, null, res, () => db.query(
    'INSERT INTO usuarios (nombre, paterno, materno, campana, username, password, estatus, nivel, gruposAsignados) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [nombre, paterno, materno, campana, String(username).trim(), hashPassword(String(password).trim()), estatus || 'ACTIVO', nivel || 'CLIENTE', gruposStr],
    (err, result) => {
      if (err) return errorServidor(res, err);
      res.json({ message: 'Usuario creado', id: result.insertId });
    }
  ));
});

app.put(['/api/usuarios/:id', '/usuarios/:id'], (req, res) => {
  const { id } = req.params;
  const { nombre, paterno, materno, campana, username, estatus, nivel, gruposAsignados, password } = req.body;
  if (!username || !String(username).trim()) return res.status(400).json({ error: 'El usuario no puede quedar vacío.' });
  // Nadie se quita a sí mismo el acceso: si es el único administrador, el portal quedaría sin quien lo administre
  if (Number(id) === Number(req.sesion.id) && (!String(nivel || '').toUpperCase().includes('ADMIN') || String(estatus || 'ACTIVO').toUpperCase() !== 'ACTIVO')) {
    return res.status(400).json({ error: 'No puedes darte de baja ni quitarte el permiso de administrador. Pídeselo a otro administrador.' });
  }
  const gruposStr = Array.isArray(gruposAsignados) ? JSON.stringify(gruposAsignados) : (gruposAsignados || '[]');
  // La contraseña solo se cambia si se envía una nueva (en blanco = conservar la actual)
  const cambiarPass = typeof password === 'string' && password.trim() !== '';
  const campos = 'nombre = ?, paterno = ?, materno = ?, campana = ?, username = ?, estatus = ?, nivel = ?, gruposAsignados = ?' + (cambiarPass ? ', password = ?' : '');
  const valores = [nombre, paterno, materno, campana, String(username).trim(), estatus, nivel, gruposStr];
  const hashNuevo = cambiarPass ? hashPassword(password.trim()) : null;
  if (hashNuevo) valores.push(hashNuevo);
  valores.push(id);
  revisarUsuarioRepetido(req.body, id, res, async (otros, previo) => {
    const nombreNuevo = `${nombre || ''} ${paterno || ''}`.trim();
    const nombrePrevio = previo ? `${previo.nombre || ''} ${previo.paterno || ''}`.trim() : '';
    const usuarioPrevio = previo ? String(previo.username || '').trim() : '';
    // Si dos personas tenían el mismo nombre no se puede saber de quién es cada ticket: ahí no se toca nada
    const compartido = otros.some(u => claveNombre(`${u.nombre || ''} ${u.paterno || ''}`) === claveNombre(nombrePrevio));
    try {
      const { afectados, ticketsMovidos } = await enTransaccion(async (ejecutar) => {
        const r = await ejecutar(`UPDATE usuarios SET ${campos} WHERE id = ?`, valores);
        let movidos = 0;
        if (r.affectedRows > 0 && nombrePrevio && nombreNuevo && nombrePrevio !== nombreNuevo && !compartido) movidos = await cuentas.renombrarPersona(ejecutar, nombrePrevio, nombreNuevo);
        if (r.affectedRows > 0 && usuarioPrevio && usuarioPrevio !== String(username).trim()) await cuentas.renombrarUsuario(ejecutar, usuarioPrevio, String(username).trim());
        return { afectados: r.affectedRows, ticketsMovidos: movidos };
      });
      if (afectados === 0) return res.status(404).json({ error: 'No se encontró el usuario.' });
      // Al cambiar una contraseña se cierran las sesiones abiertas con la anterior. Si es la propia, esta sesión se renueva.
      if (hashNuevo && Number(id) === Number(req.sesion.id)) {
        emitirSesion(res, {
          id: req.sesion.id, username: String(username).trim(), passwordGuardada: hashNuevo,
          nivelNormalizado: String(nivel || '').toUpperCase().includes('ADMIN') ? 'ADMINISTRADOR' : 'CLIENTE',
          nombreCompleto: nombreNuevo
        });
      }
      if (ticketsMovidos > 0) avisarTicket('ticketActualizado', null, [nombrePrevio, nombreNuevo]);
      // Si esa persona tiene el portal abierto, su pantalla toma el nombre, la campaña y los permisos nuevos
      if (usuarioPrevio) io.to(salaUsuario(usuarioPrevio)).emit('cuentaActualizada', {});
      res.json({ message: 'Usuario actualizado correctamente', registrosActualizados: ticketsMovidos });
    } catch (err) { errorServidor(res, err); }
  });
});

app.delete(['/api/usuarios/:id', '/usuarios/:id'], (req, res) => {
  const { id } = req.params;
  if (Number(id) === Number(req.sesion.id)) return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta. Pídeselo a otro administrador.' });
  db.query('DELETE FROM usuarios WHERE id = ?', [id], (err, result) => {
    if (err) return errorServidor(res, err);
    if (result.affectedRows === 0) return res.status(404).json({ error: 'No se encontró el usuario.' });
    res.json({ message: 'Usuario eliminado correctamente' });
  });
});

app.get(['/api/grupos', '/grupos'], (req, res) => {
  db.query('SELECT nombre FROM grupos', (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(results.map(g => g.nombre));
  });
});

app.post(['/api/grupos', '/grupos'], (req, res) => {
  const nombre = String((req.body && req.body.nombre) || '').trim();
  if (!nombre) return res.status(400).json({ error: 'Escribe el nombre del grupo.' });
  db.query('INSERT INTO grupos (nombre) VALUES (?)', [nombre], (err, result) => {
    if (err && err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: `El grupo «${nombre}» ya existe.` });
    if (err) return errorServidor(res, err);
    res.json({ message: 'Grupo creado', id: result.insertId });
  });
});

app.delete(['/api/grupos/:nombre', '/grupos/:nombre'], (req, res) => {
  db.query('DELETE FROM grupos WHERE nombre = ?', [req.params.nombre], (err, result) => {
    if (err) return errorServidor(res, err);
    res.json({ message: 'Grupo eliminado' });
  });
});

app.get(['/api/categorias', '/categorias'], (req, res) => {
  db.query('SELECT * FROM categorias ORDER BY id ASC', (err, results) => {
    if (err) return errorServidor(res, err);
    
    const categoriasFormateadas = results.map(cat => {
      let subcats = [];
      if (typeof cat.subcategorias === 'string') {
        try { subcats = JSON.parse(cat.subcategorias || '[]'); } catch (e) { subcats = []; }
      } else if (Array.isArray(cat.subcategorias)) {
        subcats = cat.subcategorias;
      }

      subcats = subcats.map(sub => {
        if (typeof sub === 'object' && sub !== null) {
          const fechaSub = sub.fecAlta || sub.fec_alta || cat.fec_alta || '13/10/2026';
          return { ...sub, fecAlta: fechaSub, fec_alta: fechaSub, elementos: Array.isArray(sub.elementos) ? sub.elementos : [] };
        }
        return sub;
      });

      const fechaCat = cat.fec_alta || cat.fecAlta || '13/10/2026';
      return {
        ...cat,
        fecAlta: fechaCat,
        fec_alta: fechaCat,
        subcategorias: subcats
      };
    });

    res.json(categoriasFormateadas);
  });
});

// ---- Clave para cambiar el SLA ----
// Cambiar un SLA (de categoría o de elemento) exige una clave aparte, aunque la sesión sea de administrador.
// Se define en SLA_CLAVE (texto o hash bcrypt). Si no está definida, se pide la contraseña de la cuenta del administrador.
const limitadorClaveSla = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos con la clave de SLA. Espera 15 minutos.' }
});

const compararTexto = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const validarClaveSla = (sesion, clave, cb) => {
  clave = String(clave || '');
  if (!clave) return cb(false);
  const claveConfigurada = process.env.SLA_CLAVE;
  if (claveConfigurada) {
    return cb(esHashBcrypt(claveConfigurada) ? bcrypt.compareSync(clave, claveConfigurada) : compararTexto(clave, claveConfigurada));
  }
  db.query('SELECT password FROM usuarios WHERE id = ? AND estatus = "ACTIVO" LIMIT 1', [sesion.id], (err, filas) => {
    if (err || filas.length === 0) return cb(false);
    const guardada = filas[0].password;
    cb(esHashBcrypt(guardada) ? bcrypt.compareSync(clave, guardada) : compararTexto(clave, guardada || ''));
  });
};

// Mapa "cat|sub|elemento" -> SLA, para detectar si algún SLA cambió o se agregó
const mapaSla = (categorias) => {
  const mapa = new Map();
  (Array.isArray(categorias) ? categorias : []).forEach(cat => {
    if (!cat) return;
    mapa.set(`c${cat.id}`, String(cat.sla ?? 24));
    parseJsonSeguro(cat.subcategorias).forEach(sub => {
      if (!sub || typeof sub !== 'object') return;
      (Array.isArray(sub.elementos) ? sub.elementos : []).forEach(el => {
        if (el && typeof el === 'object') mapa.set(`c${cat.id}|s${sub.id}|e${el.id}`, String(el.sla ?? ''));
      });
    });
  });
  return mapa;
};

app.post(['/api/sla/verificar', '/sla/verificar'], requireAdmin, limitadorClaveSla, (req, res) => {
  validarClaveSla(req.sesion, req.body && req.body.clave, (ok) => {
    if (!ok) return res.status(403).json({ error: 'Clave incorrecta.' });
    res.json({ ok: true });
  });
});

app.post(['/api/categorias/sincronizar', '/categorias/sincronizar'], requireAdmin, limitadorClaveSla, (req, res) => {
  const categorias = req.body;
  if (!Array.isArray(categorias)) {
    return res.status(400).json({ error: 'Formato inválido, se esperaba un arreglo' });
  }

  db.query('SELECT id, sla, subcategorias FROM categorias', (errPrev, previas) => {
    if (errPrev) return errorServidor(res, errPrev);

    const antes = mapaSla(previas);
    const cambioSla = [...mapaSla(categorias)].some(([clave, valor]) => antes.get(clave) !== valor);
    if (!cambioSla) return guardarCategorias(categorias, res);

    validarClaveSla(req.sesion, req.get('x-clave-sla'), (ok) => {
      if (!ok) return res.status(403).json({ error: 'Para cambiar un SLA se necesita la clave de SLA.', requiereClaveSla: true });
      guardarCategorias(categorias, res);
    });
  });
});

// Reemplaza el catálogo completo en una sola operación: si algo falla a la mitad, la base conserva el anterior.
function guardarCategorias(categorias, res) {
  if (categorias.some(cat => !cat || typeof cat !== 'object' || !String(cat.nombre || '').trim())) {
    return res.status(400).json({ error: 'Hay una categoría sin nombre. No se guardó ningún cambio.' });
  }
  const values = categorias.map(cat => [
    cat.id || null,
    String(cat.nombre).trim(),
    cat.sla || 24,
    cat.estatus || 'ACTIVO',
    cat.fecAlta || cat.fec_alta || new Date().toLocaleDateString('es-MX'),
    cat.usuario || 'ADMINISTRADOR',
    JSON.stringify(cat.subcategorias || [])
  ]);
  db.getConnection((errCon, con) => {
    if (errCon) return errorServidor(res, errCon);
    const deshacer = (err) => con.query('ROLLBACK', (errAtras) => {
      if (errAtras) con.destroy(); else con.release(); // una conexión a medias no vuelve al grupo
      errorServidor(res, err);
    });
    con.query('START TRANSACTION', (errIni) => {
      if (errIni) return deshacer(errIni);
      con.query('DELETE FROM categorias', (errDel) => {
        if (errDel) return deshacer(errDel);
        const confirmar = () => con.query('COMMIT', (errFin) => {
          if (errFin) return deshacer(errFin);
          con.release();
          cargarPrioridades();
          res.json({ success: true, message: 'Categorías guardadas' });
        });
        if (values.length === 0) return confirmar();
        con.query('INSERT INTO categorias (id, nombre, sla, estatus, fec_alta, usuario, subcategorias) VALUES ?', [values], (errIns) => (errIns ? deshacer(errIns) : confirmar()));
      });
    });
  });
}

app.get(['/api/subcategorias', '/subcategorias'], (req, res) => {
  db.query('SELECT * FROM subcategorias', (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(results);
  });
});

app.get(['/api/elementos', '/elementos'], (req, res) => {
  db.query('SELECT * FROM elementos', (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(results);
  });
});

app.post(['/api/encuestas', '/encuestas'], (req, res) => {
  const data = { ...req.body };
  if (data.fecha) delete data.fecha;
  if (data.fecha_respuesta) delete data.fecha_respuesta;
  delete data.promedio;
  for (let key in data) {
    if (typeof data[key] === 'object' && data[key] !== null) {
      data[key] = JSON.stringify(data[key]);
    }
  }
  data.fecha_respuesta = obtenerFechaMySQL();

  // Validaciones: la solicitud debe existir y estar cerrada, solo quien la creó puede calificarla
  // (o un administrador), y cada solicitud se califica una sola vez.
  const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
  const calificacion = Number(data.calificacion);
  if (!(calificacion >= 1 && calificacion <= 5)) return res.status(400).json({ error: 'Responde la calificación (de 1 a 5) antes de enviar.' });

  db.query('SELECT id, folio, estatus, creador, categoria FROM tickets WHERE folio = ? OR id = ? LIMIT 1', [String(data.folio || ''), Number(req.body.ticket_id) || 0], (errT, filasT) => {
    if (errT) return errorServidor(res, errT);
    if (filasT.length === 0) return res.status(404).json({ error: 'La solicitud de esta encuesta no existe.' });
    const t = filasT[0];
    if (!String(t.estatus || '').toLowerCase().includes('cerrado')) return res.status(409).json({ error: 'Solo se puede calificar una solicitud cerrada.' });
    const miNombre = claveNombre(req.sesion && req.sesion.nombre);
    if (!esAdminSesion && claveNombre(t.creador) !== miNombre) return res.status(403).json({ error: 'Solo quien creó la solicitud puede calificarla.' });

    db.query('SELECT id FROM encuestas WHERE folio = ? OR ticket_id = ? LIMIT 1', [t.folio, t.id], (errE, filasE) => {
      if (errE) return errorServidor(res, errE);
      if (filasE.length > 0) return res.status(409).json({ error: 'Esta solicitud ya fue calificada.' });

      // Estos datos los decide el servidor, no la pantalla
      data.ticket_id = t.id;
      data.folio = t.folio;
      data.cliente_username = (req.sesion && req.sesion.username) || data.cliente_username;
      data.categoria = t.categoria || data.categoria;
      db.query('INSERT INTO encuestas SET ?', filtrarColumnas('encuestas', data), (err, result) => {
        if (err) return errorServidor(res, err);
        res.json({ message: 'Encuesta guardada con éxito', id: result.insertId });
      });
    });
  });
});

// Feedback del supervisor sobre una encuesta (seguimiento de lo que dijo el cliente). Tabla aparte: no se modifica 'encuestas'.
db.query(`
  CREATE TABLE IF NOT EXISTS encuesta_feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    encuesta_id INT NOT NULL,
    folio VARCHAR(30) DEFAULT '',
    feedback TEXT NOT NULL,
    autor VARCHAR(150) DEFAULT '',
    created_at DATETIME,
    INDEX idx_feedback_encuesta (encuesta_id)
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla encuesta_feedback:', err.message); });

app.get(['/api/encuestas/reporte', '/encuestas/reporte'], (req, res) => {
  db.query('SELECT * FROM encuestas', (err, results) => {
    if (err) return errorServidor(res, err);
    db.query('SELECT id, encuesta_id, feedback, autor, created_at FROM encuesta_feedback ORDER BY id ASC', (errFb, filasFb) => {
      const porEncuesta = new Map();
      (errFb ? [] : filasFb).forEach(f => {
        if (!porEncuesta.has(f.encuesta_id)) porEncuesta.set(f.encuesta_id, []);
        porEncuesta.get(f.encuesta_id).push(f);
      });
      const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
      const miUsuario = String((req.sesion && req.sesion.username) || '').toLowerCase();
      const visibles = esAdminSesion ? results : results.filter(e => String(e.cliente_username || '').toLowerCase() === miUsuario);
      const encuestasFormateadas = visibles.map(e => ({ ...e, respuestas: parseJsonSeguro(e.respuestas), feedback_supervisor: esAdminSesion ? (porEncuesta.get(e.id) || []) : [] }));
      let suma = 0;
      encuestasFormateadas.forEach(r => suma += (Number(r.calificacion) || 0));
      res.json({ estadisticas: { promedio: encuestasFormateadas.length > 0 ? (suma / encuestasFormateadas.length).toFixed(1) : 0, total: encuestasFormateadas.length }, historial: encuestasFormateadas });
    });
  });
});

app.post(['/api/encuestas/:id/feedback', '/encuestas/:id/feedback'], requireAdmin, (req, res) => {
  const texto = String((req.body && req.body.feedback) || '').trim().slice(0, 2000);
  if (!texto) return res.status(400).json({ error: 'Escribe el feedback antes de guardar.' });
  db.query('SELECT id, folio FROM encuestas WHERE id = ? LIMIT 1', [req.params.id], (err, filas) => {
    if (err) return errorServidor(res, err);
    if (filas.length === 0) return res.status(404).json({ error: 'Esa encuesta no existe.' });
    const registro = { encuesta_id: filas[0].id, folio: filas[0].folio || '', feedback: texto, autor: req.sesion.nombre || req.sesion.username || '', created_at: obtenerFechaMySQL() };
    db.query('INSERT INTO encuesta_feedback SET ?', registro, (errIns, r) => {
      if (errIns) return errorServidor(res, errIns);
      res.json({ id: r.insertId, ...registro });
    });
  });
});

app.get(['/api/kpis/tiempos', '/kpis/tiempos'], (req, res) => {
  const conCierre = tieneColumna('tickets', 'fecha_cierre');
  db.query(`SELECT id, folio, estatus, created_at, updated_at${conCierre ? ', fecha_cierre' : ''} FROM tickets`, (err, results) => {
    if (err) return errorServidor(res, err);
    // Solo cuentan los cerrados: uno abierto todavía no tiene tiempo de resolución
    const minutos = (t) => Math.max(0, Math.round((new Date(t.fecha_cierre || t.updated_at) - new Date(t.created_at)) / 60000));
    res.json(results.filter(t => String(t.estatus || '').toLowerCase().includes('cerrado') && t.created_at && (t.fecha_cierre || t.updated_at))
      .map(t => ({ id: t.id, folio: t.folio, minutos_resolucion: minutos(t) })));
  });
});

// ============================================================================
// MÓDULO: ACTIVIDADES (checklist asignado a técnicos). Solo soporte/administradores.
// Cualquier técnico las ve; solo quien la creó la edita o elimina; el asignado (o quien la creó) marca los pasos.
// Sus avisos en vivo van solo a la sala 'soporte': ahí está el técnico asignado y nadie más puede ver las actividades.
// ============================================================================
const limpiarItemsActividad = (items) => {
  if (!Array.isArray(items)) return [];
  return items
    .map((it, i) => {
      const texto = String(typeof it === 'string' ? it : (it && it.texto) || '').trim().slice(0, 300);
      if (!texto) return null;
      return {
        id: (it && it.id) || `${Date.now().toString(36)}${i}`,
        texto,
        hecho: !!(it && it.hecho),
        hecho_por: (it && it.hecho && it.hecho_por) || null,
        fecha_hecho: (it && it.hecho && it.fecha_hecho) || null
      };
    })
    .filter(Boolean)
    .slice(0, 50);
};
const filaActividad = (f) => ({ ...f, items: parseJsonSeguro(f.items) || [] });
const todoHecho = (items) => items.length > 0 && items.every(i => i.hecho);
const fechaLimiteValida = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);

app.get(['/api/actividades', '/actividades'], (req, res) => {
  db.query('SELECT * FROM actividades ORDER BY (fecha_completada IS NOT NULL), id DESC', (err, filas) => {
    if (err) return res.status(500).json({ error: 'No se pudieron cargar las actividades.' });
    res.json(filas.map(filaActividad));
  });
});

app.post(['/api/actividades', '/actividades'], (req, res) => {
  const titulo = String(req.body.titulo || '').trim().slice(0, 200);
  const asignado = String(req.body.asignado_a || '').trim().slice(0, 150);
  const items = limpiarItemsActividad(req.body.items);
  if (!titulo) return res.status(400).json({ error: 'Escribe un título para la actividad.' });
  if (!asignado) return res.status(400).json({ error: 'Elige a quién se le asigna.' });
  if (items.length === 0) return res.status(400).json({ error: 'Agrega al menos un paso a la lista.' });
  db.query(
    'INSERT INTO actividades (titulo, descripcion, asignado_a, creado_por, fecha_limite, items, fecha_creacion) VALUES (?, ?, ?, ?, ?, ?, NOW())',
    [titulo, String(req.body.descripcion || '').trim().slice(0, 2000), asignado, nombreActor(req), fechaLimiteValida(req.body.fecha_limite), JSON.stringify(items)],
    (err, r) => {
      if (err) return res.status(500).json({ error: 'No se pudo crear la actividad.' });
      io.to('soporte').emit('actividadesCambio', { asignado_a: asignado, titulo, accion: 'asignada' });
      avisos.actividadAsignada(asignado, titulo, req.sesion);
      res.json({ id: r.insertId });
    }
  );
});

app.put(['/api/actividades/:id', '/actividades/:id'], (req, res) => {
  db.query('SELECT * FROM actividades WHERE id = ? LIMIT 1', [req.params.id], (err, filas) => {
    if (err || filas.length === 0) return res.status(404).json({ error: 'Actividad no encontrada.' });
    const a = filaActividad(filas[0]);
    if (a.creado_por !== nombreActor(req)) return res.status(403).json({ error: 'Solo quien creó la actividad puede editarla.' });
    const titulo = String(req.body.titulo || a.titulo).trim().slice(0, 200);
    const asignado = String(req.body.asignado_a || a.asignado_a).trim().slice(0, 150);
    const previos = new Map(a.items.map(i => [i.id, i]));
    // Los pasos que ya existían conservan su avance; los nuevos empiezan sin marcar
    const items = limpiarItemsActividad(req.body.items).map(i => {
      const antes = previos.get(i.id);
      return antes ? { ...i, hecho: antes.hecho, hecho_por: antes.hecho_por, fecha_hecho: antes.fecha_hecho } : { ...i, hecho: false, hecho_por: null, fecha_hecho: null };
    });
    if (!titulo || items.length === 0) return res.status(400).json({ error: 'La actividad necesita título y al menos un paso.' });
    db.query(
      'UPDATE actividades SET titulo = ?, descripcion = ?, asignado_a = ?, fecha_limite = ?, items = ?, fecha_completada = ? WHERE id = ?',
      [titulo, String(req.body.descripcion || '').trim().slice(0, 2000), asignado, fechaLimiteValida(req.body.fecha_limite), JSON.stringify(items), todoHecho(items) ? (a.fecha_completada || new Date()) : null, a.id],
      (errU) => {
        if (errU) return res.status(500).json({ error: 'No se pudo guardar la actividad.' });
        io.to('soporte').emit('actividadesCambio', { asignado_a: asignado, titulo, accion: asignado !== a.asignado_a ? 'asignada' : 'editada' });
        if (asignado !== a.asignado_a) avisos.actividadAsignada(asignado, titulo, req.sesion);
        res.json({ ok: true });
      }
    );
  });
});

// Marcar o desmarcar un paso del checklist
app.put(['/api/actividades/:id/items/:itemId', '/actividades/:id/items/:itemId'], (req, res) => {
  db.query('SELECT * FROM actividades WHERE id = ? LIMIT 1', [req.params.id], (err, filas) => {
    if (err || filas.length === 0) return res.status(404).json({ error: 'Actividad no encontrada.' });
    const a = filaActividad(filas[0]);
    const yo = nombreActor(req);
    // Hay actividades guardadas con el usuario («ana») en lugar del nombre («ANA LOPEZ»): las dos formas son la misma persona
    const esMia = [yo, req.sesion.username].some(n => claveNombre(n) && claveNombre(n) === claveNombre(a.asignado_a));
    if (!esMia && a.creado_por !== yo) return res.status(403).json({ error: 'Solo el técnico asignado puede marcar los pasos.' });
    const paso = a.items.find(i => String(i.id) === String(req.params.itemId));
    if (!paso) return res.status(404).json({ error: 'Paso no encontrado.' });
    paso.hecho = !!req.body.hecho;
    paso.hecho_por = paso.hecho ? yo : null;
    paso.fecha_hecho = paso.hecho ? new Date().toISOString() : null;
    const completa = todoHecho(a.items);
    db.query('UPDATE actividades SET items = ?, fecha_completada = ? WHERE id = ?',
      [JSON.stringify(a.items), completa ? (a.fecha_completada || new Date()) : null, a.id],
      (errU) => {
        if (errU) return res.status(500).json({ error: 'No se pudo guardar el cambio.' });
        io.to('soporte').emit('actividadesCambio', { asignado_a: a.asignado_a, titulo: a.titulo, accion: completa ? 'completada' : 'avance' });
        res.json({ ok: true, completa });
      }
    );
  });
});

app.delete(['/api/actividades/:id', '/actividades/:id'], (req, res) => {
  db.query('SELECT creado_por FROM actividades WHERE id = ? LIMIT 1', [req.params.id], (err, filas) => {
    if (err || filas.length === 0) return res.status(404).json({ error: 'Actividad no encontrada.' });
    if (filas[0].creado_por !== nombreActor(req)) return res.status(403).json({ error: 'Solo quien creó la actividad puede eliminarla.' });
    db.query('DELETE FROM actividades WHERE id = ?', [req.params.id], (errD) => {
      if (errD) return res.status(500).json({ error: 'No se pudo eliminar.' });
      io.to('soporte').emit('actividadesCambio', { accion: 'eliminada' });
      res.json({ ok: true });
    });
  });
});

// ============================================================================
// MÓDULO: ASISTENTE DEL CHAT (consejos editables con imagen, métricas e incidentes masivos)
// ============================================================================
let consejosCache = null; // null = aún no cargado: el chat usa los consejos de fábrica
const parseLista = (v) => { const x = parseJsonSeguro(v); return Array.isArray(x) ? x : []; };
const filaAConsejo = (f) => ({
  id: f.id, clave: f.clave, g: f.grupo, a: f.ambito, si: parseLista(f.frases), libres: parseLista(f.libres),
  tip: f.texto, imagen: !!f.imagen, elem: !!f.solo_elemento, activo: !!f.activo
});
const cargarConsejos = () => new Promise((resolve) => {
  db.query('SELECT * FROM chat_consejos ORDER BY orden, id', (err, filas) => {
    if (err) console.error('Error al cargar consejos del chat:', err.message);
    else consejosCache = filas.map(filaAConsejo).filter(c => c.activo);
    resolve();
  });
});

db.query(`
  CREATE TABLE IF NOT EXISTS chat_consejos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    clave VARCHAR(60) NOT NULL,
    grupo VARCHAR(100) DEFAULT '',
    ambito VARCHAR(100) DEFAULT '',
    frases TEXT,
    libres TEXT,
    texto TEXT NOT NULL,
    imagen VARCHAR(80) NULL,
    solo_elemento TINYINT(1) DEFAULT 0,
    activo TINYINT(1) DEFAULT 1,
    orden INT DEFAULT 0,
    actualizado_por VARCHAR(150) DEFAULT '',
    updated_at DATETIME NULL,
    UNIQUE KEY uq_consejo_clave (clave)
  )
`, (errTabla) => {
  if (errTabla) return console.error('Error al crear/verificar tabla chat_consejos:', errTabla.message);
  // Siembra los consejos de fábrica (sin pisar los que el administrador ya editó)
  const filas = CONSEJOS_BASE.map((c, i) => [c.clave, c.g || '', c.a || '', JSON.stringify(c.si || []), JSON.stringify(c.libres || []), c.tip, c.elem ? 1 : 0, 1, i]);
  db.query('INSERT IGNORE INTO chat_consejos (clave, grupo, ambito, frases, libres, texto, solo_elemento, activo, orden) VALUES ?', [filas], (errSemilla) => {
    if (errSemilla) console.error('Error al sembrar consejos del chat:', errSemilla.message);
    cargarConsejos();
  });
});

db.query(`
  CREATE TABLE IF NOT EXISTS chat_consejo_uso (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(20) NOT NULL,
    consejo_id INT NULL,
    clave VARCHAR(60) DEFAULT '',
    categoria VARCHAR(100) DEFAULT '',
    subcategoria VARCHAR(100) DEFAULT '',
    resultado VARCHAR(12) NULL,
    fecha DATETIME,
    fecha_resultado DATETIME NULL,
    UNIQUE KEY uq_uso_folio (folio),
    INDEX idx_uso_fecha (fecha)
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla chat_consejo_uso:', err.message); });

const haceMinutos = (min) => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });

// Qué consejo se le mostró al cliente y cómo terminó (resuelto con el consejo o escalado al técnico)
const registrarUsoConsejo = (folio, ticket, evaluacion) => {
  if (!evaluacion) return;
  if (evaluacion.consejoId || evaluacion.consejoClave) {
    db.query(
      'INSERT INTO chat_consejo_uso (folio, consejo_id, clave, categoria, subcategoria, fecha) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE consejo_id = VALUES(consejo_id), clave = VALUES(clave), resultado = NULL, fecha_resultado = NULL',
      [String(folio), evaluacion.consejoId || null, evaluacion.consejoClave || '', ticket.categoria || '', ticket.subcategoria || '', obtenerFechaMySQL()],
      (e) => { if (e) console.error('No se pudo registrar el uso del consejo:', e.message); }
    );
  }
  if (evaluacion.evento === 'resuelto' || evaluacion.evento === 'escalado') {
    db.query('UPDATE chat_consejo_uso SET resultado = ?, fecha_resultado = ? WHERE folio = ?',
      [evaluacion.evento.toUpperCase(), obtenerFechaMySQL(), String(folio)],
      (e) => { if (e) console.error('No se pudo registrar el resultado del consejo:', e.message); });
  }
};

// Ajustes del asistente editables desde el panel (horario de atención y umbral de espera)
db.query(`
  CREATE TABLE IF NOT EXISTS chat_config (
    clave VARCHAR(40) PRIMARY KEY,
    valor VARCHAR(1000) NOT NULL
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla chat_config:', err.message); else { db.query('ALTER TABLE chat_config MODIFY valor VARCHAR(1000) NOT NULL', () => cargarConfigAsistente()); } });

function cargarConfigAsistente() {
  db.query('SELECT clave, valor FROM chat_config', (err, filas) => {
    if (err || !Array.isArray(filas)) return;
    const c = {};
    filas.forEach(f => { c[f.clave] = f.valor; });
    aplicarConfigAsistente({
      fueraActivo: c.fueraActivo === undefined ? true : c.fueraActivo !== '0',
      fueraDesde: c.fueraDesde, fueraHasta: c.fueraHasta, umbralEspera: c.umbralEspera,
      diasCerrados: c.diasCerrados || '', festivos: c.festivos || '', urgentes: c.urgentes || ''
    });
  });
}

// Textos que el agente escribió con sus palabras y no coincidieron con ningún consejo (para crear consejos nuevos)
db.query(`
  CREATE TABLE IF NOT EXISTS chat_sin_coincidencia (
    id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(20) NOT NULL,
    categoria VARCHAR(100) DEFAULT '',
    subcategoria VARCHAR(100) DEFAULT '',
    texto VARCHAR(300) NOT NULL,
    fecha DATETIME,
    INDEX idx_sc_fecha (fecha)
  )
`, (err) => { if (err) console.error('Error al crear/verificar tabla chat_sin_coincidencia:', err.message); });

const registrarSinCoincidencia = (folio, ticket, texto) => {
  const limpio = String(texto || '').trim();
  // Los botones empiezan con emoji y siempre tienen consejo: solo interesa lo escrito a mano
  if (limpio.length < 4 || /^\p{Extended_Pictographic}/u.test(limpio)) return;
  db.query('INSERT INTO chat_sin_coincidencia (folio, categoria, subcategoria, texto, fecha) VALUES (?, ?, ?, ?, ?)',
    [String(folio), ticket.categoria || '', ticket.subcategoria || '', limpio.slice(0, 300), obtenerFechaMySQL()],
    (e) => { if (e) console.error('No se pudo registrar el texto sin coincidencia:', e.message); });
};

// Posible incidente masivo: varios tickets abiertos de la misma campaña y categoría en pocos minutos
const INCIDENTE_MINUTOS = parseInt(process.env.INCIDENTE_MINUTOS, 10) || 15;
const INCIDENTE_MINIMO = parseInt(process.env.INCIDENTE_MINIMO, 10) || 3;
const consultarIncidentes = async () => {
  const filas = await consulta(
    `SELECT campana, categoria, COUNT(*) AS total, GROUP_CONCAT(folio ORDER BY id) AS folios, MIN(created_at) AS primero
       FROM tickets
      WHERE created_at >= ? AND COALESCE(tipo_solicitud, '') <> 'CENTINELA' AND LOWER(estatus) NOT LIKE '%cerrado%'
      GROUP BY campana, categoria HAVING COUNT(*) >= ?`,
    [haceMinutos(INCIDENTE_MINUTOS), INCIDENTE_MINIMO]
  );
  return filas.map(f => ({ campana: f.campana, categoria: f.categoria, total: Number(f.total), folios: String(f.folios || '').split(','), primero: f.primero }));
};

// Se llama al crear un ticket: guarda el consejo inicial (si lo hubo) y avisa si ya parece un incidente masivo
const alCrearTicketAsistente = (ticketData) => {
  try {
    const consejo = consejoParaTicket(ticketData, consejosCache || undefined);
    if (consejo) registrarUsoConsejo(ticketData.folio, ticketData, { consejoId: consejo.id || null, consejoClave: consejo.clave });
    consultarIncidentes().then(grupos => {
      const g = grupos.find(x => x.campana === ticketData.campana && x.categoria === ticketData.categoria);
      if (g) io.to('soporte').emit('incidenteMasivo', g); // folios y campañas de varias personas: solo soporte
    }).catch(() => {});
  } catch (e) { console.error('Error en el asistente al crear ticket:', e.message); }
};

// Casos urgentes que llegaron fuera de horario y todavía no tienen técnico ni están cerrados
app.get(['/api/asistente/urgentes'], requireAdmin, async (req, res) => {
  try {
    const filas = await consulta(
      `SELECT t.folio, t.creador, t.campana, t.categoria, t.subcategoria, MAX(a.valor_nuevo) AS motivo
         FROM tickets t JOIN auditoria_tickets a ON a.folio = t.folio AND a.accion = 'URGENTE_FUERA_HORARIO'
        WHERE LOWER(t.estatus) NOT LIKE '%cerrado%' AND (t.tecnico IS NULL OR t.tecnico = '' OR t.tecnico = 'Sin Asignar')
        GROUP BY t.id, t.folio, t.creador, t.campana, t.categoria, t.subcategoria ORDER BY t.id DESC LIMIT 20`);
    res.json(filas);
  } catch (e) { res.status(500).json({ error: 'No se pudieron consultar los casos urgentes.' }); }
});

app.get(['/api/asistente/incidentes'], requireAdmin, async (req, res) => {
  try { res.json(await consultarIncidentes()); }
  catch (e) { res.status(500).json({ error: 'No se pudieron consultar los incidentes.' }); }
});

app.get(['/api/asistente/config'], requireAdmin, (req, res) => {
  const v = ventanaFueraDeHorario();
  res.json({ fueraActivo: v.activo, fueraDesde: v.desde, fueraHasta: v.hasta, umbralEspera: umbralEsperaActual(),
    diasCerrados: v.diasCerrados, festivos: v.festivos, urgentes: String(obtenerConfigAsistente().urgentes || '') });
});

app.put(['/api/asistente/config'], requireAdmin, async (req, res) => {
  const b = req.body || {};
  const hora = (x) => { const n = parseInt(x, 10); return Number.isInteger(n) && n >= 0 && n <= 23 ? n : null; };
  const desde = hora(b.fueraDesde), hasta = hora(b.fueraHasta);
  const umbral = parseInt(b.umbralEspera, 10);
  if (desde === null || hasta === null) return res.status(400).json({ error: 'Las horas deben estar entre 0 y 23.' });
  if (!(umbral >= 1 && umbral <= 500)) return res.status(400).json({ error: 'El umbral de espera debe estar entre 1 y 500 solicitudes.' });
  const dias = [...new Set((Array.isArray(b.diasCerrados) ? b.diasCerrados : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  const festivos = [...new Set((Array.isArray(b.festivos) ? b.festivos : []).map(String).filter(f => /^\d{4}-\d{2}-\d{2}$/.test(f)))].sort().slice(0, 60);
  const urgentes = String(b.urgentes || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 20).join(',').slice(0, 500);
  try {
    const guardar = [['fueraActivo', b.fueraActivo === false ? '0' : '1'], ['fueraDesde', String(desde)], ['fueraHasta', String(hasta)], ['umbralEspera', String(umbral)],
      ['diasCerrados', dias.join(',')], ['festivos', festivos.join(',')], ['urgentes', urgentes]];
    for (const [k, val] of guardar) {
      await consulta('INSERT INTO chat_config (clave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)', [k, val]);
    }
    aplicarConfigAsistente({ fueraActivo: b.fueraActivo !== false, fueraDesde: desde, fueraHasta: hasta, umbralEspera: umbral, diasCerrados: dias.join(','), festivos: festivos.join(','), urgentes });
    registrarAuditoria('AJUSTES', nombreActor(req), 'CONFIG_ASISTENTE', [{ campo: 'horario', anterior: null, nuevo: `${b.fueraActivo === false ? 'sin cierre por horario' : `${desde}:00 a ${hasta}:00`}, espera ${umbral}` }]);
    res.json({ message: 'Ajustes guardados' });
  } catch (e) { res.status(500).json({ error: 'No se pudieron guardar los ajustes.' }); }
});

app.get(['/api/asistente/sin-coincidencia'], requireAdmin, async (req, res) => {
  try {
    const dias = Math.max(1, Math.min(365, parseInt(req.query.dias, 10) || 30));
    const filas = await consulta(
      `SELECT MIN(texto) AS texto, COUNT(*) AS veces, MAX(categoria) AS categoria, MAX(subcategoria) AS subcategoria, MAX(fecha) AS ultima
         FROM chat_sin_coincidencia WHERE fecha >= ? GROUP BY LOWER(texto) ORDER BY veces DESC, ultima DESC LIMIT 40`, [haceMinutos(dias * 1440)]);
    res.json(filas.map(f => ({ ...f, veces: Number(f.veces) })));
  } catch (e) { res.status(500).json({ error: 'No se pudieron consultar los textos sin coincidencia.' }); }
});

app.post(['/api/asistente/sin-coincidencia/descartar'], requireAdmin, async (req, res) => {
  const texto = String((req.body && req.body.texto) || '').trim();
  if (!texto) return res.status(400).json({ error: 'Indica el texto a descartar.' });
  try {
    await consulta('DELETE FROM chat_sin_coincidencia WHERE LOWER(texto) = LOWER(?)', [texto]);
    res.json({ message: 'Descartado' });
  } catch (e) { res.status(500).json({ error: 'No se pudo descartar.' }); }
});

// Simulador: recorre el chat con un ticket ficticio, sin guardar nada ni crear folios
app.post(['/api/asistente/simular'], requireAdmin, (req, res) => {
  try {
    const b = req.body || {};
    const ticket = {
      folio: 'SIMULACION', equipo: 'SIM-01', campana: 'Prueba', creador: 'Simulador', tecnico: 'Sin Asignar',
      categoria: String(b.categoria || '').slice(0, 100), subcategoria: String(b.subcategoria || '').slice(0, 100),
      elemento: String(b.elemento || '').slice(0, 150), tipo_solicitud: ''
    };
    const mensajes = Array.isArray(b.mensajes) ? b.mensajes.slice(0, 12).map(m => String(m || '').slice(0, 300)) : [];
    const transcripcion = [];
    let primero = obtenerFlujoPreguntas(ticket, null, { consejos: consejosCache })[0];
    const abierto = consejoParaTicket(ticket, consejosCache);
    transcripcion.push({ rol: 'sistema', texto: primero, consejoId: abierto && abierto.id ? abierto.id : null });
    let pasos = 1;
    let ultimoSistema = primero;
    let cerrado = false;
    for (const texto of mensajes) {
      transcripcion.push({ rol: 'cliente', texto });
      const ev = evaluarSiguienteRespuestaChat(ticket, 'Simulador', texto, pasos, null, { consejos: consejosCache, ultimoSistema });
      if (!ev || !ev.textoRespuesta) continue;
      transcripcion.push({ rol: 'sistema', texto: ev.textoRespuesta, consejoId: ev.consejoId || null, sinConsejo: !!ev.sinConsejo });
      ultimoSistema = ev.textoRespuesta;
      if (!/Confirmas que ya funciona/i.test(ev.textoRespuesta)) pasos++;
      if (ev.cerrarTicket) { cerrado = true; break; }
    }
    res.json({ transcripcion, cerrado });
  } catch (e) { errorServidor(res, e); }
});

app.get(['/api/asistente/metricas'], requireAdmin, async (req, res) => {
  try {
    const dias = Math.max(0, Math.min(365, parseInt(req.query.dias, 10) || 30));
    const desde = dias ? haceMinutos(dias * 1440) : '2000-01-01 00:00:00';
    const num = (f) => ({ ...f, total: Number(f.total), resueltos: Number(f.resueltos || 0), escalados: Number(f.escalados || 0) });
    const [resumen] = await consulta(
      `SELECT COUNT(*) AS total, SUM(resultado = 'RESUELTO') AS resueltos, SUM(resultado = 'ESCALADO') AS escalados FROM chat_consejo_uso WHERE fecha >= ?`, [desde]);
    const porSubcategoria = await consulta(
      `SELECT categoria, subcategoria, COUNT(*) AS total, SUM(resultado = 'RESUELTO') AS resueltos, SUM(resultado = 'ESCALADO') AS escalados
         FROM chat_consejo_uso WHERE fecha >= ? GROUP BY categoria, subcategoria ORDER BY total DESC`, [desde]);
    const porConsejo = await consulta(
      `SELECT u.clave, c.id AS consejo_id, c.grupo, c.texto, COUNT(*) AS total, SUM(u.resultado = 'RESUELTO') AS resueltos, SUM(u.resultado = 'ESCALADO') AS escalados
         FROM chat_consejo_uso u LEFT JOIN chat_consejos c ON c.clave = u.clave WHERE u.fecha >= ?
        GROUP BY u.clave, c.id, c.grupo, c.texto ORDER BY total DESC LIMIT 60`, [desde]);
    // Tickets que se cerraron solos por haberse creado fuera de horario
    let fueraHorario = 0;
    try {
      const [fh] = await consulta("SELECT COUNT(*) AS n FROM tickets WHERE resolucion LIKE 'Cerrado automáticamente: solicitud creada%' AND created_at >= ?", [desde]);
      fueraHorario = Number(fh && fh.n) || 0;
    } catch (e) { /* si falla, solo no se muestra el dato */ }
    // A qué hora del día se resuelve más solo (hora de México en que se mostró el consejo)
    let porHora = [], reincidentes = [], cerradosHorario = [];
    try {
      porHora = (await consulta(
        `SELECT HOUR(fecha) AS hora, COUNT(*) AS total, SUM(resultado = 'RESUELTO') AS resueltos, SUM(resultado = 'ESCALADO') AS escalados
           FROM chat_consejo_uso WHERE fecha >= ? GROUP BY HOUR(fecha) ORDER BY hora`, [desde])).map(f => ({ ...num(f), hora: Number(f.hora) }));
    } catch (e) { /* dato opcional */ }
    try {
      // Equipos que vuelven a reportar la misma falla: candidatos a cambio de equipo o a una causa de fondo
      reincidentes = (await consulta(
        `SELECT equipo, categoria, subcategoria, COUNT(*) AS veces, MAX(folio) AS ultimo
           FROM tickets WHERE created_at >= ? AND equipo IS NOT NULL AND equipo NOT IN ('', 'Ninguno') AND COALESCE(tipo_solicitud, '') <> 'CENTINELA'
            AND (resolucion IS NULL OR resolucion NOT LIKE 'Cerrado automáticamente: solicitud creada%')
          GROUP BY equipo, categoria, subcategoria HAVING COUNT(*) >= 3 ORDER BY veces DESC LIMIT 10`, [desde])).map(f => ({ ...f, veces: Number(f.veces) }));
    } catch (e) { /* dato opcional */ }
    try {
      cerradosHorario = await consulta(
        `SELECT folio, creador, campana, equipo, categoria, subcategoria, created_at FROM tickets
          WHERE resolucion LIKE 'Cerrado automáticamente: solicitud creada%' AND created_at >= ? ORDER BY id DESC LIMIT 25`, [desde]);
    } catch (e) { /* dato opcional */ }
    res.json({ dias, fueraHorario, porHora, reincidentes, cerradosHorario, resumen: num(resumen || { total: 0 }), porSubcategoria: porSubcategoria.map(num), porConsejo: porConsejo.map(num) });
  } catch (e) {
    console.error('Error en métricas del asistente:', e.message);
    res.status(500).json({ error: 'No se pudieron calcular las métricas.' });
  }
});

const listaFrases = (v) => (Array.isArray(v) ? v : String(v || '').split(','))
  .map(x => sinAcentos(x)).filter(Boolean).slice(0, 30).map(x => x.slice(0, 120));
const ambitoValido = (v) => String(v || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
const filaAdminConsejo = (f) => ({
  id: f.id, clave: f.clave, grupo: f.grupo, ambito: f.ambito, frases: parseLista(f.frases), libres: parseLista(f.libres),
  texto: f.texto, imagen: !!f.imagen, soloElemento: !!f.solo_elemento, activo: !!f.activo, base: String(f.clave).startsWith('base-'),
  actualizadoPor: f.actualizado_por || '', actualizado: f.updated_at
});

app.get(['/api/asistente/consejos'], requireAdmin, (req, res) => {
  db.query('SELECT * FROM chat_consejos ORDER BY grupo, orden, id', (err, filas) => {
    if (err) return res.status(500).json({ error: 'No se pudieron cargar los consejos.' });
    res.json(filas.map(filaAdminConsejo));
  });
});

app.post(['/api/asistente/consejos'], requireAdmin, (req, res) => {
  const texto = String(req.body.texto || '').trim().slice(0, 2000);
  const frases = listaFrases(req.body.frases);
  const libres = listaFrases(req.body.libres);
  if (!texto) return res.status(400).json({ error: 'Escribe el texto del consejo.' });
  if (frases.length === 0 && libres.length === 0) return res.status(400).json({ error: 'Indica al menos una frase que active el consejo.' });
  db.query(
    'INSERT INTO chat_consejos (clave, grupo, ambito, frases, libres, texto, solo_elemento, activo, orden, actualizado_por, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 999, ?, ?)',
    [`custom-${Date.now().toString(36)}`, String(req.body.grupo || 'Personalizados').trim().slice(0, 100), ambitoValido(req.body.ambito), JSON.stringify(frases), JSON.stringify(libres), texto, req.body.soloElemento ? 1 : 0, nombreActor(req), obtenerFechaMySQL()],
    (err, r) => {
      if (err) return res.status(500).json({ error: 'No se pudo crear el consejo.' });
      cargarConsejos();
      res.json({ id: r.insertId });
    }
  );
});

app.put(['/api/asistente/consejos/:id'], requireAdmin, (req, res) => {
  const texto = String(req.body.texto || '').trim().slice(0, 2000);
  if (!texto) return res.status(400).json({ error: 'El consejo no puede quedar vacío.' });
  const frases = listaFrases(req.body.frases);
  const libres = listaFrases(req.body.libres);
  db.query(
    'UPDATE chat_consejos SET texto = ?, frases = ?, libres = ?, ambito = ?, grupo = ?, activo = ?, actualizado_por = ?, updated_at = ? WHERE id = ?',
    [texto, JSON.stringify(frases), JSON.stringify(libres), ambitoValido(req.body.ambito), String(req.body.grupo || '').trim().slice(0, 100), req.body.activo === false ? 0 : 1, nombreActor(req), obtenerFechaMySQL(), req.params.id],
    (err, r) => {
      if (err) return res.status(500).json({ error: 'No se pudo guardar el consejo.' });
      if (!r.affectedRows) return res.status(404).json({ error: 'Consejo no encontrado.' });
      cargarConsejos();
      res.json({ ok: true });
    }
  );
});

const borrarArchivoConsejo = (nombre) => { if (nombre) fs.promises.unlink(path.join(UPLOADS_DIR, nombre)).catch(() => {}); };

app.delete(['/api/asistente/consejos/:id'], requireAdmin, (req, res) => {
  db.query('SELECT clave, imagen FROM chat_consejos WHERE id = ? LIMIT 1', [req.params.id], (err, filas) => {
    if (err || filas.length === 0) return res.status(404).json({ error: 'Consejo no encontrado.' });
    if (String(filas[0].clave).startsWith('base-')) return res.status(400).json({ error: 'Los consejos de fábrica no se eliminan; desactívalos si no quieres usarlos.' });
    db.query('DELETE FROM chat_consejos WHERE id = ?', [req.params.id], (errD) => {
      if (errD) return res.status(500).json({ error: 'No se pudo eliminar.' });
      borrarArchivoConsejo(filas[0].imagen);
      cargarConsejos();
      res.json({ ok: true });
    });
  });
});

// Imagen del consejo (una por consejo): png, jpg, gif o webp de hasta 2 MB
const IMAGENES_CONSEJO = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const IMAGEN_CONSEJO_MAX = 2 * 1024 * 1024;
const rawImagenConsejo = express.raw({ type: () => true, limit: IMAGEN_CONSEJO_MAX });
const firmaImagenValida = (b, ext) => {
  if (ext === '.png') return b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (ext === '.jpg' || ext === '.jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (ext === '.gif') return b.slice(0, 3).toString() === 'GIF';
  if (ext === '.webp') return b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP';
  return false;
};

app.post(['/api/asistente/consejos/:id/imagen'], requireAdmin, (req, res, next) => {
  rawImagenConsejo(req, res, (err) => {
    if (err) return res.status(err.status === 413 ? 413 : 400).json({ error: err.status === 413 ? 'La imagen supera 2 MB.' : 'No se pudo leer la imagen.' });
    next();
  });
}, async (req, res) => {
  try {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) return res.status(400).json({ error: 'El archivo está vacío.' });
    let nombre = '';
    try { nombre = decodeURIComponent(String(req.headers['x-nombre-archivo'] || '')); } catch (e) { /* nombre inválido */ }
    const ext = path.extname(path.basename(nombre)).toLowerCase();
    if (!IMAGENES_CONSEJO[ext] || !firmaImagenValida(buffer, ext)) return res.status(400).json({ error: 'Usa una imagen PNG, JPG, GIF o WEBP.' });
    const filas = await consulta('SELECT imagen FROM chat_consejos WHERE id = ? LIMIT 1', [req.params.id]);
    if (filas.length === 0) return res.status(404).json({ error: 'Consejo no encontrado.' });
    const archivo = `consejo-${crypto.randomBytes(12).toString('hex')}${ext}`;
    await fs.promises.writeFile(path.join(UPLOADS_DIR, archivo), buffer);
    await consulta('UPDATE chat_consejos SET imagen = ?, actualizado_por = ?, updated_at = ? WHERE id = ?', [archivo, nombreActor(req), obtenerFechaMySQL(), req.params.id]);
    borrarArchivoConsejo(filas[0].imagen);
    await cargarConsejos();
    res.json({ ok: true });
  } catch (e) {
    console.error('Error al guardar imagen de consejo:', e.message);
    res.status(500).json({ error: 'No se pudo guardar la imagen.' });
  }
});

app.delete(['/api/asistente/consejos/:id/imagen'], requireAdmin, async (req, res) => {
  try {
    const filas = await consulta('SELECT imagen FROM chat_consejos WHERE id = ? LIMIT 1', [req.params.id]);
    if (filas.length === 0) return res.status(404).json({ error: 'Consejo no encontrado.' });
    await consulta('UPDATE chat_consejos SET imagen = NULL WHERE id = ?', [req.params.id]);
    borrarArchivoConsejo(filas[0].imagen);
    await cargarConsejos();
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'No se pudo quitar la imagen.' }); }
});

// La imagen la ve cualquier usuario con sesión (la muestra el chat al cliente)
app.get(['/api/asistente/consejos/:id/imagen'], async (req, res) => {
  try {
    const filas = await consulta('SELECT imagen FROM chat_consejos WHERE id = ? LIMIT 1', [req.params.id]);
    const archivo = filas[0] && filas[0].imagen;
    if (!archivo || path.basename(archivo) !== archivo) return res.status(404).end();
    const ruta = path.join(UPLOADS_DIR, archivo);
    if (!fs.existsSync(ruta)) return res.status(404).end();
    res.setHeader('Content-Type', IMAGENES_CONSEJO[path.extname(archivo).toLowerCase()] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    fs.createReadStream(ruta).on('error', () => res.end()).pipe(res);
  } catch (e) { res.status(500).end(); }
});

// ============================================================================
// MÓDULO: BUZÓN DE SUGERENCIAS Y REPORTE DE ERRORES (FEEDBACK DEL PORTAL)
// ============================================================================
app.get(['/api/buzon', '/buzon', '/CTI/api/buzon'], (req, res) => {
  const esAdminSesion = req.sesion && req.sesion.nivel === 'ADMINISTRADOR';
  const consulta = esAdminSesion
    ? ['SELECT * FROM buzon_sugerencias ORDER BY id DESC', []]
    : ['SELECT * FROM buzon_sugerencias WHERE LOWER(username) = ? ORDER BY id DESC', [String((req.sesion && req.sesion.username) || '').toLowerCase()]];
  db.query(consulta[0], consulta[1], (err, results) => {
    if (err) return errorServidor(res, err);
    res.json(results);
  });
});

app.post(['/api/buzon', '/buzon', '/CTI/api/buzon'], (req, res) => {
  const { campana, tipo, mensaje } = req.body || {};
  // Quién escribe sale de la sesión, no de lo que mande el navegador
  const usuario = (req.sesion && req.sesion.nombre) || 'Anónimo';
  const username = (req.sesion && req.sesion.username) || '';
  if (!mensaje || !String(mensaje).trim()) {
    return res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
  }
  const fechaHora = obtenerFechaMySQL();
  const sql = `
    INSERT INTO buzon_sugerencias (usuario, username, campana, tipo, mensaje, estatus, fecha_creacion) 
    VALUES (?, ?, ?, ?, ?, 'PENDIENTE', ?)
  `;
  db.query(sql, [
    usuario || 'Anónimo', 
    username || '', 
    campana || 'General', 
    tipo || 'SUGERENCIA', 
    String(mensaje).trim(), 
    fechaHora
  ], (err, result) => {
    if (err) return errorServidor(res, err);
    avisarBuzon('nuevoFeedbackBuzon', username, { id: result.insertId, usuario, tipo });
    res.json({ success: true, id: result.insertId, fecha_creacion: fechaHora });
  });
});

app.put(['/api/buzon/:id', '/buzon/:id', '/CTI/api/buzon/:id'], (req, res) => {
  const { estatus, respuesta_admin } = req.body;
  db.query(
    'UPDATE buzon_sugerencias SET estatus = ?, respuesta_admin = ? WHERE id = ?',
    [estatus || 'REVISADO', respuesta_admin || '', req.params.id],
    (err) => {
      if (err) return errorServidor(res, err);
      // Avisos a soporte y a quien escribió el comentario, nunca a los demás
      db.query('SELECT username, tipo FROM buzon_sugerencias WHERE id = ? LIMIT 1', [req.params.id], (errSel, filas) => {
        const fila = !errSel && filas && filas.length > 0 ? filas[0] : null;
        avisarBuzon('actualizacionBuzon', fila && fila.username);
        if (fila && fila.username) {
          avisarBuzon('buzonRespondido', fila.username, { username: fila.username, tipo: fila.tipo, estatus: estatus || 'REVISADO', conRespuesta: !!respuesta_admin });
          avisos.buzonRespondido(fila, estatus || 'REVISADO', !!respuesta_admin);
        }
      });
      res.json({ success: true, message: 'Registro del buzón actualizado' });
    }
  );
});

app.delete(['/api/buzon/:id', '/buzon/:id', '/CTI/api/buzon/:id'], (req, res) => {
  db.query('DELETE FROM buzon_sugerencias WHERE id = ?', [req.params.id], (err) => {
    if (err) return errorServidor(res, err);
    res.json({ success: true, message: 'Registro eliminado' });
  });
});

// Manejo de estáticos y rutas bajo el subdirectorio /CTI
// Una ruta de la API que no existe responde en JSON (si no, el portal recibiría la página de inicio en lugar de datos)
app.use(['/api', '/CTI/api'], (req, res) => res.status(404).json({ error: 'No se encontró lo que se pidió.' }));

// Vite pone en el nombre de cada archivo de /assets un código que cambia con su contenido: se pueden guardar un año en el
// navegador. index.html se revisa siempre, así una versión nueva llega en cuanto se despliega.
const DIST = path.join(__dirname, 'dist');
app.use('/CTI/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y', index: false }));
// Un archivo de una versión anterior ya no existe: 404 (el portal lo detecta y se recarga), no la página de inicio
app.use('/CTI/assets', (req, res) => res.status(404).type('txt').set('Cache-Control', 'no-store').send('No encontrado'));
app.use('/CTI', express.static(DIST, { setHeaders: (res, archivo) => { if (archivo.endsWith('.html')) res.set('Cache-Control', 'no-cache'); } }));

app.get(/^\/CTI\/?.*/, (req, res) => {
  res.sendFile(path.join(DIST, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
});

// Redirigir la raíz y la ruta antigua hacia /CTI/
app.get(['/', '/SAV_tiV2', '/SAV_tiV2/'], (req, res) => {
  res.redirect('/CTI/');
});

// ============================================================================
// ERRORES Y LIMPIEZA PERIÓDICA
// ============================================================================
// Cualquier error que no se haya atendido responde en JSON y sin detalles internos (nunca se muestra el stack al cliente).
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const esJsonInvalido = err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError);
  const status = esJsonInvalido ? 400 : (err && err.status >= 400 && err.status < 500 ? err.status : 500);
  if (status === 500) console.error(`Error no controlado en ${req.method} ${req.path}:`, err && err.stack ? err.stack : err);
  res.status(status).json({ error: status === 400 ? 'La solicitud no tiene un formato válido.' : status === 413 ? 'El contenido enviado es demasiado grande.' : status === 500 ? 'Error en el servidor.' : 'No se pudo procesar la solicitud.' });
});
// Una promesa rechazada sin atender no debe tumbar el portal: se deja constancia en el log y se sigue.
process.on('unhandledRejection', (motivo) => console.error('Promesa rechazada sin atender:', motivo && motivo.stack ? motivo.stack : motivo));

// Limpieza diaria de lo que ya no sirve: textos sin coincidencia viejos y archivos adjuntos sin registro en la base.
// También los avisos de la campana con más de 60 días. No toca tickets, chats, encuestas ni auditoría.
const DIAS_SIN_COINCIDENCIA = parseInt(process.env.LIMPIEZA_DIAS_SIN_COINCIDENCIA, 10) || 180;
const limpiezaPeriodica = async () => {
  try {
    const r = await consulta('DELETE FROM chat_sin_coincidencia WHERE fecha < ?', [haceMinutos(DIAS_SIN_COINCIDENCIA * 1440)]);
    if (r && r.affectedRows) console.log(`Limpieza: ${r.affectedRows} textos sin coincidencia con más de ${DIAS_SIN_COINCIDENCIA} días eliminados.`);
  } catch (e) { console.error('Limpieza de textos sin coincidencia falló:', e.message); }
  try { await avisos.limpiarViejas(haceMinutos(avisos.DIAS_CONSERVAR * 1440)); } catch (e) { console.error('Limpieza de avisos viejos falló:', e.message); }
  try {
    const registrados = await consulta('SELECT nombre_archivo FROM ticket_adjuntos');
    // Si la consulta no devuelve una lista no se borra nada: mejor dejar un archivo de más que perder uno válido
    if (!Array.isArray(registrados)) return;
    const enBd = new Set(registrados.map(f => f.nombre_archivo));
    const limite = Date.now() - 2 * 24 * 60 * 60 * 1000; // solo archivos de más de 2 días (un adjunto recién subido puede estar a medio registrar)
    let borrados = 0;
    for (const nombre of await fs.promises.readdir(UPLOADS_DIR)) {
      if (enBd.has(nombre) || !/^[0-9a-f]{32}\.[a-z0-9]{2,5}$/.test(nombre)) continue;
      const ruta = path.join(UPLOADS_DIR, nombre);
      const info = await fs.promises.stat(ruta);
      if (info.isFile() && info.mtimeMs < limite) { await fs.promises.unlink(ruta); borrados++; }
    }
    if (borrados) console.log(`Limpieza: ${borrados} archivos adjuntos huérfanos eliminados.`);
  } catch (e) { if (e.code !== 'ENOENT') console.error('Limpieza de adjuntos huérfanos falló:', e.message); }
};
if (process.env.LIMPIEZA_AUTOMATICA !== 'false') {
  setTimeout(limpiezaPeriodica, 10 * 60 * 1000).unref();
  setInterval(limpiezaPeriodica, 24 * 60 * 60 * 1000).unref();
}

const PORT = process.env.PORT || 80;
server.listen(PORT, () => console.log(`Servidor en tiempo real corriendo en el puerto ${PORT}`));
