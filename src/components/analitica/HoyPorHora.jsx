import React, { useEffect, useMemo, useState } from 'react';
import { filtrarPorRango, mapaDeCalorHoras, horaPico, textoTickets } from '../../utils/metricas';
import useAlVerse from '../../hooks/useAlVerse';
import { CeldaCalor, EscalaCalor } from './calor';

const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const PLURAL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];
// Horario de atención: de 08:00 a 22:00 (última columna: 21:00 a 21:59)
const HORAS = Array.from({ length: 14 }, (_, i) => 8 + i);
const tramo = (h) => `${h}:00 a ${h + 1}:00`;
const AYUDA = 'Pasa el cursor por una hora para ver el detalle.';

function Dato({ titulo, pico, vacio }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-400">{titulo}</p>
      <p className="text-lg font-semibold text-white mt-0.5">{pico ? pico.horas.map(tramo).join(' y ') : '—'}</p>
      <p className="text-xs text-slate-400">{pico ? textoTickets(pico.cantidad) + (pico.horas.length > 1 ? ' en cada una' : '') : vacio}</p>
    </div>
  );
}

// Inicio: los tickets de hoy hora por hora y, debajo, en qué horas suelen llegar cada día de la semana.
export default function HoyPorHora({ tickets, periodo }) {
  const [ahora, setAhora] = useState(() => new Date());
  const [detalle, setDetalle] = useState(AYUDA);
  const [ref, visto] = useAlVerse();

  // El portal se queda abierto todo el turno: la hora actual (y el día) avanzan solos
  useEffect(() => {
    const reloj = setInterval(() => setAhora(new Date()), 60000);
    return () => clearInterval(reloj);
  }, []);

  const dia = (ahora.getDay() + 6) % 7;
  const horaActual = ahora.getHours();
  const { hoy, maximoHoy, historico, porHora } = useMemo(() => {
    const delDia = mapaDeCalorHoras(filtrarPorRango(tickets, 1, ahora));
    const todo = mapaDeCalorHoras(tickets);
    return {
      hoy: delDia.matriz[dia],
      maximoHoy: delDia.maximo,
      historico: todo,
      porHora: todo.matriz.reduce((suma, fila) => suma.map((v, h) => v + fila[h]), Array(24).fill(0))
    };
  }, [tickets, ahora, dia]);

  const totalHoy = hoy.reduce((a, b) => a + b, 0);
  const fuera = porHora.reduce((a, v, h) => a + (HORAS.includes(h) ? 0 : v), 0);
  const fechaLarga = ahora.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section ref={ref} className="bg-slate-800 rounded-2xl shadow-lg p-5 sm:p-6 border border-slate-700" aria-label="Tickets por hora">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white tracking-tight">Hoy, {fechaLarga}</h2>
          <p className="text-xs text-slate-400 mt-0.5">{totalHoy === 0 ? 'Aún no se crean tickets hoy.' : `${textoTickets(totalHoy)} hasta ahora.`}</p>
        </div>
        <EscalaCalor />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-5">
        <Dato titulo="Hora con más tickets hoy" pico={horaPico(hoy)} vacio="Sin tickets todavía" />
        <Dato titulo={`Hora con más tickets los ${PLURAL[dia]}`} pico={horaPico(historico.matriz[dia])} vacio={`Sin tickets en ${PLURAL[dia]}`} />
        <Dato titulo="Hora con más tickets en general" pico={horaPico(porHora)} vacio="Sin tickets con hora registrada" />
      </div>

      <div className="overflow-x-auto p-1 -m-1">
        <div className={`calor-mapa min-w-[620px] ${visto ? '' : 'calor-espera'}`} style={{ gridTemplateColumns: `2.75rem repeat(${HORAS.length}, minmax(0, 1fr))` }} onMouseLeave={() => setDetalle(AYUDA)}>
          <span />
          {HORAS.map(h => <span key={h} className={`text-[11px] text-center tabular-nums ${h === horaActual ? 'text-white font-semibold' : 'text-slate-400'}`}>{h}:00</span>)}
          <span className="text-sm font-semibold text-white self-center">Hoy</span>
          {HORAS.map((h, i) => (
            <CeldaCalor key={h} alta cantidad={hoy[h]} maximo={maximoHoy} orden={i} futura={h > horaActual && !hoy[h]} actual={h === horaActual} texto={`Hoy de ${tramo(h)}: ${textoTickets(hoy[h])}`} onVer={setDetalle} />
          ))}

          <p className="text-xs text-slate-400 pt-4 pb-1" style={{ gridColumn: '1 / -1' }}>Por día de la semana · {periodo}</p>
          {DIAS.map((nombre, d) => (
            <React.Fragment key={nombre}>
              <span className={`text-xs self-center ${d === dia ? 'text-white font-semibold' : 'text-slate-400'}`}>{nombre}{d === dia && <span className="text-indigo-400" aria-label="(hoy)"> •</span>}</span>
              {HORAS.map((h, i) => (
                <CeldaCalor key={h} cantidad={historico.matriz[d][h]} maximo={historico.maximo} orden={i + d + 2} texto={`Los ${PLURAL[d]} de ${tramo(h)}: ${textoTickets(historico.matriz[d][h])}`} onVer={setDetalle} />
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-300 mt-3 min-h-4">
        {detalle}{detalle === AYUDA && fuera > 0 && ` ${fuera === 1 ? '1 ticket se creó' : `${fuera} tickets se crearon`} fuera del horario de atención y no aparecen en el mapa.`}
      </p>
    </section>
  );
}
