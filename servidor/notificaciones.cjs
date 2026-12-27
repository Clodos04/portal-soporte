// ============================================================================
// AVISOS GUARDADOS: la campana del portal. Cada aviso es de una sola persona (por su usuario) y se conserva aunque no
// estuviera conectada. Si lo está, además le llega en vivo a su sala 'usuario:<username>'.
// ============================================================================
const MAXIMO_LISTA = 40;
const DIAS_CONSERVAR = 60;

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);
const nombrePresentable = (nombre) => String(nombre || '').trim().toLowerCase().split(/\s+/)
  .map((p, i) => (i > 0 && PARTICULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' ');
const recortar = (texto, largo) => {
  const limpio = String(texto || '').replace(/\s+/g, ' ').trim();
  return limpio.length > largo ? `${limpio.slice(0, largo - 1).trimEnd()}…` : limpio;
};
const estaCerrado = (estatus) => String(estatus || '').toLowerCase().includes('cerrado');
const hayTecnico = (tecnico) => !['', 'sin asignar', 'pendiente', 'ninguno'].includes(String(tecnico || '').trim().toLowerCase());

module.exports = function crearNotificaciones({ app, consulta, io, salaUsuario, usuarioPorNombre, fechaActual, errorServidor }) {
  consulta(`
    CREATE TABLE IF NOT EXISTS notificaciones (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      folio VARCHAR(30) NULL,
      tipo VARCHAR(20) NOT NULL,
      texto VARCHAR(300) NOT NULL,
      leida TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL,
      INDEX idx_notificaciones_usuario (username, leida),
      INDEX idx_notificaciones_fecha (created_at)
    )
  `).catch((e) => console.error('Error al crear/verificar tabla notificaciones:', e.message));

  // Un aviso que no se pudo guardar nunca debe detener lo que la persona estaba haciendo: solo queda en el log.
  const guardar = async ({ username, folio = null, tipo, texto, agrupar = false }) => {
    if (!username) return;
    try {
      const aviso = { username, folio: folio === null ? null : String(folio), tipo, texto: recortar(texto, 300), created_at: fechaActual() };
      // Varios mensajes seguidos del mismo folio ocupan un solo renglón hasta que se lee
      const previos = agrupar ? await consulta('SELECT id FROM notificaciones WHERE username = ? AND folio = ? AND tipo = ? AND leida = 0 ORDER BY id DESC LIMIT 1', [username, aviso.folio, tipo]) : [];
      let id = previos[0] && previos[0].id;
      if (id) await consulta('UPDATE notificaciones SET texto = ?, created_at = ? WHERE id = ?', [aviso.texto, aviso.created_at, id]);
      else id = (await consulta('INSERT INTO notificaciones SET ?', aviso)).insertId;
      io.to(salaUsuario(username)).emit('notificacion', { id, folio: aviso.folio, tipo, texto: aviso.texto, leida: 0, created_at: aviso.created_at });
    } catch (e) { console.error('No se pudo guardar un aviso:', e.message); }
  };

  // Usuario de una persona a partir de su nombre, salvo que sea quien hizo el cambio (nadie se avisa a sí mismo)
  const destinatario = (nombre, sesion) => {
    const u = usuarioPorNombre(nombre);
    if (!u || (sesion && Number(u.id) === Number(sesion.id))) return null;
    return u.username;
  };
  const asuntoDe = (t) => recortar(t.asunto || t.subcategoria || 'sin asunto', 80);

  /** Un ticket cambió de estado o de técnico: se avisa a quien lo reportó y a quien lo recibe. */
  const cambioTicket = (anterior, cambios, sesion) => {
    if (!anterior) return;
    const t = { ...anterior, ...cambios };
    const cambioTecnico = hayTecnico(t.tecnico) && String(t.tecnico).trim().toLowerCase() !== String(anterior.tecnico || '').trim().toLowerCase();
    const cambioEstado = cambios.estatus !== undefined && String(cambios.estatus) !== String(anterior.estatus);
    const tecnico = cambioTecnico ? destinatario(t.tecnico, sesion) : null;
    if (tecnico && !estaCerrado(t.estatus)) guardar({ username: tecnico, folio: t.folio, tipo: 'asignado', texto: `Te asignaron el ticket #${t.folio}: ${asuntoDe(t)}` });

    const creador = destinatario(t.creador, sesion);
    if (!creador || creador === tecnico) return;
    let texto = '';
    if (cambioEstado && estaCerrado(t.estatus)) texto = `Se resolvió tu solicitud #${t.folio}: ${asuntoDe(t)}`;
    else if (cambioEstado && estaCerrado(anterior.estatus)) texto = `Se volvió a abrir tu solicitud #${t.folio}: ${asuntoDe(t)}`;
    else if (cambioTecnico && !estaCerrado(t.estatus)) texto = `${nombrePresentable(t.tecnico)} atiende tu solicitud #${t.folio}: ${asuntoDe(t)}`;
    else if (cambioEstado && /proceso/i.test(t.estatus)) texto = `Tu solicitud #${t.folio} ya está en proceso: ${asuntoDe(t)}`;
    if (texto) guardar({ username: creador, folio: t.folio, tipo: 'estado', texto });
  };

  /** Mensaje de chat: el de quien reportó le llega a su técnico; el de soporte, a quien reportó. */
  const mensajeChat = async (folio, texto, sesion) => {
    try {
      const [t] = await consulta('SELECT folio, creador, tecnico, asunto, subcategoria FROM tickets WHERE folio = ? LIMIT 1', [String(folio)]);
      if (!t) return;
      const loEscribioElCreador = String(t.creador || '').trim().toLowerCase() === String(sesion.nombre || '').trim().toLowerCase();
      const username = destinatario(loEscribioElCreador ? t.tecnico : t.creador, sesion);
      if (username) guardar({ username, folio, tipo: 'mensaje', agrupar: true, texto: `${nombrePresentable(sesion.nombre)} te escribió en #${folio}: ${recortar(texto, 120)}` });
    } catch (e) { console.error('No se pudo avisar de un mensaje:', e.message); }
  };

  /** Quien reportó volvió a abrir su solicitud: se avisa al técnico que la tenía. */
  const reabierta = (ticket, motivo, sesion) => {
    const username = destinatario(ticket.tecnico, sesion);
    if (username) guardar({ username, folio: ticket.folio, tipo: 'reabierto', texto: `${nombrePresentable(sesion.nombre)} reabrió #${ticket.folio}: ${recortar(motivo, 120)}` });
  };

  const buzonRespondido = (fila, estatus, conRespuesta) => {
    const texto = estatus === 'APLICADO' ? 'Aplicamos lo que nos escribiste en el buzón. Gracias por ayudarnos a mejorar.'
      : conRespuesta ? 'Soporte respondió lo que escribiste en el buzón.' : 'Soporte revisó lo que escribiste en el buzón.';
    guardar({ username: fila.username, tipo: 'buzon', texto });
  };

  const actividadAsignada = (nombre, titulo, sesion) => {
    const username = destinatario(nombre, sesion);
    if (username) guardar({ username, tipo: 'actividad', texto: `${nombrePresentable(sesion.nombre)} te asignó la actividad «${recortar(titulo, 100)}»` });
  };

  // Cada quien solo ve, marca y borra sus propios avisos
  app.get('/api/notificaciones', async (req, res) => {
    try {
      const lista = await consulta('SELECT id, folio, tipo, texto, leida, created_at FROM notificaciones WHERE username = ? ORDER BY created_at DESC, id DESC LIMIT ?', [req.sesion.username, MAXIMO_LISTA]);
      res.json(lista);
    } catch (err) { errorServidor(res, err); }
  });
  // Sin cuerpo marca todos como leídos; con { folio } solo los de ese folio (al abrir su chat)
  app.post('/api/notificaciones/leidas', async (req, res) => {
    const folio = req.body && req.body.folio;
    try {
      await consulta(`UPDATE notificaciones SET leida = 1 WHERE username = ? AND leida = 0${folio ? ' AND folio = ?' : ''}`, folio ? [req.sesion.username, String(folio)] : [req.sesion.username]);
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });
  app.delete('/api/notificaciones', async (req, res) => {
    try {
      await consulta('DELETE FROM notificaciones WHERE username = ?', [req.sesion.username]);
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });

  const limpiarViejas = (fechaLimite) => consulta('DELETE FROM notificaciones WHERE created_at < ?', [fechaLimite]);

  return { cambioTicket, mensajeChat, reabierta, buzonRespondido, actividadAsignada, limpiarViejas, DIAS_CONSERVAR };
};
