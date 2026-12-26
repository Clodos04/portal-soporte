// Clases que comparten los formularios y encabezados, para que botones y campos se vean igual en todas las pantallas.
const BOTON = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const BOTON_PRIMARIO = `${BOTON} bg-indigo-600 hover:bg-indigo-500 text-white`;
export const BOTON_SECUNDARIO = `${BOTON} bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700`;
// Botones de solo icono dentro de tablas y tarjetas
export const BOTON_ICONO = 'p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer';
export const BOTON_ICONO_PELIGRO = 'p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer';
export const CAMPO = 'w-full min-w-0 px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-100 placeholder-slate-500 text-sm outline-none focus:border-indigo-500 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
export const ETIQUETA = 'block text-xs font-medium text-slate-300 mb-1.5';
