import React, { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import TarjetaGrafica from './TarjetaGrafica';
import GraficaTicketsPorDia from './GraficaTicketsPorDia';
import GraficaEstatus from './GraficaEstatus';
import GraficaSla from './GraficaSla';
import GraficaResolucion from './GraficaResolucion';
import { SERIES_TICKETS } from './series';
import { EstadoVacio } from '../Estados';
import { calcularSLA, esTicketCerrado, META_SLA } from '../../utils/sla';
import {
  filtrarPorRango, ticketsPorDia, ticketsPorSemana, semanasDeHistorial, fechaExtrema, conteoPorEstatus, cumplimientoSlaSemanal,
  resolucionPromedio, compararConPeriodoAnterior, formatearMinutos
} from '../../utils/metricas';

const RANGOS = [
  { dias: 1, texto: 'Hoy' },
  { dias: 7, texto: '7 días' },
  { dias: 30, texto: '30 días' },
  { dias: 0, texto: 'Todo' }
];

// Cuánto cambió contra el periodo anterior. Más tickets no es «bueno» ni «malo» por sí mismo: se dice sin color.
const textoVariacion = (comparacion) => {
  if (!comparacion || comparacion.variacion === null) return '';
  if (comparacion.actual === 0) return ` (${comparacion.anterior} en el periodo anterior)`;
  const { variacion } = comparacion;
  if (variacion === 0) return ' (igual que el periodo anterior)';
  return ` (${Math.abs(variacion)}% ${variacion > 0 ? 'más' : 'menos'} que el periodo anterior)`;
};

// Panel de analítica del inicio (solo administradores). Se carga bajo demanda porque usa Recharts.
export default function PanelAnalitica({ tickets, categorias, onFiltrar }) {
  // Arranca en 30 días; si en ese tiempo no hubo tickets arranca en «Todo» para no abrir con las gráficas vacías.
  // null = la persona aún no elige (los tickets pueden llegar después de montar el panel)
  const [rangoElegido, setRango] = useState(null);
  const rango = rangoElegido ?? (filtrarPorRango(tickets, 30).length > 0 ? 30 : 0);
  const [agrupar, setAgrupar] = useState('categoria');

  const datos = useMemo(() => {
    const enRango = filtrarPorRango(tickets, rango);
    const cerrados = enRango.filter(esTicketCerrado);
    const dentroDeSla = cerrados.filter(t => calcularSLA(t, categorias).cumplido).length;
    const resolucion = resolucionPromedio(enRango, 'categoria', 100);
    const minutosTotales = resolucion.reduce((a, r) => a + r.minutos * r.tickets, 0);
    const ticketsResueltos = resolucion.reduce((a, r) => a + r.tickets, 0);
    return {
      enRango,
      cerradosTotal: cerrados.length,
      cumplimientoGlobal: cerrados.length ? Math.round((dentroDeSla / cerrados.length) * 100) : null,
      resolucionGlobal: ticketsResueltos ? Math.round(minutosTotales / ticketsResueltos) : null,
      // Con "Hoy" una sola barra no dice nada: la gráfica muestra la última semana
      // y en «Todo» se agrupa por semana, porque tantos días no se distinguen
      porDia: rango ? ticketsPorDia(tickets, rango === 1 ? 7 : rango) : ticketsPorSemana(tickets, semanasDeHistorial(tickets)),
      estatus: conteoPorEstatus(enRango),
      slaSemanal: cumplimientoSlaSemanal(tickets, categorias, rango <= 7 && rango > 0 ? 4 : rango === 30 ? 6 : semanasDeHistorial(tickets)),
      resolucionCategoria: resolucionPromedio(enRango, 'categoria'),
      resolucionTecnico: resolucionPromedio(enRango, 'tecnico'),
      comparacion: compararConPeriodoAnterior(tickets, rango)
    };
  }, [tickets, categorias, rango]);

  const filtrarPorEstatus = (clave) => {
    if (clave === 'cerrado') onFiltrar('cerrados', '');
    else onFiltrar('activos', clave === 'proceso' ? 'proceso' : 'abierto');
  };

  const selectorRango = (
    <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Periodo de las gráficas">
      {RANGOS.map(r => (
        <button
          key={r.dias}
          onClick={() => setRango(r.dias)}
          aria-pressed={rango === r.dias}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${rango === r.dias ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
        >
          {r.texto}
        </button>
      ))}
    </div>
  );

  const selectorAgrupar = (
    <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Agrupar por">
      {[{ clave: 'categoria', texto: 'Categoría' }, { clave: 'tecnico', texto: 'Técnico' }].map(o => (
        <button
          key={o.clave}
          onClick={() => setAgrupar(o.clave)}
          aria-pressed={agrupar === o.clave}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${agrupar === o.clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}
        >
          {o.texto}
        </button>
      ))}
    </div>
  );

  if (tickets.length === 0) {
    return (
      <div className="bg-slate-800 border border-slate-700 rounded-2xl">
        <EstadoVacio icono={BarChart3} titulo="Aún no hay datos para graficar" descripcion="Cuando se registren tickets, aquí verás tendencias, SLA y tiempos de resolución." />
      </div>
    );
  }

  const sinMovimiento = datos.enRango.length === 0 && datos.porDia.every(d => d.creados === 0 && d.cerrados === 0);
  const ultimo = sinMovimiento ? fechaExtrema(tickets) : null;

  const creados = datos.enRango.length;
  const resumenCreados = `${rango === 1 ? 'Hoy: ' : rango ? `Últimos ${rango} días: ` : 'Todo el historial: '}${creados} ${creados === 1 ? 'creado' : 'creados'}${textoVariacion(datos.comparacion)}, ${creados - datos.cerradosTotal} sin cerrar.`;

  return (
    <section className="space-y-4" aria-label="Analítica">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white tracking-tight">Analítica</h2>
          <p className="text-xs text-slate-400 mt-0.5">Haz clic en un estado, una categoría o un técnico para ver esos tickets en el listado.</p>
        </div>
        {selectorRango}
      </div>

      {sinMovimiento ? (
        <div className="bg-slate-800 border border-slate-700 rounded-2xl px-5 py-8 text-center">
          <p className="text-sm font-medium text-slate-200">{rango === 1 ? 'Sin tickets hoy ni en la última semana' : `Sin tickets en los últimos ${rango} días`}</p>
          {ultimo && <p className="text-xs text-slate-400 mt-1">El más reciente se creó el {ultimo.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
          <button type="button" onClick={() => setRango(0)} className="mt-4 px-4 py-2 rounded-lg text-sm font-medium border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer">Ver todo el historial</button>
        </div>
      ) : (
      <>
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <TarjetaGrafica className="xl:col-span-2" titulo={rango ? 'Tickets por día' : 'Tickets por semana'} descripcion={`${resumenCreados}${rango === 1 ? ' La gráfica muestra la última semana.' : ''}`} leyenda={SERIES_TICKETS}>
          <GraficaTicketsPorDia datos={datos.porDia} porSemana={!rango} />
        </TarjetaGrafica>
        <TarjetaGrafica titulo="Tickets por estado" descripcion={rango === 1 ? 'Creados hoy' : rango ? `Creados en los últimos ${rango} días` : 'Todo el historial'}>
          <GraficaEstatus datos={datos.estatus} onSeleccionar={filtrarPorEstatus} />
        </TarjetaGrafica>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <TarjetaGrafica titulo="Cumplimiento de SLA por semana" descripcion={datos.cumplimientoGlobal === null ? 'Todavía no hay tickets cerrados en este periodo.' : `${datos.cumplimientoGlobal}% se cerró a tiempo en este periodo. La meta es ${META_SLA}%.`}>
          <GraficaSla datos={datos.slaSemanal} />
        </TarjetaGrafica>
        <TarjetaGrafica titulo="Tiempo promedio de resolución" descripcion={datos.resolucionGlobal === null ? 'Solo cuenta tickets cerrados.' : `En general, ${formatearMinutos(datos.resolucionGlobal)} por ticket cerrado.`} acciones={selectorAgrupar}>
          <GraficaResolucion
            datos={agrupar === 'categoria' ? datos.resolucionCategoria : datos.resolucionTecnico}
            esPersona={agrupar === 'tecnico'}
            onSeleccionar={(nombre) => onFiltrar('todos', nombre)}
          />
        </TarjetaGrafica>
      </div>
      </>
      )}
    </section>
  );
}
