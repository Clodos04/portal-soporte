// Apoyo para las pruebas del front-end (pruebas/frontend-*.test.mjs). No es una prueba: no lo ejecuta node --test.
import { readFileSync } from 'node:fs';
import modulo from 'node:module';

const SRC = new URL('../src/', import.meta.url);

/** Texto de un archivo de src/ (para comparar App.jsx, Menu.jsx, etc. con las rutas). */
export const leerFuente = (ruta) => readFileSync(new URL(ruta, SRC), 'utf8');

// Vite acepta imports sin extensión ("./sla"), Node no. metricas.js y reincidencia.js los usan, así que
// antes de cargarlos se registra un enganche que, SOLO para archivos de src/, reintenta agregando ".js".
// Así se prueban tal cual, sin tocar el código de producción.
let enganchado = false;
function permitirImportsSinExtension() {
  if (enganchado) return;
  if (typeof modulo.registerHooks !== 'function') {
    throw new Error(`Las pruebas del front-end necesitan Node 22.15 o superior (este es ${process.version}).`);
  }
  modulo.registerHooks({
    resolve(especificador, contexto, siguiente) {
      try {
        return siguiente(especificador, contexto);
      } catch (error) {
        const desdeSrc = String(contexto.parentURL || '').startsWith(SRC.href);
        const relativoSinExtension = /^\.\.?\//.test(especificador) && !/\.[cm]?jsx?$/.test(especificador);
        if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !desdeSrc || !relativoSinExtension) throw error;
        return siguiente(`${especificador}.js`, contexto);
      }
    }
  });
  enganchado = true;
}

/** Importa un módulo de src/ que use imports al estilo de Vite (sin extensión). */
export async function importarDeSrc(ruta) {
  permitirImportsSinExtension();
  return import(new URL(ruta, SRC).href);
}

const dos = (n) => String(n).padStart(2, '0');

/** Fecha local con el formato con el que el servidor guarda las fechas: "YYYY-MM-DD HH:mm:ss". */
export const fechaTexto = (fecha) =>
  `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())} ${dos(fecha.getHours())}:${dos(fecha.getMinutes())}:${dos(fecha.getSeconds())}`;

/** Texto de la fecha que fue `minutos` antes de `ahora` (negativo = en el futuro). */
export const haceMinutos = (ahora, minutos) => fechaTexto(new Date(ahora.getTime() - minutos * 60000));

/**
 * Lee un CSV como lo hace Excel: comas separan celdas, un salto de línea fuera de comillas separa filas
 * y dentro de comillas "" es una comilla literal. Devuelve una lista de filas (listas de celdas).
 */
export function leerCsv(texto) {
  const filas = [];
  let fila = [];
  let celda = '';
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (entreComillas) {
      if (c !== '"') celda += c;
      else if (texto[i + 1] === '"') { celda += '"'; i++; }
      else entreComillas = false;
    } else if (c === '"') {
      entreComillas = true;
    } else if (c === ',') {
      fila.push(celda);
      celda = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = '';
    } else {
      celda += c;
    }
  }
  fila.push(celda);
  filas.push(fila);
  return filas;
}
