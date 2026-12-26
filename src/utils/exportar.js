// Exportación a CSV compatible con Excel (UTF-8 con BOM, separador coma, acentos correctos)
// y a PDF con la impresión del navegador.

// Fecha y hora LOCAL para el nombre del archivo: AAAAMMDDhhmm (con la hora UTC, de noche salía la fecha del día siguiente)
export const selloArchivo = (fecha = new Date()) => {
  const dos = (n) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}${dos(fecha.getHours())}${dos(fecha.getMinutes())}`;
};

const escaparCelda = (valor) => {
  if (valor === null || valor === undefined) return '';
  let texto = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
  // Evita que Excel interprete el texto como fórmula (inyección de fórmulas en CSV)
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  // Un folio como 09112604 se escribe ="09112604": así Excel lo deja como texto y no le quita el cero inicial
  else if (/^0\d+$/.test(texto)) texto = `="${texto}"`;
  return /[",\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};

// Fecha (y hora) de hoy en México para los nombres de archivo; con toISOString() salía en hora de Greenwich,
// seis horas adelantada y, desde las 18:00, con el día siguiente.
export const selloMexico = (conHora = false) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}${conHora ? `${p.hour}${p.minute}` : ''}`;
};

/**
 * columnas: [{ titulo: 'Folio', valor: (fila) => fila.folio }, ...]
 */
export const exportarCSV = (filas, columnas, nombreBase = 'reporte') => {
  const encabezado = columnas.map(c => escaparCelda(c.titulo)).join(',');
  const cuerpo = filas.map(f => columnas.map(c => escaparCelda(c.valor(f))).join(','));
  const contenido = '﻿' + [encabezado, ...cuerpo].join('\r\n');

  const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = `${nombreBase}_${selloArchivo()}.csv`;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(url);
};

/**
 * PDF: abre la ventana de impresión del navegador y ahí el usuario elige «Guardar como PDF».
 * Qué sale y cómo se ve lo decide la hoja @media print de index.css (sección IMPRESIÓN Y PDF):
 * solo el contenedor .zona-impresion de la pantalla, en papel blanco y hoja horizontal.
 * El nombre sugerido del archivo y la fecha de generación los pone <EncabezadoImpresion>.
 * Devuelve false si el navegador no permite imprimir (algunas vistas web incrustadas).
 */
export const imprimirComoPDF = () => {
  if (typeof window === 'undefined' || typeof window.print !== 'function') return false;
  window.print();
  return true;
};
