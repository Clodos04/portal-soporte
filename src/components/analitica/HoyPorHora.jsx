import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { horasEntreFechas, horaPico, claveFecha, fechaExtrema, textoTickets } from '../../utils/metricas';
import useAlVerse from '../../hooks/useAlVerse';
import { CeldaCalor, EscalaCalor } from './calor';
import HorasPico from './HorasPico';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
// Horario de atención: de 08:00 a 22:00 (última columna: 21:00 a 21:59)
const HORAS = Array.from({ length: 14 }, (_, i) => 8 + i);
const MAX_DIAS = 14; // con más días se muestran las horas pico de esas fechas, no un renglón por día
const tramo = (h) => `${h}:00 a ${h + 1}:00`;
const AYUDA = 'Pasa el cursor por una hora para ver el detalle.';
const MODOS = [{ clave: 'hoy', texto: 'Hoy' }, { clave: 'pico', texto: 'Horas pico' }, { clave: 'fechas', texto: 'Elegir fechas' }];

const aFecha = (clave) => new Date(`${clave}T00:00:00`);
const enTexto = (clave, opciones) => aFecha(clave).toLocaleDateString('es-MX', opciones);
const diaLargo = (clave) => enTexto(clave, { weekday: 'long', day: 'numeric', month: 'long' });
const mayuscula = (t) => t[0].toUpperCase() + t.slice(1);
const sumar = (fila) => fila.reduce((a, b) => a + b, 0);
const indiceDia = (fecha) => (fecha.getDay() + 6) % 7;

function tituloFechas(desde, hasta) {
  if (desde === hasta) return mayuscula(diaLargo(desde));
  const mismoAnio = desde.slice(0, 4) === hasta.slice(0, 4);
  const mismoMes = desde.slice(0, 7) === hasta.slice(0, 7);
  const inicio = mismoMes ? { day: 'numeric' } : { day: 'numeric', month: 'long', ...(mismoAnio ? {} : { year: 'numeric' }) };
  const fin = { day: 'numeric', month: 'long', ...(mismoAnio ? {} : { year: 'numeric' }) };
  return `Del ${enTexto(desde, inicio)} al ${enTexto(hasta, fin)}`;
}

function Dato({ titulo, valor, nota }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-400">{titulo}</p>
      <p className="text-lg font-semibold text-white mt-0.5">{valor}</p>
      <p className="text-xs text-slate-400">{nota}</p>
    </div>
  );
}

function DatoHora({ titulo, fila, vacio }) {
  const pico = horaPico(fila);
  if (pico) return <Dato titulo={titulo} valor={pico.horas.map(tramo).join(' y ')} nota={textoTickets(pico.cantidad) + (pico.horas.length > 1 ? ' en cada una' : '')} />;
  return <Dato titulo={titulo} valor="—" nota={sumar(fila) ? 'Varias horas empatadas' : vacio} />;
}

// Inicio: en qué horas llegan los tickets. Hoy y su semana (con flechas para ver las anteriores), horas pico o entre dos
// fechas. En la cuadrícula cada renglón es siempre un día con su fecha.
export default function HoyPorHora({ tickets, diasCerrados = null }) {
  const [ahora, setAhora] = useState(() => new Date());
  const [modo, setModo] = useState('hoy');
  const [fechas, setFechas] = useState({ desde: '', hasta: '' });
  const [atras, setAtras] = useState(0); // semanas hacia atrás; 0 = la actual
  const [detalle, setDetalle] = useState(AYUDA);
  const [ref, visto] = useAlVerse();

  // El portal se queda abierto todo el turno: la hora actual (y el día) avanzan solos
  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), 60000);
    return () => clearInterval(reloj);
  }, []);

  const hoy = claveFecha(ahora);
  const dia = indiceDia(ahora);
  const horaActual = ahora.getHours();
  const haceDias = (n) => claveFecha(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - n));

  const cambiarModo = (nuevo) => {
    // La primera vez propone los últimos 3 días; después recuerda lo que se eligió
    if (nuevo === 'fechas' && !fechas.desde && !fechas.hasta) setFechas({ desde: haceDias(2), hasta: hoy });
    setModo(nuevo);
    setAtras(0);
    setDetalle(AYUDA);
  };

  // Con una sola fecha se muestra ese día; si quedaron al revés, se acomodan
  const [desde, hasta] = [fechas.desde || fechas.hasta, fechas.hasta || fechas.desde].sort();
  const porFechas = modo === 'fechas';
  const esPico = modo === 'pico';
  const otraSemana = modo === 'hoy' && atras > 0;
  const lunes = haceDias(dia + atras * 7);
  const domingo = haceDias(dia + atras * 7 - 6);
  const sinFechas = porFechas && !desde;

  const vista = useMemo(() => {
    if (modo === 'pico' || (modo === 'fechas' && !desde)) return null;
    const r = modo === 'fechas' ? horasEntreFechas(tickets, desde, hasta, MAX_DIAS) : horasEntreFechas(tickets, lunes, domingo);
    const filas = r.dias && r.dias.map(d => ({
      clave: d.clave, fecha: d.clave, horas: d.horas, maximo: r.maximo, texto: mayuscula(diaLargo(d.clave)),
      nombre: `${DIAS[indiceDia(aFecha(d.clave))]} ${enTexto(d.clave, { day: 'numeric', month: 'short' })}`
    }));
    return { ...r, filas, delDia: filas?.find(f => f.fecha === hoy)?.horas };
  }, [tickets, modo, desde, hasta, hoy, lunes, domingo]);

  // Fechas con tickets antes de la semana que se ve: hasta dónde se puede retroceder y cuál es la más cercana
  const anteriores = useMemo(() => tickets.filter(t => { const f = t.created_at && fechaExtrema([t]); return f && claveFecha(f) < lunes; }), [tickets, lunes]);
  const irAUltima = () => {
    const f = fechaExtrema(anteriores);
    const suLunes = new Date(f.getFullYear(), f.getMonth(), f.getDate() - indiceDia(f));
    setAtras(Math.round((aFecha(haceDias(dia)) - suLunes) / (7 * 86400000)));
  };

  const muchosDias = porFechas && !!vista && !vista.filas;
  const conPico = esPico || muchosDias;
  const fuera = vista ? vista.porHora.reduce((a, v, h) => a + (HORAS.includes(h) ? 0 : v), 0) : 0;
  const unDia = porFechas && !!desde && desde === hasta;
  // Renglón grande con la suma de los días que se ven. En la semana actual el grande es el de hoy, en su lugar de la semana
  const semanaActual = modo === 'hoy' && !otraSemana;
  const principal = !vista || unDia || semanaActual ? null
    : { nombre: 'Total', horas: vista.porHora, texto: 'En total' };
  const primero = esPico ? fechaExtrema(tickets, true) : null;
  const titulo = esPico ? 'Horas pico'
    : porFechas ? (sinFechas ? 'Elige las fechas' : tituloFechas(desde, hasta))
    : otraSemana ? `Semana ${tituloFechas(lunes, domingo).toLowerCase()}`
    : `Hoy, ${diaLargo(hoy)}`;
  const totalHoy = vista?.delDia ? sumar(vista.delDia) : 0;
  const resumen = esPico ? (primero ? `Con los tickets creados ${tituloFechas(claveFecha(primero), claveFecha(fechaExtrema(tickets))).replace(/^Del/, 'del')}.` : 'Aún no hay tickets.')
    : sinFechas ? 'Pon al menos una fecha para ver sus tickets.'
    : porFechas ? (vista.total ? `${textoTickets(vista.total)}.` : 'No se crearon tickets en esas fechas.')
    : otraSemana ? (vista.total ? `${textoTickets(vista.total)}.` : 'No se crearon tickets esa semana.')
    : totalHoy ? `${textoTickets(totalHoy)} hasta ahora.` : 'Aún no se crean tickets hoy.';
  const subtitulo = semanaActual && `Esta semana · ${tituloFechas(lunes, domingo).toLowerCase()}${vista.total ? '' : ' · sin tickets todavía'}`;
  const esFutura = (fecha, h) => !!fecha && (fecha > hoy || (fecha === hoy && h > horaActual));
  const esActual = (fecha, h) => fecha === hoy && h === horaActual;
  const faltanCerrados = !!vista && diasCerrados && (porFechas ? desde : lunes) < haceDias(diasCerrados);
  const flecha = 'p-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-default';
  const campo = 'bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500';

  const celdas = (fila, orden, alta) => HORAS.map((h, i) => (
    <CeldaCalor key={h} alta={alta} cantidad={fila.horas[h]} maximo={fila.maximo ?? Math.max(...fila.horas)} orden={i + orden}
      futura={esFutura(fila.fecha, h) && !fila.horas[h]} actual={esActual(fila.fecha, h)}
      texto={`${fila.texto} de ${tramo(h)}: ${textoTickets(fila.horas[h])}`} onVer={setDetalle} />
  ));

  return (
    <section ref={ref} className="bg-slate-800 rounded-2xl shadow-lg p-5 sm:p-6 border border-slate-700" aria-label="Tickets por hora">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white tracking-tight">{titulo}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{resumen}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {modo === 'hoy' && (
            <div className="flex items-center gap-1">
              {otraSemana && <button type="button" onClick={() => setAtras(0)} className="px-2.5 py-1.5 text-xs font-medium text-indigo-400 hover:text-white transition-colors cursor-pointer">Volver a hoy</button>}
              <button type="button" className={flecha} onClick={() => setAtras(a => a + 1)} disabled={!anteriores.length} aria-label="Semana anterior" title="Semana anterior"><ChevronLeft size={16} aria-hidden="true" /></button>
              <button type="button" className={flecha} onClick={() => setAtras(a => a - 1)} disabled={!otraSemana} aria-label="Semana siguiente" title="Semana siguiente"><ChevronRight size={16} aria-hidden="true" /></button>
            </div>
          )}
          <div className="inline-flex bg-slate-900 border border-slate-700 rounded-lg p-0.5" role="group" aria-label="Días a mostrar">
            {MODOS.map(m => (
              <button key={m.clave} type="button" aria-pressed={modo === m.clave} onClick={() => cambiarModo(m.clave)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${modo === m.clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}>{m.texto}</button>
            ))}
          </div>
          {porFechas && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <label className="flex items-center gap-1.5">Del <input type="date" aria-label="Desde" className={campo} value={fechas.desde} max={hoy} onChange={(e) => setFechas(f => ({ ...f, desde: e.target.value }))} /></label>
              <label className="flex items-center gap-1.5">al <input type="date" aria-label="Hasta" className={campo} value={fechas.hasta} max={hoy} onChange={(e) => setFechas(f => ({ ...f, hasta: e.target.value }))} /></label>
            </div>
          )}
        </div>
      </div>

      {conPico && <HorasPico tickets={esPico ? tickets : vista.tickets} visto={visto} />}
      {conPico && diasCerrados && (esPico || faltanCerrados) && <p className="text-xs text-slate-400 mt-5">No incluye los tickets cerrados de hace más de {diasCerrados} días.</p>}

      {vista && !conPico && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-5">
            {modo === 'hoy' && !otraSemana && <DatoHora titulo="Hora con más tickets hoy" fila={vista.delDia} vacio="Sin tickets todavía" />}
            <DatoHora titulo={unDia ? 'Hora con más tickets ese día' : `Hora con más tickets ${porFechas ? 'en esas fechas' : otraSemana ? 'esa semana' : 'esta semana'}`} fila={vista.porHora} vacio="Sin tickets" />
            {!unDia && <Dato titulo="Día con más tickets" valor={vista.diaPico ? mayuscula(enTexto(vista.diaPico.clave, { weekday: 'long', day: 'numeric', month: 'short' })) : '—'} nota={vista.diaPico ? textoTickets(vista.diaPico.cantidad) : vista.total ? 'Varios días empatados' : 'Sin tickets'} />}
          </div>

          {modo === 'hoy' && !vista.total && anteriores.length > 0 && (
            <button type="button" onClick={irAUltima} className="mb-4 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer">Ver la última semana con tickets</button>
          )}

          {subtitulo && <p className="text-xs text-slate-400 mb-3">{subtitulo}</p>}
          <div className="overflow-x-auto p-1 -m-1">
            <div key={porFechas ? `${desde}/${hasta}` : lunes} className={`calor-mapa min-w-[620px] ${visto ? '' : 'calor-espera'}`} style={{ gridTemplateColumns: `5rem repeat(${HORAS.length}, minmax(0, 1fr))` }} onMouseLeave={() => setDetalle(AYUDA)}>
              <span />
              {HORAS.map(h => <span key={h} className={`text-[11px] text-center tabular-nums ${modo === 'hoy' && !otraSemana && h === horaActual ? 'text-white font-semibold' : 'text-slate-400'}`}>{h}:00</span>)}
              {principal && (
                <>
                  <span className="text-sm font-semibold text-white self-center">{principal.nombre}</span>
                  {celdas(principal, 0, true)}
                  <p className="text-xs text-slate-400 pt-4 pb-1" style={{ gridColumn: '1 / -1' }}>Cada día</p>
                </>
              )}
              {vista.filas.map((fila, f) => {
                const esHoy = fila.fecha === hoy;
                const grande = esHoy && semanaActual;
                return (
                  <React.Fragment key={fila.clave}>
                    <span className={`${grande ? 'text-sm' : 'text-xs'} self-center whitespace-nowrap ${esHoy ? 'text-white font-semibold' : 'text-slate-400'}`}>{grande ? 'Hoy' : fila.nombre}{esHoy && !grande && <span className="text-indigo-400" aria-label="(hoy)"> •</span>}</span>
                    {celdas(fila, f + 2, grande)}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3 mt-3">
            <p className="text-xs text-slate-300 min-h-4 flex-1 basis-64">
              {detalle}{detalle === AYUDA && fuera > 0 && ` ${fuera === 1 ? '1 ticket se creó fuera del horario de atención y no aparece' : `${fuera} tickets se crearon fuera del horario de atención y no aparecen`} en el mapa.`}
              {faltanCerrados && <span className="block text-amber-400 mt-1">Los tickets cerrados de hace más de {diasCerrados} días no están cargados: esas fechas pueden salir incompletas.</span>}
            </p>
            <EscalaCalor />
          </div>
        </>
      )}
    </section>
  );
}
