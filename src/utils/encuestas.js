// Lectura de las encuestas de satisfacción. La calificación de una encuesta es la de su primera pregunta (satisfacción general).
export const calificacionDe = (encuesta) => Number(encuesta?.calificacion) || Number(encuesta?.promedio) || 0;

/** Promedio (null si no hay encuestas) y cuántas hay de cada calificación, de 5 a 1. */
export const resumenEncuestas = (encuestas) => {
  const notas = encuestas.map(calificacionDe).filter(n => n >= 1);
  return {
    promedio: notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null,
    porEstrella: [5, 4, 3, 2, 1].map(estrella => ({ estrella, cuantas: notas.filter(n => Math.round(n) === estrella).length }))
  };
};

const PREGUNTAS = [['p1', 'Satisfacción con la solución'], ['p2', 'Amabilidad'], ['p3', 'Conocimiento del tema'], ['p4', 'Facilidad para resolverlo']];
const RESUELTO = { si: 'Sí', no: 'No', parcialmente: 'En parte' };

/**
 * Respuestas de una encuesta, listas para mostrar. En las encuestas anteriores a diciembre de 2026 la pregunta de facilidad
 * iba al revés (1 = «Muy fácil»); las nuevas llevan `escala: 2` y ahí 5 siempre es lo mejor. Aquí las dos se leen igual.
 */
export const respuestasDeEncuesta = (encuesta) => {
  const r = encuesta?.respuestas;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return [];
  const lista = PREGUNTAS.map(([clave, pregunta]) => {
    const n = Number(r[clave]);
    if (!(n >= 1 && n <= 5)) return null;
    return { pregunta, respuesta: `${clave === 'p4' && Number(r.escala) !== 2 ? 6 - n : n} de 5` };
  }).filter(Boolean);
  if (r.p5) lista.push({ pregunta: '¿Quedó resuelto?', respuesta: RESUELTO[String(r.p5).toLowerCase()] || String(r.p5) });
  return lista;
};
