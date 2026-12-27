import { normalizarTexto } from './texto';

// Centro de ayuda: cómo se lee un artículo (texto sencillo con listas) y cómo se busca.

/**
 * Parte el texto de un artículo en bloques: párrafos, listas numeradas («1. …») y listas de puntos («- …»).
 * Es texto plano a propósito: nada de lo que escriba soporte se interpreta como código.
 */
export function bloquesDeTexto(contenido) {
  const bloques = [];
  let actual = null;
  const cerrar = () => { if (actual) bloques.push(actual); actual = null; };
  String(contenido || '').replace(/\r\n/g, '\n').split('\n').forEach(linea => {
    const texto = linea.trim();
    if (!texto) { cerrar(); return; }
    const numerada = texto.match(/^\d{1,2}[.)]\s+(.*)$/);
    const punto = texto.match(/^[-•*]\s+(.*)$/);
    const tipo = numerada ? 'pasos' : punto ? 'puntos' : 'parrafo';
    if (tipo === 'parrafo') {
      if (actual?.tipo === 'parrafo') actual.texto += `\n${texto}`;
      else { cerrar(); actual = { tipo, texto }; }
      return;
    }
    if (actual?.tipo !== tipo) { cerrar(); actual = { tipo, lista: [] }; }
    actual.lista.push((numerada || punto)[1]);
  });
  cerrar();
  return bloques;
}

// Palabras que aparecen en casi cualquier reporte y no ayudan a encontrar el artículo correcto
const COMUNES = new Set(['QUE', 'LOS', 'LAS', 'UNA', 'UNO', 'DEL', 'CON', 'POR', 'PARA', 'SIN', 'MIS', 'ESTA', 'ESTE', 'ESTO', 'ESTAN', 'CUANDO', 'COMO', 'PERO', 'HAY', 'MUY', 'SON', 'FUE',
  'TENGO', 'TIENE', 'QUIERO', 'PUEDO', 'PUEDE', 'DESDE', 'HACE', 'FALLA', 'FALLAS', 'PROBLEMA', 'PROBLEMAS', 'EQUIPO', 'EQUIPOS', 'AYUDA', 'SOLICITUD', 'SOPORTE', 'TECNICO', 'GENERAL', 'FUNCIONA', 'SIRVE', 'BUENAS', 'TARDES', 'DIAS', 'HOLA', 'FAVOR']);
const palabrasDe = (texto) => normalizarTexto(texto).split(/[^A-Z0-9]+/).filter(p => p.length > 2);
const buscables = (texto) => [...new Set(palabrasDe(texto).filter(p => !COMUNES.has(p)))];
// «lenta» encuentra «lentitud» y «teclas» encuentra «tecla»: basta con que compartan el inicio
const parecidas = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b.slice(0, Math.max(4, b.length - 2))) || b.startsWith(a.slice(0, Math.max(4, a.length - 2)))));

const puntajeDePalabra = (articulo, palabra) => {
  const esta = (texto) => palabrasDe(texto).some(p => parecidas(p, palabra));
  if (esta(articulo.titulo)) return 5;
  if (esta(articulo.palabras)) return 4;
  if (esta(articulo.categoria)) return 2;
  return esta(articulo.contenido) ? 1 : 0;
};
const ordenados = (lista) => lista.sort((a, b) => b.puntos - a.puntos || a.articulo.titulo.localeCompare(b.articulo.titulo, 'es')).map(x => x.articulo);

/** Artículos que tienen todas las palabras; si ninguno las tiene todas, los que tengan alguna. */
export function buscarArticulos(articulos, consulta) {
  let palabras = buscables(consulta);
  if (palabras.length === 0) palabras = [...new Set(palabrasDe(consulta))];
  if (palabras.length === 0) return String(consulta || '').trim() ? [] : articulos;
  const puntuados = articulos.map(articulo => ({ articulo, valores: palabras.map(p => puntajeDePalabra(articulo, p)) }))
    .map(x => ({ ...x, puntos: x.valores.reduce((a, b) => a + b, 0) }));
  const completos = puntuados.filter(x => x.valores.every(v => v > 0));
  return ordenados(completos.length > 0 ? completos : puntuados.filter(x => x.puntos > 0));
}

export const CATEGORIA_PORTAL = 'Usar el portal';

/** Hasta `max` artículos que podrían resolver lo que se está reportando. Pide una coincidencia clara, no solo de paso. */
export function sugerirArticulos(articulos, texto, max = 3) {
  const palabras = buscables(texto);
  if (palabras.length === 0) return [];
  return ordenados(articulos
    .filter(a => a.categoria !== CATEGORIA_PORTAL && a.publicado !== false)
    .map(articulo => ({ articulo, puntos: palabras.reduce((s, p) => { const v = puntajeDePalabra(articulo, p); return s + (v >= 4 ? v : 0); }, 0) }))
    .filter(x => x.puntos > 0)).slice(0, max);
}

/** Artículos agrupados por categoría, en orden alfabético. */
export function porCategoria(articulos) {
  const grupos = new Map();
  articulos.forEach(a => {
    const nombre = a.categoria || 'General';
    if (!grupos.has(nombre)) grupos.set(nombre, []);
    grupos.get(nombre).push(a);
  });
  return [...grupos].sort(([a], [b]) => a.localeCompare(b, 'es')).map(([nombre, lista]) => ({ nombre, lista }));
}
