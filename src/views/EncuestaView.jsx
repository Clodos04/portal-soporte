import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Star } from 'lucide-react';
import { nombrePresentable, normalizarTexto } from '../utils/texto';
import { esTicketCerrado } from '../utils/sla';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, CAMPO, ETIQUETA } from '../utils/estilos';
import { EstadoVacio } from '../components/Estados';

// Escala del 1 al 5 en una sola fila: 5 siempre es lo mejor
function Escala({ id, pregunta, minimo, maximo, valor, onCambiar }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-100">{pregunta}</legend>
      <div className="grid grid-cols-5 gap-2 mt-3 max-w-md">
        {[1, 2, 3, 4, 5].map(n => (
          <label key={n} className={`h-11 rounded-lg border flex items-center justify-center text-sm font-medium tabular-nums cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-indigo-400 ${valor === n ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500/60 hover:text-white'}`}>
            <input type="radio" name={id} value={n} checked={valor === n} onChange={() => onCambiar(n)} className="sr-only" aria-label={n === 1 ? `1, ${minimo}` : n === 5 ? `5, ${maximo}` : String(n)} />
            {n}
          </label>
        ))}
      </div>
      <div className="flex justify-between text-xs text-slate-400 mt-1.5 max-w-md" aria-hidden="true"><span>{minimo}</span><span>{maximo}</span></div>
    </fieldset>
  );
}

function EncuestaView({ tickets, user, ticketEspecifico, onRegresar, onGuardarEncuesta }) {
  const [notas, setNotas] = useState({ p1: 0, p2: 0, p3: 0, p4: 0 });
  const [resuelto, setResuelto] = useState('');
  const [comentarios, setComentarios] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const poner = (pregunta) => (n) => { setError(''); setNotas(prev => ({ ...prev, [pregunta]: n })); };

  // La solicitud elegida o, si se llega sin una, la más reciente que ya se cerró
  const ticket = ticketEspecifico || tickets.find(t => esTicketCerrado(t) && normalizarTexto(t.creador) === normalizarTexto(user?.name)) || null;
  const conTecnico = ticket?.tecnico && normalizarTexto(ticket.tecnico) !== 'SIN ASIGNAR';
  const tecnico = conTecnico ? nombrePresentable(ticket.tecnico) : 'el equipo de soporte';

  const guardar = async (e) => {
    e.preventDefault();
    if (enviando) return;
    // Todas las preguntas son obligatorias: lo que no se contesta no se cuenta como un 5
    if (Object.values(notas).some(n => !n) || !resuelto) { setError('Responde las cinco preguntas para poder enviar la encuesta.'); return; }
    setError('');
    setEnviando(true);
    const resultado = await onGuardarEncuesta({
      ticket_id: ticket.id,
      folio: ticket.folio,
      cliente_username: user?.username || 'cliente',
      tecnico: conTecnico ? ticket.tecnico.toUpperCase() : 'SOPORTE GENERAL',
      categoria: ticket.categoria,
      calificacion: notas.p1, // la satisfacción general es la calificación que se promedia en los reportes
      comentarios: comentarios.trim(),
      // escala 2: en la pregunta 4, 5 = «Muy fácil» (en las encuestas anteriores era 5 = «Muy difícil»)
      respuestas: { ...notas, p5: resuelto, escala: 2 }
    });
    setEnviando(false);
    if (resultado && resultado.ok === false) { setError(resultado.error || 'No se pudo guardar la encuesta.'); return; }
    setEnviado(true);
  };

  if (!ticket || enviado) {
    return (
      <div className="animate-fade-in max-w-2xl mx-auto bg-slate-800 rounded-2xl border border-slate-700">
        {enviado
          ? <EstadoVacio icono={CheckCircle2} titulo="¡Gracias por calificar la atención!" descripcion="Tu opinión ayuda a mejorar el servicio." accion="Volver al inicio" onAccion={onRegresar} />
          : <EstadoVacio icono={Star} titulo="No hay solicitudes por calificar" descripcion="Cuando se cierre una de tus solicitudes podrás calificarla." accion="Volver al inicio" onAccion={onRegresar} />}
      </div>
    );
  }

  return (
    <div className="animate-fade-in max-w-2xl mx-auto space-y-5 text-slate-200">
      <button type="button" onClick={onRegresar} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-400 hover:text-white transition-colors cursor-pointer">
        <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /> Inicio
      </button>
      <form onSubmit={guardar} className="bg-slate-800 rounded-2xl border border-slate-700">
        <header className="px-5 sm:px-7 py-5 border-b border-slate-700">
          <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">¿Cómo te atendieron?</h1>
          <p className="text-sm text-slate-400 mt-1">Solicitud #{ticket.folio}{ticket.asunto ? `: ${ticket.asunto}` : ''}. Atendió {tecnico}.</p>
        </header>
        <div className="px-5 sm:px-7 py-6 space-y-7">
          <Escala id="p1" pregunta="¿Qué tan satisfecho estás con la solución?" minimo="Nada satisfecho" maximo="Muy satisfecho" valor={notas.p1} onCambiar={poner('p1')} />
          <Escala id="p2" pregunta="¿Cómo fue la amabilidad de quien te atendió?" minimo="Muy mala" maximo="Excelente" valor={notas.p2} onCambiar={poner('p2')} />
          <Escala id="p3" pregunta="¿Cómo calificas su conocimiento del tema?" minimo="Muy malo" maximo="Excelente" valor={notas.p3} onCambiar={poner('p3')} />
          <Escala id="p4" pregunta="¿Qué tan fácil fue resolver tu solicitud?" minimo="Muy difícil" maximo="Muy fácil" valor={notas.p4} onCambiar={poner('p4')} />
          <fieldset>
            <legend className="text-sm font-medium text-slate-100">¿Quedó resuelto tu problema?</legend>
            <div className="grid grid-cols-3 gap-2 mt-3 max-w-md">
              {[['Si', 'Sí'], ['Parcialmente', 'En parte'], ['No', 'No']].map(([clave, texto]) => (
                <label key={clave} className={`h-11 rounded-lg border flex items-center justify-center text-sm font-medium cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-indigo-400 ${resuelto === clave ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500/60 hover:text-white'}`}>
                  <input type="radio" name="p5" value={clave} checked={resuelto === clave} onChange={() => { setError(''); setResuelto(clave); }} className="sr-only" />
                  {texto}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="encuesta-comentarios" className={`${ETIQUETA} !text-sm !text-slate-100`}>¿Qué podríamos hacer mejor? (opcional)</label>
            <textarea id="encuesta-comentarios" rows="3" value={comentarios} onChange={(e) => setComentarios(e.target.value)} className={`${CAMPO} resize-none`} />
          </div>
          {error && <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3">{error}</p>}
        </div>
        <footer className="flex justify-end gap-2 px-5 sm:px-7 py-4 border-t border-slate-700">
          <button type="button" onClick={onRegresar} className={BOTON_SECUNDARIO}>Ahora no</button>
          <button type="submit" disabled={enviando} className={BOTON_PRIMARIO}>{enviando ? 'Enviando…' : 'Enviar'}</button>
        </footer>
      </form>
    </div>
  );
}

export default EncuestaView;
