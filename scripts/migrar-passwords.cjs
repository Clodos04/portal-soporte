#!/usr/bin/env node
// Convierte a bcrypt, de una sola vez, las contraseñas que sigan en texto plano en la tabla `usuarios`.
// El servidor ya convierte la de cada persona cuando inicia sesión (handleLogin en server.cjs); este script
// cubre a quien no ha entrado desde entonces, incluidos los usuarios inactivos.
//
// Uso, desde la carpeta del portal:
//   node scripts/migrar-passwords.cjs             simula (igual que --simular): cuenta y lista id y usuario; no escribe
//   node scripts/migrar-passwords.cjs --aplicar   convierte las pendientes dentro de una transacción
//
// Se conecta con DB_HOST, DB_USER, DB_PASSWORD, DB_NAME y DB_PORT (del entorno o del .env del portal).
// ANTES de --aplicar haz un respaldo de la base: un hash bcrypt no se puede volver a texto plano.
// Es idempotente: lo que ya es hash bcrypt no se toca, así que se puede correr más de una vez.
// Nunca imprime contraseñas, hashes ni los datos de conexión.
const path = require('path');
const { esHashBcrypt, hashPassword } = require('../passwords.cjs');

const LIMITE_BYTES_BCRYPT = 72; // bcrypt solo usa los primeros 72 bytes (UTF-8) de la contraseña
const LARGO_HASH_BCRYPT = 60; // un hash bcrypt completo mide 60 caracteres
const TIPOS_TEXTO = ['char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext'];

const SQL_COLUMNA = "SELECT DATA_TYPE AS tipo, CHARACTER_MAXIMUM_LENGTH AS largo FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios' AND COLUMN_NAME = 'password'";
const SQL_MOTOR = "SELECT ENGINE AS motor FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuarios'";
const SQL_USUARIOS = 'SELECT id, username, password, estatus FROM usuarios ORDER BY id';
const SQL_BLOQUEAR = 'SELECT id, password FROM usuarios WHERE id IN (?) FOR UPDATE';
const SQL_ACTUALIZAR = 'UPDATE usuarios SET password = ? WHERE id = ? AND password = ?';

// Errores propios: su mensaje es seguro de mostrar (no trae datos de la base)
class ErrorMigracion extends Error {}

// ----------------------------------------------------------------------------------------------
// Lógica pura (sin base de datos): recibe las filas de `usuarios` y decide qué contraseñas convertir.
// Sigue la misma regla que el servidor (esHashBcrypt de passwords.cjs):
//   - hash bcrypt ($2a$, $2b$, $2y$)  -> ya está bien; no se toca
//   - NULL o vacía                    -> no se toca: el login ya la rechaza, y convertirla haría válida
//                                        la contraseña "null" o la cadena vacía
//   - un valor que no es texto        -> no se toca y se reporta (la columna no sería de texto)
//   - cualquier otro texto            -> se convierte tal cual, sin recortar espacios: el login lo compara exacto
// Solo devuelve id y usuario de cada fila, nunca la contraseña.
// ----------------------------------------------------------------------------------------------
const planificarMigracion = (filas) => {
  const plan = {
    total: 0,
    aMigrar: [], // { id, username, inactivo, excedeLimite }
    yaHasheadas: 0,
    sinPassword: [],
    noTexto: [],
    excedenLimite: [],
    hashesIncompletos: [], // parecen bcrypt pero no miden 60 caracteres: con ellos nadie puede entrar
    inactivos: 0
  };
  for (const fila of Array.isArray(filas) ? filas : []) {
    if (!fila) continue;
    plan.total++;
    const { id, username, password, estatus } = fila;
    const usuario = { id, username };
    if (password === null || password === undefined || password === '') {
      plan.sinPassword.push(usuario);
    } else if (typeof password !== 'string') {
      plan.noTexto.push(usuario);
    } else if (esHashBcrypt(password)) {
      plan.yaHasheadas++;
      if (password.length !== LARGO_HASH_BCRYPT) plan.hashesIncompletos.push(usuario);
    } else {
      // El login solo deja entrar a estatus = "ACTIVO"; los demás también se convierten por si se reactivan
      const inactivo = String(estatus === null || estatus === undefined ? '' : estatus).trim().toUpperCase() !== 'ACTIVO';
      const excedeLimite = Buffer.byteLength(password, 'utf8') > LIMITE_BYTES_BCRYPT;
      plan.aMigrar.push({ ...usuario, inactivo, excedeLimite });
      if (inactivo) plan.inactivos++;
      if (excedeLimite) plan.excedenLimite.push(usuario);
    }
  }
  return plan;
};

const AYUDA = [
  'Uso: node scripts/migrar-passwords.cjs [--simular | --aplicar]',
  '  --simular   (predeterminado) cuenta y lista, solo con id y usuario, las contraseñas en texto plano. No escribe nada.',
  '  --aplicar   las convierte a bcrypt dentro de una transacción. Haz un respaldo antes.'
].join('\n');

const leerModo = (args = []) => {
  if (args.some(a => a === '--ayuda' || a === '--help' || a === '-h')) return 'ayuda';
  const desconocidas = args.filter(a => a !== '--simular' && a !== '--aplicar');
  if (desconocidas.length) throw new ErrorMigracion(`Opción desconocida: ${desconocidas.join(' ')}`);
  if (args.includes('--simular') && args.includes('--aplicar')) throw new ErrorMigracion('Usa --simular o --aplicar, no las dos.');
  return args.includes('--aplicar') ? 'aplicar' : 'simular';
};

// La columna debe guardar el hash completo y entregarlo como texto (mysql2 entrega las binarias como Buffer
// y el servidor ya no las reconocería como hash: nadie podría entrar). Devuelve null si está bien.
const problemaColumna = (columna) => {
  if (!columna) return 'no se encontró la columna usuarios.password en esta base.';
  const tipo = String(columna.tipo || '').toLowerCase();
  if (!TIPOS_TEXTO.includes(tipo)) {
    return `la columna usuarios.password es de tipo ${tipo || 'desconocido'} y debe ser de texto (CHAR, VARCHAR o TEXT): ` +
      'el servidor solo reconoce un hash bcrypt guardado como texto.';
  }
  const largo = columna.largo === null || columna.largo === undefined ? null : Number(columna.largo);
  if (largo !== null && largo < LARGO_HASH_BCRYPT) {
    return `la columna usuarios.password admite ${largo} caracteres y un hash bcrypt mide ${LARGO_HASH_BCRYPT}: ` +
      'MySQL lo cortaría y esas personas ya no podrían entrar. Amplíala primero (por ejemplo a VARCHAR(255), ' +
      'con el mismo NULL/NOT NULL que tiene hoy).';
  }
  return null;
};

// ----------------------------------------------------------------------------------------------
// Lo que se imprime: solo id y usuario, nunca contraseñas ni hashes
// ----------------------------------------------------------------------------------------------
const AVISO_RESPALDO = [
  '==============================================================================',
  ' ANTES DE --aplicar HAZ UN RESPALDO DE LA BASE. Un hash bcrypt no se puede volver',
  ' a texto plano: el respaldo es la única forma de deshacer el cambio.',
  '   Solo la tabla: mysqldump --single-transaction -h HOST -P PUERTO -u USUARIO -p BASE usuarios > usuarios_antes_de_bcrypt.sql',
  '   Base completa: scripts/respaldo-mysql.sh o phpMyAdmin > Exportar (ver docs/RESPALDOS-Y-MONITOREO.md)',
  '=============================================================================='
];

// Un nombre de usuario con caracteres de control podría alterar la terminal: se muestran como "?"
const paraConsola = (texto) => String(texto === null || texto === undefined ? '(sin usuario)' : texto).replace(/\p{Cc}/gu, '?');
const listar = (usuarios) => usuarios.map(u => `  id ${String(u.id).padEnd(7)} ${paraConsola(u.username)}`);
const renglon = (etiqueta, n, nota = '') => `  ${etiqueta.padEnd(36)}${String(n).padStart(6)}${nota}`;

const lineasResumen = (plan) => {
  const l = [
    `Usuarios revisados: ${plan.total}`,
    renglon('Ya protegidas con bcrypt:', plan.yaHasheadas),
    renglon('En texto plano (pendientes):', plan.aMigrar.length, plan.inactivos ? `   (${plan.inactivos} de usuarios inactivos)` : ''),
    renglon('Sin contraseña (NULL o vacía):', plan.sinPassword.length, plan.sinPassword.length ? '   no se tocan' : '')
  ];
  if (plan.noTexto.length) l.push(renglon('Guardadas en un formato que no es texto:', plan.noTexto.length, '   no se tocan'));
  if (plan.aMigrar.length) {
    l.push('', 'Pendientes de convertir (id y usuario; los inactivos también, por si se reactivan):', ...listar(plan.aMigrar));
  }
  if (plan.sinPassword.length) {
    l.push('', 'Sin contraseña: hoy no pueden iniciar sesión y no se tocan. Si deben entrar, asígnales una desde Usuarios:', ...listar(plan.sinPassword));
  }
  if (plan.excedenLimite.length) {
    l.push('', `Aviso: estas contraseñas miden más de ${LIMITE_BYTES_BCRYPT} bytes y bcrypt solo usa los primeros ${LIMITE_BYTES_BCRYPT}.`,
      'Se convierten igual que lo haría el login, pero conviene pedirles que la cambien por una más corta:', ...listar(plan.excedenLimite));
  }
  if (plan.hashesIncompletos.length) {
    l.push('', `Aviso: estos hashes bcrypt no miden ${LARGO_HASH_BCRYPT} caracteres (parecen cortados) y con ellos nadie puede entrar.`,
      'No se tocan; asígnales una contraseña nueva desde Usuarios:', ...listar(plan.hashesIncompletos));
  }
  if (plan.noTexto.length) {
    l.push('', 'Aviso: estas filas no guardan la contraseña como texto (¿columna binaria?). No se tocan:', ...listar(plan.noTexto));
  }
  return l;
};

// Nunca se muestra el mensaje original de MySQL o de la red: puede traer valores de la consulta,
// el usuario de la base o la dirección del servidor. Basta el código y una pista.
const PISTAS_ERROR = {
  ECONNREFUSED: 'MySQL rechazó la conexión: revisa DB_HOST y DB_PORT, y que el servicio esté encendido',
  ENOTFOUND: 'no se encontró el servidor indicado en DB_HOST',
  ETIMEDOUT: 'la conexión tardó demasiado: revisa DB_HOST, DB_PORT y la red',
  ER_ACCESS_DENIED_ERROR: 'usuario o contraseña de MySQL incorrectos (DB_USER y DB_PASSWORD)',
  ER_DBACCESS_DENIED_ERROR: 'el usuario de MySQL no tiene acceso a la base de DB_NAME',
  ER_BAD_DB_ERROR: 'no existe la base indicada en DB_NAME',
  ER_NO_SUCH_TABLE: 'no existe la tabla usuarios en esa base',
  ER_TABLEACCESS_DENIED_ERROR: 'el usuario de MySQL no tiene permiso sobre la tabla usuarios',
  ER_LOCK_WAIT_TIMEOUT: 'otra operación tenía bloqueados esos usuarios; vuelve a intentarlo en un momento',
  ER_LOCK_DEADLOCK: 'choque con otra operación sobre usuarios; vuelve a intentarlo',
  PROTOCOL_CONNECTION_LOST: 'se perdió la conexión con MySQL'
};

const describirError = (e) => {
  if (e instanceof ErrorMigracion) return e.message;
  const codigo = e && e.code;
  if (codigo) return PISTAS_ERROR[codigo] ? `${codigo}: ${PISTAS_ERROR[codigo]}` : `${codigo} (código de error de MySQL o de la conexión)`;
  return `${(e && e.name) || 'Error'}: ${(e && e.message) || 'error inesperado'}`;
};

// ----------------------------------------------------------------------------------------------
// Trabajo con una conexión ya abierta (mysql2/promise, o un doble en las pruebas).
// Devuelve { codigo, plan, convertidas, cambiaron, pendientesDespues }; lo que se imprime pasa por `log`.
// ----------------------------------------------------------------------------------------------
async function ejecutar({ conexion, modo, log = console.log }) {
  const escribir = (...lineas) => lineas.forEach(l => log(l));
  escribir(...AVISO_RESPALDO);
  escribir(modo === 'aplicar' ? 'Modo: APLICAR (se escribirá en la base)' : 'Modo: SIMULACIÓN (no se escribe nada en la base)');

  const [columnas] = await conexion.query(SQL_COLUMNA);
  const problema = problemaColumna(columnas[0]);
  const [tablas] = await conexion.query(SQL_MOTOR);
  const motor = tablas[0] && tablas[0].motor ? String(tablas[0].motor) : '';
  const transaccional = motor.toLowerCase() === 'innodb';

  const [filas] = await conexion.query(SQL_USUARIOS);
  const plan = planificarMigracion(filas);
  escribir('', ...lineasResumen(plan));

  const resultado = { codigo: 0, plan, convertidas: 0, cambiaron: [], pendientesDespues: null };
  const bloqueo = problema || (plan.noTexto.length ? 'hay contraseñas guardadas en un formato que no es texto.' : null);

  if (modo !== 'aplicar') {
    if (bloqueo) escribir('', `Antes de aplicar hay que corregir esto: ${bloqueo}`);
    else if (plan.aMigrar.length) escribir('', 'Para convertirlas (después del respaldo): node scripts/migrar-passwords.cjs --aplicar');
    else escribir('', 'No hay nada que convertir.');
    return resultado;
  }
  if (bloqueo) {
    escribir('', `No se aplicó nada: ${bloqueo}`);
    return { ...resultado, codigo: 1 };
  }
  if (!plan.aMigrar.length) {
    escribir('', 'No hay nada que convertir: todas las contraseñas con valor ya están en bcrypt.');
    return resultado;
  }
  if (!transaccional) {
    escribir('', `Aviso: la tabla usuarios usa el motor ${motor || 'desconocido'}, que no admite transacciones: si algo falla a medias,`,
      'quedarán convertidas solo algunas. Vuelve a correr el script (es idempotente).');
  }

  // 1) Los hashes se calculan antes de abrir la transacción (es lo lento) para no bloquear usuarios mientras tanto
  const passwordPorId = new Map(filas.filter(Boolean).map(f => [f.id, f.password]));
  const usuarioPorId = new Map(plan.aMigrar.map(u => [u.id, u]));
  const cambios = [];
  for (const { id } of plan.aMigrar) {
    const anterior = passwordPorId.get(id);
    cambios.push({ id, anterior, hash: hashPassword(anterior) });
    if (cambios.length % 50 === 0 && cambios.length < plan.aMigrar.length) escribir(`  hashes generados: ${cambios.length} de ${plan.aMigrar.length}...`);
  }

  // 2) Transacción: se bloquean esas filas, se confirma que nadie las cambió desde la lectura y se actualizan por id
  escribir('', `Convirtiendo ${cambios.length} contraseña(s) a bcrypt...`);
  await conexion.beginTransaction();
  try {
    const [actuales] = await conexion.query(SQL_BLOQUEAR, [cambios.map(c => c.id)]);
    const actualPorId = new Map(actuales.map(f => [f.id, f.password]));
    for (const c of cambios) {
      // Si cambió desde la lectura (por ejemplo, la persona entró y el servidor ya la convirtió) o se eliminó, no se toca
      if (actualPorId.get(c.id) !== c.anterior) { resultado.cambiaron.push(usuarioPorId.get(c.id)); continue; }
      const [r] = await conexion.execute(SQL_ACTUALIZAR, [c.hash, c.id, c.anterior]);
      if (r && r.affectedRows === 1) resultado.convertidas++;
      else resultado.cambiaron.push(usuarioPorId.get(c.id));
    }
    await conexion.commit();
  } catch (e) {
    await conexion.rollback().catch(() => {});
    escribir(transaccional
      ? 'Se deshizo la transacción: no se guardó ningún cambio.'
      : 'La tabla no admite transacciones: pudieron quedar convertidas algunas. Vuelve a correr el script.');
    throw e;
  }

  // 3) Resultado y verificación con una lectura nueva
  const [despues] = await conexion.query(SQL_USUARIOS);
  resultado.pendientesDespues = planificarMigracion(despues).aMigrar.length;
  escribir('', 'Listo.',
    renglon('Convertidas a bcrypt:', resultado.convertidas),
    renglon('Ya estaban bien (bcrypt):', plan.yaHasheadas),
    renglon('Sin contraseña (no se tocaron):', plan.sinPassword.length));
  if (resultado.cambiaron.length) {
    escribir(renglon('Cambiaron mientras corría (no se tocaron):', resultado.cambiaron.length), ...listar(resultado.cambiaron));
  }
  escribir(resultado.pendientesDespues === 0
    ? 'Verificación: ya no queda ninguna contraseña en texto plano.'
    : `Verificación: quedan ${resultado.pendientesDespues} en texto plano (cambiaron mientras corría). Vuelve a correr el script.`);
  return resultado;
}

async function main(args = process.argv.slice(2)) {
  let modo;
  try {
    modo = leerModo(args);
  } catch (e) {
    console.error(`${describirError(e)}\n${AYUDA}`);
    return 2;
  }
  if (modo === 'ayuda') { console.log(AYUDA); return 0; }

  // Mismas variables que el portal: del entorno o del .env del portal (dotenv no pisa las que ya están definidas)
  try { require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true }); } catch { /* sin dotenv: solo el entorno */ }
  const faltan = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter(v => !process.env[v]);
  if (faltan.length) {
    console.error(`Faltan variables de entorno: ${faltan.join(', ')} (ver .env.example).`);
    return 1;
  }

  let conexion;
  try {
    const mysql = require('mysql2/promise');
    conexion = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      port: Number(process.env.DB_PORT) || 3306
    });
    const { codigo } = await ejecutar({ conexion, modo });
    return codigo;
  } catch (e) {
    console.error(`ERROR: ${describirError(e)}`);
    return 1;
  } finally {
    if (conexion) await conexion.end().catch(() => {});
  }
}

if (require.main === module) {
  main().then((codigo) => { process.exitCode = codigo; });
}

module.exports = {
  planificarMigracion, leerModo, problemaColumna, lineasResumen, describirError, ejecutar, main,
  ErrorMigracion, LIMITE_BYTES_BCRYPT, LARGO_HASH_BCRYPT
};
