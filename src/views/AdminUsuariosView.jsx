import React, { useState } from 'react';
import { Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { nombrePresentable, nombreSiEstaEnMayusculas, normalizarTexto, textoDeCatalogo } from '../utils/texto';
import { BOTON_PRIMARIO, BOTON_SECUNDARIO, BOTON_ICONO, BOTON_ICONO_PELIGRO, CAMPO, ETIQUETA } from '../utils/estilos';
import usePantallaChica from '../hooks/usePantallaChica';
import { useAvisos } from '../components/Avisos';
import Encabezado from '../components/Encabezado';
import EtiquetaActivo from '../components/EtiquetaActivo';
import { EstadoVacio } from '../components/Estados';

// Áreas internas; las demás campañas llegan de Centinela
const AREAS = ['TI', 'OPERACIONES', 'VENTAS', 'ADMINISTRACION'];
const VACIO = { nombre: '', paterno: '', materno: '', username: '', password: '', nivel: 'CLIENTE', campana: AREAS[0], estatus: 'ACTIVO', gruposAsignados: [] };

const esAdministrador = (u) => String(u.nivel || '').toUpperCase().includes('ADMIN');
const nombreCompleto = (u) => nombrePresentable([u.nombre, u.paterno, u.materno].filter(Boolean).join(' '));
const pedir = async (url, metodo, cuerpo) => {
  try {
    const res = await fetch(url, { method: metodo, headers: { 'Content-Type': 'application/json' }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) });
    const datos = await res.json().catch(() => ({}));
    return { ok: res.ok, datos, error: datos.error || 'No se pudo guardar. Intenta de nuevo.' };
  } catch {
    return { ok: false, error: 'No hay conexión con el servidor. Intenta de nuevo.' };
  }
};

function Campo({ id, etiqueta, ayuda, children }) {
  return (
    <div>
      <label htmlFor={id} className={ETIQUETA}>{etiqueta}</label>
      {children}
      {ayuda && <p className="mt-1.5 text-xs text-slate-400">{ayuda}</p>}
    </div>
  );
}

function FormularioUsuario({ usuario, campanas, grupos, onGuardar, onCancelar }) {
  const { avisar } = useAvisos();
  const [datos, setDatos] = useState(() => (usuario ? {
    ...VACIO,
    nombre: usuario.nombre || '', paterno: usuario.paterno || '', materno: usuario.materno || '', username: usuario.username || '',
    nivel: esAdministrador(usuario) ? 'ADMINISTRADOR' : 'CLIENTE',
    campana: usuario.campana || AREAS[0], estatus: usuario.estatus || 'ACTIVO', gruposAsignados: usuario.gruposAsignados || []
  } : VACIO));
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo) => (e) => setDatos(prev => ({ ...prev, [campo]: e.target.value }));
  const alternarGrupo = (g) => setDatos(prev => ({ ...prev, gruposAsignados: prev.gruposAsignados.includes(g) ? prev.gruposAsignados.filter(x => x !== g) : [...prev.gruposAsignados, g] }));

  const opcionesCampana = [...new Set([...AREAS, ...campanas, datos.campana].filter(Boolean))];
  // Los tickets se ligan a la persona por nombre y apellido paterno: si cambian, sus tickets anteriores dejan de ser «suyos»
  const cambiaNombre = usuario && normalizarTexto(`${datos.nombre} ${datos.paterno}`) !== normalizarTexto(`${usuario.nombre} ${usuario.paterno}`);

  const guardar = async (e) => {
    e.preventDefault();
    if (guardando) return;
    const envio = {
      ...datos,
      nombre: datos.nombre.trim().toUpperCase(), paterno: datos.paterno.trim().toUpperCase(), materno: datos.materno.trim().toUpperCase(),
      username: datos.username.trim().toLowerCase(), password: datos.password.trim()
    };
    setGuardando(true);
    const res = await pedir(usuario ? `/api/usuarios/${usuario.id}` : '/api/usuarios', usuario ? 'PUT' : 'POST', envio);
    setGuardando(false);
    if (!res.ok) { avisar(res.error, 'error'); return; }
    const { password: _omitida, ...sinClave } = envio;
    avisar(usuario ? 'Usuario actualizado.' : 'Usuario creado.', 'exito');
    onGuardar(usuario ? { ...usuario, ...sinClave } : { ...sinClave, id: res.datos.id });
  };

  return (
    <div className="animate-fade-in max-w-3xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo={usuario ? 'Editar usuario' : 'Nuevo usuario'} descripcion={usuario ? nombreCompleto(usuario) : 'Crea la cuenta con la que la persona va a entrar al portal.'} />
      <form onSubmit={guardar} className="bg-slate-800 rounded-2xl border border-slate-700 p-5 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Campo id="usuario-nombre" etiqueta="Nombre"><input id="usuario-nombre" type="text" required autoComplete="off" value={datos.nombre} onChange={cambiar('nombre')} className={CAMPO} /></Campo>
          <Campo id="usuario-paterno" etiqueta="Apellido paterno"><input id="usuario-paterno" type="text" required autoComplete="off" value={datos.paterno} onChange={cambiar('paterno')} className={CAMPO} /></Campo>
          <Campo id="usuario-materno" etiqueta="Apellido materno"><input id="usuario-materno" type="text" autoComplete="off" value={datos.materno} onChange={cambiar('materno')} className={CAMPO} /></Campo>
        </div>
        {cambiaNombre && (
          <p role="status" className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-4 py-3">
            Si cambias el nombre o el apellido paterno, esta persona dejará de ver las solicitudes que ya tenía: quedan guardadas con el nombre anterior.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Campo id="usuario-username" etiqueta="Usuario para entrar"><input id="usuario-username" type="text" required autoComplete="off" autoCapitalize="none" spellCheck="false" placeholder="Por ejemplo, jperez" value={datos.username} onChange={cambiar('username')} className={CAMPO} /></Campo>
          <Campo id="usuario-clave" etiqueta="Contraseña" ayuda={usuario ? 'Déjala en blanco para no cambiarla. Si la cambias, se cierran sus sesiones abiertas.' : undefined}>
            <input id="usuario-clave" type="password" required={!usuario} autoComplete="new-password" value={datos.password} onChange={cambiar('password')} className={CAMPO} />
          </Campo>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Campo id="usuario-nivel" etiqueta="Tipo de cuenta" ayuda={datos.nivel === 'CLIENTE' ? 'Reporta y ve solo sus solicitudes.' : 'Atiende tickets y administra el portal.'}>
            <select id="usuario-nivel" value={datos.nivel} onChange={cambiar('nivel')} className={CAMPO}>
              <option value="CLIENTE">Cliente</option>
              <option value="ADMINISTRADOR">Administrador</option>
            </select>
          </Campo>
          <Campo id="usuario-campana" etiqueta="Campaña o área">
            <select id="usuario-campana" value={datos.campana} onChange={cambiar('campana')} className={CAMPO}>
              {opcionesCampana.map(c => <option key={c} value={c}>{AREAS.includes(c) ? textoDeCatalogo(c) : c}</option>)}
            </select>
          </Campo>
          <Campo id="usuario-estatus" etiqueta="Estado" ayuda={datos.estatus === 'BAJA' ? 'No podrá entrar al portal.' : undefined}>
            <select id="usuario-estatus" value={datos.estatus} onChange={cambiar('estatus')} className={CAMPO}>
              <option value="ACTIVO">Activo</option>
              <option value="BAJA">Baja</option>
            </select>
          </Campo>
        </div>

        {datos.nivel === 'ADMINISTRADOR' && (
          <fieldset>
            <legend className={ETIQUETA}>Grupos que atiende</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 bg-slate-900 border border-slate-700 rounded-lg p-2 max-h-52 overflow-y-auto">
              {grupos.length === 0 && <p className="text-sm text-slate-400 px-2 py-1.5">Todavía no hay grupos.</p>}
              {grupos.map(g => (
                <label key={g} className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-slate-800 cursor-pointer text-sm text-slate-200 min-w-0">
                  <input type="checkbox" checked={datos.gruposAsignados.includes(g)} onChange={() => alternarGrupo(g)} className="accent-indigo-500 w-4 h-4 shrink-0 cursor-pointer" />
                  <span className="truncate">{textoDeCatalogo(g)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="flex justify-end gap-2 pt-5 border-t border-slate-700">
          <button type="button" onClick={onCancelar} className={BOTON_SECUNDARIO}>Cancelar</button>
          <button type="submit" disabled={guardando} className={BOTON_PRIMARIO}>{guardando ? 'Guardando…' : usuario ? 'Guardar cambios' : 'Crear usuario'}</button>
        </div>
      </form>
    </div>
  );
}

function AdminUsuariosView({ grupos = [], campanas = [], usuarios = [], setUsuarios, user }) {
  const { avisar, confirmar } = useAvisos();
  const enCelular = usePantallaChica();
  const [editando, setEditando] = useState(null); // null = lista, 'nuevo' o el usuario
  const [busqueda, setBusqueda] = useState('');
  const [tipo, setTipo] = useState('todos');

  if (editando) {
    return (
      <FormularioUsuario
        usuario={editando === 'nuevo' ? null : editando}
        campanas={campanas}
        grupos={grupos}
        onCancelar={() => setEditando(null)}
        onGuardar={(guardado) => {
          setUsuarios(prev => (prev.some(u => u.id === guardado.id) ? prev.map(u => (u.id === guardado.id ? guardado : u)) : [...prev, guardado]));
          setEditando(null);
        }}
      />
    );
  }

  const eliminar = async (u) => {
    if (!(await confirmar(`¿Eliminar a ${nombreCompleto(u)}? Ya no podrá entrar; sus tickets se conservan. Si solo quieres impedirle el acceso, edítalo y ponlo en «Baja».`, { textoConfirmar: 'Eliminar' }))) return;
    const res = await pedir(`/api/usuarios/${u.id}`, 'DELETE');
    if (!res.ok) { avisar(res.error, 'error'); return; }
    setUsuarios(prev => prev.filter(x => x.id !== u.id));
    avisar(`Se eliminó a ${nombreCompleto(u)}.`, 'exito');
  };

  const TIPOS = [
    { clave: 'todos', texto: 'Todos', pasa: () => true },
    { clave: 'admin', texto: 'Administradores', pasa: esAdministrador },
    { clave: 'cliente', texto: 'Clientes', pasa: (u) => !esAdministrador(u) }
  ];
  const buscado = normalizarTexto(busqueda);
  const visibles = usuarios
    .filter(TIPOS.find(t => t.clave === tipo).pasa)
    .filter(u => !buscado || normalizarTexto([u.nombre, u.paterno, u.materno, u.username, u.campana].join(' ')).includes(buscado))
    .sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es'));

  // El usuario para entrar no se repite; el servidor tampoco permite eliminar la cuenta propia
  const esCuentaPropia = (u) => !!user?.username && normalizarTexto(u.username) === normalizarTexto(user.username);
  const acciones = (u) => (
    <div className="flex justify-end">
      <button type="button" onClick={() => setEditando(u)} title="Editar" aria-label={`Editar a ${nombreCompleto(u)}`} className={BOTON_ICONO}><Pencil size={15} strokeWidth={1.75} /></button>
      {!esCuentaPropia(u) && (
        <button type="button" onClick={() => eliminar(u)} title="Eliminar" aria-label={`Eliminar a ${nombreCompleto(u)}`} className={BOTON_ICONO_PELIGRO}><Trash2 size={15} strokeWidth={1.75} /></button>
      )}
    </div>
  );
  const quien = (u) => (
    <>
      <p className="font-medium text-white">{nombreCompleto(u)}</p>
      <p className="text-xs text-slate-400 mt-0.5 font-mono">{u.username}</p>
    </>
  );
  const nivel = (u) => (esAdministrador(u) ? 'Administrador' : 'Cliente');

  return (
    <div className="animate-fade-in max-w-7xl mx-auto space-y-5 text-slate-200">
      <Encabezado titulo="Usuarios" descripcion="Quién entra al portal y qué puede hacer.">
        <button type="button" onClick={() => setEditando('nuevo')} className={BOTON_PRIMARIO}><UserPlus size={16} strokeWidth={1.75} aria-hidden="true" /> Nuevo usuario</button>
      </Encabezado>

      <div className="bg-slate-800 rounded-2xl border border-slate-700 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 basis-full sm:basis-64 min-w-0">
            <Search size={15} strokeWidth={1.75} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden="true" />
            <input type="text" aria-label="Buscar usuarios" placeholder="Buscar por nombre, usuario o campaña…" autoComplete="off" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} className={`${CAMPO} !pl-9 !py-2`} />
          </div>
          <div className="inline-flex rounded-lg border border-slate-700 bg-slate-900 p-0.5" role="group" aria-label="Tipo de cuenta">
            {TIPOS.map(t => (
              <button key={t.clave} type="button" onClick={() => setTipo(t.clave)} aria-pressed={tipo === t.clave}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${tipo === t.clave ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'}`}>
                {t.texto} <span className="text-xs tabular-nums text-slate-400">{usuarios.filter(t.pasa).length}</span>
              </button>
            ))}
          </div>
        </div>

        {visibles.length === 0 ? (
          <EstadoVacio icono={Users} titulo={usuarios.length === 0 ? 'No hay usuarios registrados' : 'Nadie coincide con la búsqueda'} />
        ) : enCelular ? (
          <ul className="space-y-2.5">
            {visibles.map(u => (
              <li key={u.id} className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-900/60 p-3.5">
                <div className="flex-1 min-w-0">
                  {quien(u)}
                  <p className="text-xs text-slate-400 mt-1.5">{nivel(u)} · {nombreSiEstaEnMayusculas(u.campana) || 'Sin campaña'}</p>
                  <div className="mt-2"><EtiquetaActivo estatus={u.estatus} /></div>
                </div>
                {acciones(u)}
              </li>
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto border border-slate-700 rounded-xl">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-slate-700/60 text-slate-300 text-xs">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Nombre</th>
                  <th scope="col" className="px-4 py-3 font-medium">Tipo</th>
                  <th scope="col" className="px-4 py-3 font-medium">Campaña</th>
                  <th scope="col" className="px-4 py-3 font-medium">Grupos</th>
                  <th scope="col" className="px-4 py-3 font-medium">Estado</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Editar o eliminar</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700">
                {visibles.map(u => (
                  <tr key={u.id} className="hover:bg-slate-700/40 transition-colors">
                    <td className="px-4 py-2.5">{quien(u)}</td>
                    <td className="px-4 py-2.5">{nivel(u)}</td>
                    <td className="px-4 py-2.5">{AREAS.includes(u.campana) ? textoDeCatalogo(u.campana) : u.campana || '—'}</td>
                    <td className="px-4 py-2.5 max-w-64">{esAdministrador(u) && u.gruposAsignados?.length > 0 ? u.gruposAsignados.map(textoDeCatalogo).join(', ') : '—'}</td>
                    <td className="px-4 py-2.5"><EtiquetaActivo estatus={u.estatus} /></td>
                    <td className="px-2 py-1.5">{acciones(u)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default AdminUsuariosView;
