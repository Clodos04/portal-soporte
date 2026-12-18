// Pruebas de la migración de contraseñas a bcrypt (scripts/migrar-passwords.cjs) sin ninguna base de datos:
// la lógica pura con filas de ejemplo y el flujo completo con un doble de mysql2 en memoria.
// Ejecutar con: npm run test:passwords
const fs = require('fs');
const path = require('path');
const Module = require('module');

// Red de seguridad: si algo intentara cargar mysql2, la prueba falla en vez de conectarse a una base real
const cargarOriginal = Module._load;
Module._load = function (pedido, ...resto) {
  if (pedido === 'mysql2' || String(pedido).startsWith('mysql2/')) throw new Error('Estas pruebas no deben conectarse a ninguna base de datos');
  return cargarOriginal.call(this, pedido, ...resto);
};

const raiz = path.join(__dirname, '..');
const bcrypt = require('bcryptjs');
const { esHashBcrypt, hashPassword, COSTO_BCRYPT } = require('../passwords.cjs');
const m = require('../scripts/migrar-passwords.cjs');

let fallas = 0;
const ok = (c, n, e = '') => { if (!c) fallas++; console.log(c ? 'OK ' : 'FALLA', n, c ? '' : e); };

const u = (id, username, password, estatus = 'ACTIVO') => ({ id, username, password, estatus });
const hashFalso = (prefijo) => prefijo + 'A'.repeat(60 - prefijo.length); // con forma de bcrypt (60 caracteres)
const ids = (lista) => lista.map(x => x.id).join(',');
// Ningún texto impreso debe contener una contraseña ni un hash
const sinSecretos = (texto, secretos) => secretos
  .filter(s => typeof s === 'string' && s.trim().length >= 4)
  .every(s => !texto.includes(s)) && !/\$2[aby]\$\d{2}\$/.test(texto);

const hashAdmin = hashPassword('Admin#Prueba1');

(async () => {
  try {
    // --- helper compartido con el servidor
    ok(esHashBcrypt(hashAdmin) && hashAdmin.length === 60, 'hashPassword genera un hash bcrypt completo que esHashBcrypt reconoce');
    ok(COSTO_BCRYPT === 10 && hashAdmin.startsWith('$2b$10$'), 'el costo es 10, el mismo que ya usaba el servidor', hashAdmin.slice(0, 7));
    ok(bcrypt.compareSync('Admin#Prueba1', hashAdmin) && !bcrypt.compareSync('admin#prueba1', hashAdmin), 'el hash valida solo la contraseña exacta');
    ok(['$2a$', '$2b$', '$2y$'].every(p => esHashBcrypt(hashFalso(p + '10$'))), 'reconoce los prefijos $2a$, $2b$ y $2y$');
    ok(!esHashBcrypt('$2x$10$abc') && !esHashBcrypt('$2$10$abc') && !esHashBcrypt('$2b$5$abc') && !esHashBcrypt('Texto123') && !esHashBcrypt(null) && !esHashBcrypt(Buffer.from('$2b$10$abc')),
      'texto plano, null, Buffer y prefijos que el servidor no reconoce no cuentan como hash');
    const fuenteServidor = fs.readFileSync(path.join(raiz, 'server.cjs'), 'utf8');
    ok(/require\('\.\/passwords\.cjs'\)/.test(fuenteServidor) && !/const (esHashBcrypt|hashPassword)\s*=/.test(fuenteServidor) && !/hashSync\(/.test(fuenteServidor),
      'server.cjs usa el helper compartido (sin otra definición ni otro costo de bcrypt)');

    // --- plan de migración (función pura)
    const filasMixtas = [
      u(1, 'admin', hashAdmin),
      u(2, 'ana', 'Texto123'),
      u(3, 'beto', hashFalso('$2a$10$')),
      u(4, 'caro', hashFalso('$2y$12$')),
      u(5, 'dani', null),
      u(6, 'eli', ''),
      u(7, 'fer', '  con espacios '),
      u(8, 'gabi', 'Inactiva1', 'INACTIVO'),
      u(9, 'hugo', 'x'.repeat(73)),
      u(10, 'ines', 'ñ'.repeat(36)), // 36 caracteres de 2 bytes: 72 bytes justos
      u(11, 'juan', '€'.repeat(25)), // 25 caracteres de 3 bytes: 75 bytes
      u(12, 'kari', '$2x$10$noEsHashParaElServidor'),
      u(13, 'leo', '$2b$10$cortado'),
      u(14, 'memo', Buffer.from('ClaveBinaria9')),
      u(15, 'nora', undefined),
      u(16, 'oscar', '   ')
    ];
    const secretosMixtos = filasMixtas.map(f => f.password).concat(['ClaveBinaria9']);
    const plan = m.planificarMigracion(filasMixtas);
    ok(plan.total === 16, 'cuenta todos los usuarios revisados', plan.total);
    ok(ids(plan.aMigrar) === '2,7,8,9,10,11,12,16', 'solo se convierten las contraseñas en texto plano', ids(plan.aMigrar));
    ok(plan.yaHasheadas === 4, 'los hashes $2a$, $2b$ y $2y$ ya están bien y no se tocan', plan.yaHasheadas);
    ok(ids(plan.sinPassword) === '5,6,15', 'NULL y vacías no se tocan (no se convierten en la contraseña "null")', ids(plan.sinPassword));
    ok(ids(plan.noTexto) === '14', 'un valor que no es texto (Buffer) se reporta y no se toca', ids(plan.noTexto));
    ok(ids(plan.excedenLimite) === '9,11', 'avisa de las que pasan de 72 bytes, contando bytes y no caracteres', ids(plan.excedenLimite));
    ok(ids(plan.hashesIncompletos) === '13', 'avisa de un hash bcrypt cortado (no mide 60 caracteres)', ids(plan.hashesIncompletos));
    ok(plan.inactivos === 1 && plan.aMigrar.find(f => f.id === 8).inactivo, 'los usuarios inactivos también se convierten', plan.inactivos);
    ok(plan.aMigrar.some(f => f.id === 12), 'un prefijo que el servidor no reconoce ($2x$) se trata como texto plano, igual que en el login');
    ok(plan.aMigrar.some(f => f.id === 16), 'una contraseña solo de espacios se convierte tal cual (el login la acepta hoy)');
    ok(plan.aMigrar.every(f => Object.keys(f).sort().join() === 'excedeLimite,id,inactivo,username'), 'el plan solo trae id, usuario y avisos');
    ok(sinSecretos(JSON.stringify(plan), secretosMixtos), 'el plan no contiene ninguna contraseña ni hash');
    ok(m.planificarMigracion([]).total === 0 && m.planificarMigracion(null).aMigrar.length === 0 && m.planificarMigracion([null]).total === 0, 'sin filas no falla');

    // --- idempotencia: convertir lo planeado y volver a planear no deja nada pendiente
    const convertidas = filasMixtas.map(f => plan.aMigrar.some(x => x.id === f.id) ? { ...f, password: hashPassword(f.password) } : f);
    const segundo = m.planificarMigracion(convertidas);
    ok(segundo.aMigrar.length === 0 && segundo.yaHasheadas === 12, 'una segunda pasada ya no encuentra nada que convertir', `${segundo.aMigrar.length} / ${segundo.yaHasheadas}`);
    ok(plan.aMigrar.every(x => bcrypt.compareSync(filasMixtas.find(f => f.id === x.id).password, convertidas.find(f => f.id === x.id).password)),
      'cada contraseña convertida valida exacta, con espacios y acentos, como compara el login');
    const largo = convertidas.find(f => f.id === 9).password;
    ok(bcrypt.compareSync('x'.repeat(72) + 'otra cosa', largo), 'bcrypt ignora lo que pasa de 72 bytes: por eso se avisa de esas contraseñas');

    // --- resumen impreso
    const lineas = m.lineasResumen(plan);
    const texto = lineas.join('\n');
    const inicio = lineas.findIndex(l => l.startsWith('Pendientes de convertir'));
    const fin = lineas.indexOf('', inicio);
    const listados = lineas.slice(inicio + 1, fin).map(l => (l.match(/^ {2}id (\d+)\s/) || [])[1]).join(',');
    ok(listados === '2,7,8,9,10,11,12,16', 'lista las pendientes con id y usuario', listados);
    ok(/En texto plano \(pendientes\):\s+8 {3}\(1 de usuarios inactivos\)/.test(texto) && /Sin contraseña \(NULL o vacía\):\s+3/.test(texto), 'muestra los conteos');
    ok(sinSecretos(texto, secretosMixtos), 'el resumen no imprime contraseñas ni hashes');
    const raro = m.lineasResumen(m.planificarMigracion([u(1, 'malo\u001b[2J', 'x1234')])).join('\n');
    ok(!raro.includes('\u001b') && raro.includes('malo?[2J'), 'un usuario con caracteres de control no altera la terminal');

    // --- opciones de línea de comandos
    ok(m.leerModo([]) === 'simular' && m.leerModo(['--simular']) === 'simular', 'sin opciones solo simula');
    ok(m.leerModo(['--aplicar']) === 'aplicar', '--aplicar activa la escritura');
    ok(m.leerModo(['--ayuda']) === 'ayuda' && m.leerModo(['-h']) === 'ayuda', '--ayuda muestra el uso');
    let lanzo = false; try { m.leerModo(['--simular', '--aplicar']); } catch { lanzo = true; }
    ok(lanzo, 'no acepta --simular y --aplicar a la vez');
    lanzo = false; try { m.leerModo(['--aplicr']); } catch { lanzo = true; }
    ok(lanzo, 'una opción mal escrita no se toma como simulación ni como aplicación');

    // --- columna usuarios.password
    ok(m.problemaColumna({ tipo: 'varchar', largo: 255 }) === null && m.problemaColumna({ tipo: 'CHAR', largo: 60 }) === null && m.problemaColumna({ tipo: 'text', largo: 65535 }) === null,
      'VARCHAR(255), CHAR(60) y TEXT sirven');
    ok(/45 caracteres/.test(m.problemaColumna({ tipo: 'varchar', largo: 45 }) || ''), 'una columna de menos de 60 caracteres se rechaza (cortaría el hash)');
    ok(m.problemaColumna({ tipo: 'varbinary', largo: 255 }) && m.problemaColumna({ tipo: 'blob', largo: 65535 }), 'una columna binaria se rechaza (el servidor no reconocería el hash)');
    ok(m.problemaColumna(undefined), 'si no existe la columna se rechaza');

    // --- errores: nunca el mensaje crudo de MySQL o de la red
    const errMysql = Object.assign(new Error("Lock wait timeout; UPDATE usuarios SET password = 'Texto123'"), { code: 'ER_LOCK_WAIT_TIMEOUT' });
    ok(/^ER_LOCK_WAIT_TIMEOUT: /.test(m.describirError(errMysql)) && !m.describirError(errMysql).includes('Texto123'), 'un error de MySQL se muestra con su código, sin valores de la consulta');
    const errRed = Object.assign(new Error('connect ECONNREFUSED 10.9.8.7:3306'), { code: 'ECONNREFUSED' });
    const errAcceso = Object.assign(new Error("Access denied for user 'raiz'@'10.9.8.7'"), { code: 'ER_ACCESS_DENIED_ERROR' });
    ok(!m.describirError(errRed).includes('10.9.8.7') && !m.describirError(errAcceso).includes('raiz'), 'no muestra la dirección ni el usuario de la base');
    ok(m.describirError(new m.ErrorMigracion('mensaje propio')) === 'mensaje propio', 'los mensajes propios se muestran tal cual');

    // --- flujo completo con un doble de la base
    const tablaBase = () => [
      u(1, 'admin', hashAdmin),
      u(2, 'ana', 'Texto123'),
      u(3, 'beto', hashFalso('$2a$10$')),
      u(5, 'dani', null),
      u(6, 'eli', ''),
      u(7, 'fer', '  con espacios '),
      u(8, 'gabi', 'Inactiva1', 'INACTIVO'),
      u(11, 'juan', '€'.repeat(25))
    ];
    const secretos = tablaBase().map(f => f.password);

    // Doble de mysql2/promise: tabla `usuarios` en memoria, transacción con deshacer y registro de lo ejecutado
    const crearBase = (filas, op = {}) => {
      const tabla = filas.map(f => ({ ...f }));
      const registro = [];
      let copia = null;
      const consultar = async (sql, params = []) => {
        registro.push({ sql, params });
        if (/INFORMATION_SCHEMA\.COLUMNS/.test(sql)) return [op.columna === null ? [] : [op.columna || { tipo: 'varchar', largo: 255 }]];
        if (/INFORMATION_SCHEMA\.TABLES/.test(sql)) return [[{ motor: op.motor || 'InnoDB' }]];
        if (/FOR UPDATE$/.test(sql)) {
          if (op.alBloquear) op.alBloquear(tabla);
          return [tabla.filter(f => params[0].includes(f.id)).map(f => ({ id: f.id, password: f.password }))];
        }
        if (/^SELECT id, username, password, estatus FROM usuarios/.test(sql)) return [tabla.map(f => ({ ...f }))];
        if (sql === 'UPDATE usuarios SET password = ? WHERE id = ? AND password = ?') {
          const n = registro.filter(r => r.sql.startsWith('UPDATE')).length;
          if (op.fallarEnUpdate === n) throw Object.assign(new Error(`Lock wait timeout; valores ${params.join(' ')}`), { code: 'ER_LOCK_WAIT_TIMEOUT' });
          // Con una intercalación _ci (la habitual), MySQL compara sin distinguir mayúsculas ni espacios al final
          const igual = (a, b) => op.intercalacionCi && typeof a === 'string' && typeof b === 'string'
            ? a.toLowerCase().trimEnd() === b.toLowerCase().trimEnd() : a === b;
          const fila = tabla.find(f => f.id === params[1] && igual(f.password, params[2]));
          if (fila) fila.password = params[0];
          return [{ affectedRows: fila ? 1 : 0 }];
        }
        throw new Error('Consulta no prevista en la prueba: ' + sql);
      };
      return {
        tabla, registro,
        query: consultar,
        execute: consultar,
        beginTransaction: async () => { registro.push({ sql: 'BEGIN' }); copia = tabla.map(f => ({ ...f })); },
        commit: async () => { registro.push({ sql: 'COMMIT' }); copia = null; },
        rollback: async () => { registro.push({ sql: 'ROLLBACK' }); if (copia) tabla.splice(0, tabla.length, ...copia); copia = null; }
      };
    };
    const correr = async (base, modo) => {
      const salida = [];
      const r = await m.ejecutar({ conexion: base, modo, log: (l) => salida.push(String(l)) });
      return { r, salida: salida.join('\n') };
    };
    const escrituras = (base) => base.registro.filter(x => /^(BEGIN|COMMIT|ROLLBACK|UPDATE)/.test(x.sql));

    // simular
    let base = crearBase(tablaBase());
    let { r, salida } = await correr(base, 'simular');
    ok(r.codigo === 0 && escrituras(base).length === 0, 'simular no abre transacción ni escribe nada');
    ok(JSON.stringify(base.tabla) === JSON.stringify(tablaBase()), 'simular deja la tabla igual');
    ok(/RESPALDO/.test(salida) && /--aplicar/.test(salida), 'simular avisa del respaldo y dice cómo aplicar');
    ok(/id 2 +ana/.test(salida) && /id 8 +gabi/.test(salida) && !/id 1 +admin/.test(salida), 'simular lista solo las pendientes, con id y usuario');
    ok(sinSecretos(salida, secretos), 'simular no imprime contraseñas ni hashes');

    // aplicar
    base = crearBase(tablaBase());
    ({ r, salida } = await correr(base, 'aplicar'));
    const reg = base.registro.map(x => x.sql);
    const updates = base.registro.filter(x => x.sql.startsWith('UPDATE'));
    ok(r.codigo === 0 && r.convertidas === 4 && r.pendientesDespues === 0, 'aplicar convierte las 4 pendientes y la verificación queda en 0', JSON.stringify({ c: r.convertidas, p: r.pendientesDespues }));
    ok(reg.indexOf('BEGIN') > -1 && reg.indexOf('BEGIN') < reg.findIndex(s => s.startsWith('UPDATE')) && reg.indexOf('COMMIT') > reg.lastIndexOf(updates[updates.length - 1].sql) && !reg.includes('ROLLBACK'),
      'todas las actualizaciones van dentro de una transacción');
    ok(reg.some(s => /FOR UPDATE$/.test(s)), 'bloquea las filas antes de actualizarlas');
    ok(updates.map(x => x.params[1]).join(',') === '2,7,8,11', 'actualiza por id solo las que estaban en texto plano', updates.map(x => x.params[1]).join(','));
    ok(updates.every(x => x.params[2] === tablaBase().find(f => f.id === x.params[1]).password), 'cada UPDATE exige que la contraseña siga siendo la que se leyó');
    ok([2, 7, 8, 11].every(id => {
      const nueva = base.tabla.find(f => f.id === id).password;
      return esHashBcrypt(nueva) && nueva.startsWith('$2b$10$') && bcrypt.compareSync(tablaBase().find(f => f.id === id).password, nueva);
    }), 'las convertidas son hashes bcrypt de costo 10 que validan la contraseña original');
    ok([1, 3, 5, 6].every(id => base.tabla.find(f => f.id === id).password === tablaBase().find(f => f.id === id).password), 'hashes existentes, NULL y vacías quedan igual');
    ok(/Convertidas a bcrypt:\s+4\b/.test(salida) && /Ya estaban bien \(bcrypt\):\s+2\b/.test(salida), 'imprime cuántas migró y cuántas ya estaban bien');
    ok(/ya no queda ninguna contraseña en texto plano/.test(salida), 'confirma con una lectura nueva que no quedó ninguna en texto plano');
    ok(sinSecretos(salida, secretos.concat(base.tabla.map(f => f.password))), 'aplicar no imprime contraseñas ni hashes (ni los nuevos)');

    // idempotente: correrlo otra vez no hace nada
    const antes = JSON.stringify(base.tabla);
    const nRegistro = base.registro.length;
    ({ r, salida } = await correr(base, 'aplicar'));
    ok(r.codigo === 0 && escrituras({ registro: base.registro.slice(nRegistro) }).length === 0 && JSON.stringify(base.tabla) === antes && /No hay nada que convertir/.test(salida),
      'una segunda corrida con --aplicar no abre transacción ni cambia nada');

    // alguien cambia o borra un usuario mientras corre: no se pisa
    const hashDelServidor = hashPassword('Texto123');
    base = crearBase(tablaBase(), {
      alBloquear: (tabla) => {
        tabla.find(f => f.id === 2).password = hashDelServidor; // la persona inició sesión y el servidor ya la convirtió
        tabla.splice(tabla.findIndex(f => f.id === 7), 1); // un administrador la eliminó
      }
    });
    ({ r, salida } = await correr(base, 'aplicar'));
    ok(base.tabla.find(f => f.id === 2).password === hashDelServidor, 'no pisa una contraseña que cambió mientras corría');
    ok(ids(r.cambiaron) === '2,7' && r.convertidas === 2 && /Cambiaron mientras corría/.test(salida), 'reporta las que cambiaron o se eliminaron y convierte el resto', `${ids(r.cambiaron)} / ${r.convertidas}`);
    // MySQL compararía 'Texto123' y 'TEXTO123' como iguales: la comparación exacta en JS es la que evita pisar el cambio
    base = crearBase(tablaBase(), { intercalacionCi: true, alBloquear: (tabla) => { tabla.find(f => f.id === 2).password = 'TEXTO123'; } });
    ({ r, salida } = await correr(base, 'aplicar'));
    ok(base.tabla.find(f => f.id === 2).password === 'TEXTO123' && ids(r.cambiaron) === '2', 'un cambio que MySQL vería igual (mayúsculas) tampoco se pisa', ids(r.cambiaron));
    ok(r.pendientesDespues === 1 && /quedan 1 en texto plano/.test(salida), 'la verificación final avisa si quedó alguna en texto plano', r.pendientesDespues);

    // un error a la mitad deshace todo
    base = crearBase(tablaBase(), { fallarEnUpdate: 2 });
    let error = null;
    const salidaError = [];
    try { await m.ejecutar({ conexion: base, modo: 'aplicar', log: (l) => salidaError.push(String(l)) }); } catch (e) { error = e; }
    ok(error && error.code === 'ER_LOCK_WAIT_TIMEOUT', 'un error de la base se propaga');
    ok(base.registro.some(x => x.sql === 'ROLLBACK') && !base.registro.some(x => x.sql === 'COMMIT'), 'si falla a la mitad se hace ROLLBACK y no COMMIT');
    ok(JSON.stringify(base.tabla) === JSON.stringify(tablaBase()), 'tras el error la tabla queda como estaba');
    ok(/Se deshizo la transacción/.test(salidaError.join('\n')) && sinSecretos(salidaError.join('\n') + m.describirError(error), secretos), 'avisa que se deshizo, sin mostrar contraseñas');

    // columna que no sirve o contraseñas que no son texto: no se escribe nada
    for (const [nombre, op, filas] of [
      ['columna VARCHAR(45)', { columna: { tipo: 'varchar', largo: 45 } }, tablaBase()],
      ['columna binaria', { columna: { tipo: 'varbinary', largo: 255 } }, tablaBase()],
      ['columna inexistente', { columna: null }, tablaBase()],
      ['una contraseña guardada como Buffer', {}, tablaBase().concat([u(20, 'memo', Buffer.from('ClaveBinaria9'))])]
    ]) {
      base = crearBase(filas, op);
      ({ r, salida } = await correr(base, 'aplicar'));
      ok(r.codigo === 1 && escrituras(base).length === 0 && /No se aplicó nada/.test(salida), `${nombre}: --aplicar se niega y no escribe nada`);
    }
    base = crearBase(tablaBase(), { columna: { tipo: 'varchar', largo: 45 } });
    ({ r, salida } = await correr(base, 'simular'));
    ok(r.codigo === 0 && /Antes de aplicar hay que corregir/.test(salida), 'simular también avisa del problema de la columna');

    // tabla sin transacciones (MyISAM): avisa pero convierte
    base = crearBase(tablaBase(), { motor: 'MyISAM' });
    ({ r, salida } = await correr(base, 'aplicar'));
    ok(r.codigo === 0 && r.convertidas === 4 && /no admite transacciones/.test(salida), 'con MyISAM avisa que no hay transacción y convierte igual');

    // --- línea de comandos: los errores de uso no llegan a conectarse
    const errorOriginal = console.error;
    const logOriginal = console.log;
    let impreso = '';
    console.error = (t) => { impreso += String(t); };
    console.log = (t) => { impreso += String(t); };
    let codigo;
    try { codigo = await m.main(['--aplicr']); } finally { console.error = errorOriginal; console.log = logOriginal; }
    ok(codigo === 2 && /Opción desconocida/.test(impreso) && /Uso:/.test(impreso), 'una opción desconocida muestra el uso y termina sin conectarse', `${codigo} ${impreso.slice(0, 60)}`);
    impreso = '';
    console.log = (t) => { impreso += String(t); };
    try { codigo = await m.main(['--ayuda']); } finally { console.log = logOriginal; }
    ok(codigo === 0 && /--aplicar/.test(impreso), '--ayuda muestra el uso');
  } catch (e) {
    console.log('ERROR de prueba:', e.stack);
    fallas++;
  }
  console.log(fallas ? fallas + ' FALLAS' : 'TODO OK');
  process.exit(fallas ? 1 : 0);
})();
