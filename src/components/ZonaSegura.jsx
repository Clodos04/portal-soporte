import React from 'react';

// Si algo dentro falla al mostrarse, solo esa parte se cambia por un aviso; el resto del portal sigue funcionando.
export default class ZonaSegura extends React.Component {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  componentDidCatch(error) {
    console.error(`No se pudo mostrar «${this.props.nombre}»:`, error);
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    return (
      <div role="alert" className="bg-slate-800 border border-slate-700 rounded-2xl px-5 py-8 text-center">
        <p className="text-sm font-medium text-slate-200">No se pudo mostrar «{this.props.nombre}»</p>
        <p className="text-xs text-slate-400 mt-1">Lo demás del portal sigue funcionando.</p>
        <button type="button" onClick={() => this.setState({ fallo: false })} className="mt-4 px-4 py-2 rounded-lg text-sm font-medium border border-slate-700 text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer">Reintentar</button>
      </div>
    );
  }
}
