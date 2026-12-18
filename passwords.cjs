// Contraseñas de los usuarios del portal: una sola definición para el servidor (server.cjs) y para
// scripts/migrar-passwords.cjs, así los dos reconocen un hash bcrypt y lo generan exactamente igual.
const bcrypt = require('bcryptjs');

// Costo (rondas) de bcrypt para los hashes nuevos. Cambiarlo no invalida los ya guardados: cada hash lleva su costo.
const COSTO_BCRYPT = 10;

// Cuenta como hash bcrypt lo que empieza con $2a$, $2b$ o $2y$ seguido del costo en dos dígitos.
// Cualquier otro valor se trata como contraseña en texto plano.
const esHashBcrypt = (valor) => typeof valor === 'string' && /^\$2[aby]\$\d{2}\$/.test(valor);
const hashPassword = (plano) => bcrypt.hashSync(String(plano), COSTO_BCRYPT);

module.exports = { COSTO_BCRYPT, esHashBcrypt, hashPassword };
