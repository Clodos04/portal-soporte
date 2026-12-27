// ============================================================================
// CUENTAS: «Mi cuenta» (cada quien cambia su contraseña) y el cambio de nombre de una persona.
// ============================================================================
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { esHashBcrypt, hashPassword } = require('../passwords.cjs');

const MINIMO_PASSWORD = 8;

// Compara con lo guardado: hash bcrypt o, en cuentas antiguas que no han entrado todavía, texto plano
const coincidePassword = (escrita, guardada) => {
  if (esHashBcrypt(guardada)) return bcrypt.compareSync(String(escrita), guardada);
  const a = Buffer.from(String(guardada || ''));
  const b = Buffer.from(String(escrita));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Los tickets, chats, actividades y encuestas guardan el NOMBRE de la persona (así nació el sistema). Si soporte lo
 * corrige, hay que corregirlo también ahí o la persona dejaría de ver sus propias solicitudes.
 * `con` es una conexión con la transacción ya abierta: se cambia todo o no se cambia nada.
 */
const TABLAS_CON_NOMBRE = [
  ['tickets', 'creador'], ['tickets', 'tecnico'], ['mensajes_chat', 'remitente'],
  ['actividades', 'asignado_a'], ['actividades', 'creado_por'], ['encuestas', 'tecnico'], ['buzon_sugerencias', 'usuario']
];
const TABLAS_CON_USUARIO = [['notificaciones', 'username'], ['ayuda_votos', 'username'], ['buzon_sugerencias', 'username'], ['encuestas', 'cliente_username'], ['actividades', 'asignado_a']];

const actualizarReferencias = async (ejecutar, tablas, anterior, nuevo) => {
  let cambiados = 0;
  for (const [tabla, columna] of tablas) {
    try {
      const r = await ejecutar(`UPDATE ${tabla} SET ${columna} = ? WHERE LOWER(TRIM(${columna})) = ?`, [nuevo, String(anterior).trim().toLowerCase()]);
      cambiados += r.affectedRows || 0;
    } catch (e) {
      // Una tabla o columna que esta base no tiene no impide el cambio; cualquier otro error sí lo cancela
      if (!['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(e.code)) throw e;
    }
  }
  return cambiados;
};
const renombrarPersona = (ejecutar, anterior, nuevo) => actualizarReferencias(ejecutar, TABLAS_CON_NOMBRE, anterior, nuevo);
const renombrarUsuario = (ejecutar, anterior, nuevo) => actualizarReferencias(ejecutar, TABLAS_CON_USUARIO, anterior, nuevo);

const registrarRutas = ({ app, consulta, limitador, emitirSesion, refrescarEstadoUsuarios, errorServidor }) => {
  app.put('/api/me/password', limitador, async (req, res) => {
    const actual = String((req.body && req.body.actual) || '');
    const nueva = String((req.body && req.body.nueva) || '').trim();
    if (!actual || !nueva) return res.status(400).json({ error: 'Escribe tu contraseña actual y la nueva.' });
    if (nueva.length < MINIMO_PASSWORD) return res.status(400).json({ error: `La contraseña nueva debe tener al menos ${MINIMO_PASSWORD} caracteres.` });
    if (Buffer.byteLength(nueva) > 72) return res.status(400).json({ error: 'La contraseña nueva es demasiado larga (máximo 72 caracteres).' });
    try {
      const [u] = await consulta("SELECT * FROM usuarios WHERE id = ? AND estatus = 'ACTIVO' LIMIT 1", [req.sesion.id]);
      if (!u) return res.status(404).json({ error: 'No se encontró tu cuenta.' });
      if (!coincidePassword(actual, u.password)) return res.status(403).json({ error: 'La contraseña actual no es correcta.' });
      if (nueva === actual) return res.status(400).json({ error: 'La contraseña nueva debe ser distinta de la actual.' });
      if (nueva.toLowerCase() === String(u.username).trim().toLowerCase()) return res.status(400).json({ error: 'La contraseña no puede ser igual a tu usuario.' });
      const hash = hashPassword(nueva);
      await consulta('UPDATE usuarios SET password = ? WHERE id = ?', [hash, u.id]);
      // Esta sesión se renueva; las que estuvieran abiertas en otros equipos se cierran solas
      emitirSesion(res, {
        id: u.id, username: u.username, passwordGuardada: hash,
        nivelNormalizado: String(u.nivel || '').toUpperCase().includes('ADMIN') ? 'ADMINISTRADOR' : 'CLIENTE',
        nombreCompleto: `${u.nombre || ''} ${u.paterno || ''}`.trim()
      });
      refrescarEstadoUsuarios();
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });
};

module.exports = { registrarRutas, coincidePassword, renombrarPersona, renombrarUsuario, MINIMO_PASSWORD };
