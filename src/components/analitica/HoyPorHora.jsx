import React, { useEffect, useMemo, useState } from 'react';
import { mapaDeCalorHoras, horasEntreFechas, horaPico, claveFecha, textoTickets } from '../../utils/metricas';
import useAlVerse from '../../hooks/useAlVerse';
import { CeldaCalor, EscalaCalor } from './calor';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const PLURAL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];
// Horario de atención: de 08:00 a 22:00 (última columna: 21:00 a 21:59)
const HORAS = Array.from({ length: 14 }, (_, i) => 8 + i);
const MAX_DIAS = 14; // con más días se agrupa por día de la semana
const tramo = (h) => `${h}:00 a ${h + 1}:00`;
const AYUDA = 'Pasa el cursor por una hora para ver el detalle.';
const MODOS = [{ clave: 'hoy', texto: 'Hoy' }, { clave: 'historial', texto: 'Historial' }, { clave: 'fechas', texto: 'Elegir fechas' }];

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

// Inicio: en qué horas llegan los tickets. Hoy y esta semana, todo el historial por día de la semana, o entre dos fechas.
export default function HoyPorHora({ tickets, periodo, diasCerrados = null }) {
  const [ahora, setAhora] = useState(() => new Date());
  const [modo, setModo] = useState('hoy');
  const [fechas, setFechas] = useState({ desde: '', hasta: '' });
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
    setDetalle(AYUDA);
  };

  // Con una sola fecha se muestra ese día; si quedaron al revés, se acomodan
  const [desde, hasta] = [fechas.desde || fechas.hasta, fechas.hasta || fechas.desde].sort();
  const porFechas = modo === 'fechas';
  const esHistorial = modo === 'historial';
  const lunes = haceDias(dia);
  const domingo = haceDias(dia - 6);
  const sinFechas = porFechas && !desde;

  const vista = useMemo(() => {
    const filasSemana = (mapa, donde) => mapa.matriz.map((horas, d) => ({
      clave: DIAS[d], nombre: mayuscula(PLURAL[d]), horas, maximo: mapa.maximo, texto: `Los ${PLURAL[d]}${donde}`
    }));
    const filasDias = (r) => r.dias.map(d => ({
      clave: d.clave, nombre: `${DIAS[indiceDia(aFecha(d.clave))]} ${Number(d.clave.slice(8))}`, horas: d.horas, maximo: r.maximo, texto: mayuscula(diaLargo(d.clave)), fecha: d.clave
    }));
    if (modo === 'fechas') {
      if (!desde) return null;
      const r = horasEntreFechas(tickets, desde, hasta, MAX_DIAS);
      return { total: r.total, porHora: r.porHora, porDia: !!r.dias, diaPico: r.diaPico, filas: r.dias ? filasDias(r) : filasSemana(mapaDeCalorHoras(r.tickets), ' de esas fechas') };
    }
    const todo = mapaDeCalorHoras(tickets);
    const general = todo.matriz.reduce((suma, fila) => suma.map((v, h) => v + fila[h]), Array(24).fill(0));
    if (modo === 'historial') return { total: sumar(general), porHora: general, filas: filasSemana(todo, ' de todo el historial') };
    const semana = horasEntreFechas(tickets, lunes, domingo);
    const delDia = semana.dias.find(d => d.clave === hoy).horas;
    return { total: sumar(delDia), delDia, porHora: semana.porHora, totalSemana: semana.total, general, filas: filasDias(semana) };
  }, [tickets, modo, desde, hasta, hoy, lunes, domingo]);

  const fuera = vista ? vista.porHora.reduce((a, v, h) => a + (HORAS.includes(h) ? 0 : v), 0) : 0;
  const unDia = porFechas && !!desde && desde === hasta;
  // Renglón grande: hoy, o la suma de los días elegidos (con un solo día sería repetirlo)
  const principal = !vista || unDia ? null
    : modo === 'hoy' ? { nombre: 'Hoy', horas: vista.delDia, texto: 'Hoy', fecha: hoy }
    : { nombre: 'Total', horas: vista.porHora, texto: 'En total' };
  const subtitulo = porFechas ? (vista?.porDia ? 'Cada día' : 'Por día de la semana · en esas fechas')
    : esHistorial ? 'Juntando todos los lunes, todos los martes, etc.'
    : `Esta semana · ${tituloFechas(lunes, domingo).toLowerCase()}${vista.totalSemana ? '' : ' · sin tickets todavía'}`;
  const esFutura = (fecha, h) => !!fecha && (fecha > hoy || (fecha === hoy && h > horaActual));
  const esActual = (fecha, h) => fecha === hoy && h === horaActual;
  const faltanCerrados = porFechas && !sinFechas && diasCerrados && desde < haceDias(diasCerrados);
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
          <h2 className="text-base font-semibold text-white tracking-tight">{esHistorial ? 'Todo el historial' : !porFechas ? `Hoy, ${diaLargo(hoy)}` : sinFechas ? 'Elige las fechas' : tituloFechas(desde, hasta)}</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {sinFechas ? 'Pon al menos una fecha para ver sus tickets.'
              : esHistorial ? `${textoTickets(vista.total)}${diasCerrados ? ` · ${periodo}` : ''}. No son solo de esta semana.`
              : porFechas ? (vista.total ? `${textoTickets(vista.total)}.` : 'No se crearon tickets en esas fechas.')
              : vista.total ? `${textoTickets(vista.total)} hasta ahora.` : 'Aún no se crean tickets hoy.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      {vista && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-5">
            {porFechas ? (
              <>
                <DatoHora titulo={unDia ? 'Hora con más tickets ese día' : 'Hora con más tickets en esas fechas'} fila={vista.porHora} vacio="Sin tickets en esas fechas" />
                {!unDia && <Dato titulo="Día con más tickets" valor={vista.diaPico ? mayuscula(enTexto(vista.diaPico.clave, { weekday: 'long', day: 'numeric', month: 'short' })) : '—'} nota={vista.diaPico ? textoTickets(vista.diaPico.cantidad) : vista.total ? 'Varios días empatados' : 'Sin tickets en esas fechas'} />}
              </>
            ) : esHistorial ? (
              <DatoHora titulo="Hora con más tickets en general" fila={vista.porHora} vacio="Sin tickets con hora registrada" />
            ) : (
              <>
                <DatoHora titulo="Hora con más tickets hoy" fila={vista.delDia} vacio="Sin tickets todavía" />
                <DatoHora titulo="Hora con más tickets esta semana" fila={vista.porHora} vacio="Sin tickets esta semana" />
                <DatoHora titulo="Hora con más tickets en todo el historial" fila={vista.general} vacio="Sin tickets con hora registrada" />
              </>
            )}
          </div>

          <div className="overflow-x-auto p-1 -m-1">
            <div key={porFechas ? `${desde}/${hasta}` : modo} className={`calor-mapa min-w-[620px] ${visto ? '' : 'calor-espera'}`} style={{ gridTemplateColumns: `4rem repeat(${HORAS.length}, minmax(0, 1fr))` }} onMouseLeave={() => setDetalle(AYUDA)}>
              <span />
              {HORAS.map(h => <span key={h} className={`text-[11px] text-center tabular-nums ${modo === 'hoy' && h === horaActual ? 'text-white font-semibold' : 'text-slate-400'}`}>{h}:00</span>)}
              {principal && (
                <>
                  <span className="text-sm font-semibold text-white self-center">{principal.nombre}</span>
                  {celdas(principal, 0, true)}
                  <p className="text-xs text-slate-400 pt-4 pb-1" style={{ gridColumn: '1 / -1' }}>{subtitulo}</p>
                </>
              )}
              {vista.filas.map((fila, f) => {
                const esHoy = fila.fecha === hoy;
                return (
                  <React.Fragment key={fila.clave}>
                    <span className={`text-xs self-center whitespace-nowrap ${esHoy ? 'text-white font-semibold' : 'text-slate-400'}`}>{fila.nombre}{esHoy && <span className="text-indigo-400" aria-label="(hoy)"> •</span>}</span>
                    {celdas(fila, f + 2, false)}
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
