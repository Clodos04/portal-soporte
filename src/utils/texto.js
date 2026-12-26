// Los nombres de personas se guardan en mayúsculas en la base de datos ("CHRISTOPHER OSORIO").
// Solo se cambia cómo se MUESTRAN; los datos y las comparaciones siguen usando el valor original.
const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e']);

export const nombrePresentable = (nombre = '') => {
  const texto = String(nombre ?? '').trim();
  if (!texto) return '';
  return texto
    .toLowerCase()
    .split(/\s+/)
    .map((palabra, i) => (i > 0 && PARTICULAS.has(palabra) ? palabra : palabra.charAt(0).toUpperCase() + palabra.slice(1)))
    .join(' ');
};

// Quita los emojis SOLO para mostrar un texto (no cambia lo que se guarda ni lo que se envía).
// Conserva los saltos de línea y colapsa los espacios que dejan los emojis.
export const sinEmojis = (texto = '') =>
  String(texto ?? '')
    // Un emoji (con su espacio siguiente) se quita; si estaba pegado a una palabra y le sigue otra, queda un espacio.
    // ©, ® y ™ no son emojis: forman parte de nombres de productos y se conservan.
    // eslint-disable-next-line no-misleading-character-class -- quita emojis y sus selectores de variación a propósito
    .replace(/(?:(?![\u00A9\u00AE\u2122])[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D])+[ \t]?/gu, (m, pos, todo) => {
      const antes = todo[pos - 1];
      const despues = todo[pos + m.length];
      return antes && !/\s/.test(antes) && despues && /[\p{L}\p{N}]/u.test(despues) ? ' ' : '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

// Los nombres de personas llegan en mayúsculas ("CHRISTOPHER OSORIO"); textos como "Asistente TI" se dejan igual.
export const nombreSiEstaEnMayusculas = (texto = '') => {
  const t = String(texto ?? '');
  return t !== '' && t === t.toUpperCase() ? nombrePresentable(t) : t;
};

// Los grupos de un usuario llegan como lista o como texto JSON ("[\"SOPORTE TECNICO\"]").
export const listaDeGrupos = (valor) => {
  if (Array.isArray(valor)) return valor.map(String);
  if (typeof valor !== 'string' || !valor.trim()) return [];
  try { const lista = JSON.parse(valor); return Array.isArray(lista) ? lista.map(String) : []; } catch (e) { return []; }
};

// Compara sin importar mayúsculas ni acentos ("Soporte Técnico" = "SOPORTE TECNICO").
export const normalizarTexto = (texto = '') =>
  String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

// Un ticket pertenece a un grupo si coincide su nombre; Centinela también incluye los tickets de ese tipo.
// Es la MISMA regla para contar en la gráfica y para filtrar el listado, así las cifras siempre concuerdan.
export const perteneceAGrupo = (ticket, nombreGrupo) => {
  const grupo = normalizarTexto(nombreGrupo);
  if (grupo === 'CENTINELA' && ticket.tipo_solicitud === 'CENTINELA') return true;
  return normalizarTexto(ticket.grupo) === grupo;
};

// Categorías, subcategorías y grupos se guardan en mayúsculas y sin acentos ("SOPORTE TECNICO"); para mostrarlos se
// escriben como texto normal ("Soporte técnico"). Las campañas no pasan por aquí: son nombres propios.
const SIGLAS = new Set(['TI', 'USB', 'PC', 'CPU', 'VPN', 'IP', 'SLA', 'BIT', 'CTI', 'RH', 'HDMI', 'VGA', 'CRM', 'SMS', 'IVR', 'UPS', 'TV']);
const NOMBRES_PROPIOS = { touchpoint: 'Touchpoint', centinela: 'Centinela', windows: 'Windows', excel: 'Excel', outlook: 'Outlook', chrome: 'Chrome', edge: 'Edge' };
const CON_ACENTO = {
  tecnico: 'técnico', tecnica: 'técnica', telefonia: 'telefonía', estadistico: 'estadístico', conexion: 'conexión', desconexion: 'desconexión',
  microfono: 'micrófono', unica: 'única', unico: 'único', critico: 'crítico', critica: 'crítica', administracion: 'administración', electrico: 'eléctrico',
  electrica: 'eléctrica', fisico: 'físico', informacion: 'información', sesion: 'sesión', configuracion: 'configuración', contrasena: 'contraseña', camara: 'cámara', periferico: 'periférico', perifericos: 'periféricos'
};
export const textoDeCatalogo = (valor = '') => {
  const texto = String(valor ?? '').trim();
  if (!texto || texto !== texto.toUpperCase()) return texto;
  const palabras = texto.replace(/[\p{L}\p{N}]+/gu, (p) => {
    if (SIGLAS.has(p) || /\d/.test(p)) return p;
    const minuscula = p.toLowerCase();
    return NOMBRES_PROPIOS[minuscula] || CON_ACENTO[minuscula] || minuscula;
  });
  return palabras.replace(/\p{L}/u, (letra) => letra.toUpperCase());
};
