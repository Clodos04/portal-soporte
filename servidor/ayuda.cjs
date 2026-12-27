// ============================================================================
// CENTRO DE AYUDA: artículos que soporte escribe y que cualquiera puede consultar antes de crear una solicitud.
// ============================================================================
const ARTICULOS_INICIALES = require('./articulosIniciales.cjs');

module.exports = function crearAyuda({ app, consulta, requireAdmin, fechaActual, nombreActor, errorServidor }) {
  const preparar = async () => {
    const existe = await consulta("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ayuda_articulos'");
    await consulta(`
      CREATE TABLE IF NOT EXISTS ayuda_articulos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        titulo VARCHAR(150) NOT NULL,
        categoria VARCHAR(60) NOT NULL DEFAULT 'General',
        contenido TEXT NOT NULL,
        palabras VARCHAR(300) NOT NULL DEFAULT '',
        publicado TINYINT(1) NOT NULL DEFAULT 1,
        autor VARCHAR(150) NOT NULL DEFAULT '',
        updated_at DATETIME NULL
      )
    `);
    await consulta(`
      CREATE TABLE IF NOT EXISTS ayuda_votos (
        articulo_id INT NOT NULL,
        username VARCHAR(100) NOT NULL,
        util TINYINT(1) NOT NULL,
        fecha DATETIME NULL,
        PRIMARY KEY (articulo_id, username)
      )
    `);
    // Los artículos iniciales solo entran al crear la tabla: si soporte los borra, no regresan al reiniciar
    if (existe[0] && Number(existe[0].n) === 0) {
      const ahora = fechaActual();
      await consulta('INSERT INTO ayuda_articulos (titulo, categoria, contenido, palabras, publicado, autor, updated_at) VALUES ?',
        [ARTICULOS_INICIALES.map(a => [a.titulo, a.categoria, a.contenido, a.palabras, 1, 'Soporte Técnico', ahora])]);
    }
  };
  preparar().catch((e) => console.error('Error al preparar el centro de ayuda:', e.message));

  const leerArticulo = (cuerpo) => {
    const datos = {
      titulo: String((cuerpo && cuerpo.titulo) || '').trim().slice(0, 150),
      categoria: String((cuerpo && cuerpo.categoria) || '').trim().slice(0, 60) || 'General',
      contenido: String((cuerpo && cuerpo.contenido) || '').replace(/\r\n/g, '\n').trim(),
      palabras: String((cuerpo && cuerpo.palabras) || '').trim().slice(0, 300),
      publicado: cuerpo && cuerpo.publicado === false ? 0 : 1
    };
    if (datos.titulo.length < 4) return { error: 'Escribe un título de al menos 4 letras.' };
    if (datos.contenido.length < 10) return { error: 'Escribe el contenido del artículo.' };
    if (datos.contenido.length > 10000) return { error: 'El artículo es demasiado largo (máximo 10,000 caracteres).' };
    return { datos };
  };

  app.get('/api/ayuda', async (req, res) => {
    const esAdmin = req.sesion.nivel === 'ADMINISTRADOR';
    try {
      const filas = await consulta(
        `SELECT a.id, a.titulo, a.categoria, a.contenido, a.palabras, a.publicado, a.autor, a.updated_at,
                COALESCE(SUM(v.util = 1), 0) AS votos_si, COALESCE(SUM(v.util = 0), 0) AS votos_no,
                MAX(CASE WHEN v.username = ? THEN v.util END) AS mi_voto
           FROM ayuda_articulos a LEFT JOIN ayuda_votos v ON v.articulo_id = a.id
          ${esAdmin ? '' : 'WHERE a.publicado = 1'}
          GROUP BY a.id ORDER BY a.categoria, a.titulo`, [req.sesion.username]);
      res.json(filas.map(f => {
        const articulo = { id: f.id, titulo: f.titulo, categoria: f.categoria, contenido: f.contenido, palabras: f.palabras, updated_at: f.updated_at, miVoto: f.mi_voto === null || f.mi_voto === undefined ? null : Number(f.mi_voto) === 1 };
        return esAdmin ? { ...articulo, publicado: !!f.publicado, autor: f.autor, votosSi: Number(f.votos_si), votosNo: Number(f.votos_no) } : articulo;
      }));
    } catch (err) { errorServidor(res, err); }
  });

  app.post('/api/ayuda', requireAdmin, async (req, res) => {
    const { error, datos } = leerArticulo(req.body);
    if (error) return res.status(400).json({ error });
    try {
      const r = await consulta('INSERT INTO ayuda_articulos SET ?', { ...datos, autor: nombreActor(req), updated_at: fechaActual() });
      res.json({ id: r.insertId });
    } catch (err) { errorServidor(res, err); }
  });

  app.put('/api/ayuda/:id', requireAdmin, async (req, res) => {
    const { error, datos } = leerArticulo(req.body);
    if (error) return res.status(400).json({ error });
    try {
      const r = await consulta('UPDATE ayuda_articulos SET ? WHERE id = ?', [{ ...datos, autor: nombreActor(req), updated_at: fechaActual() }, Number(req.params.id) || 0]);
      if (r.affectedRows === 0) return res.status(404).json({ error: 'Ese artículo ya no existe.' });
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });

  app.delete('/api/ayuda/:id', requireAdmin, async (req, res) => {
    const id = Number(req.params.id) || 0;
    try {
      const r = await consulta('DELETE FROM ayuda_articulos WHERE id = ?', [id]);
      if (r.affectedRows === 0) return res.status(404).json({ error: 'Ese artículo ya no existe.' });
      await consulta('DELETE FROM ayuda_votos WHERE articulo_id = ?', [id]);
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });

  // «¿Te sirvió?»: un voto por persona; votar de nuevo lo cambia
  app.post('/api/ayuda/:id/voto', async (req, res) => {
    const id = Number(req.params.id) || 0;
    if (typeof (req.body && req.body.util) !== 'boolean') return res.status(400).json({ error: 'Indica si te sirvió o no.' });
    try {
      const existe = await consulta(`SELECT id FROM ayuda_articulos WHERE id = ?${req.sesion.nivel === 'ADMINISTRADOR' ? '' : ' AND publicado = 1'} LIMIT 1`, [id]);
      if (existe.length === 0) return res.status(404).json({ error: 'Ese artículo ya no existe.' });
      const util = req.body.util ? 1 : 0;
      await consulta('INSERT INTO ayuda_votos (articulo_id, username, util, fecha) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE util = ?, fecha = ?', [id, req.sesion.username, util, fechaActual(), util, fechaActual()]);
      res.json({ ok: true });
    } catch (err) { errorServidor(res, err); }
  });
};
