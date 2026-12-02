const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const ALGORITMO = 'HS256';
const DURACION_SEGUNDOS = 60 * 60; // 1 hora

function secreto() {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 32) {
    throw new Error('JWT_SECRET no está configurado o tiene menos de 32 caracteres.');
  }
  return s;
}

/** Crea un token de sesión de 1 hora con el id y el rol del usuario. */
function firmar(usuario) {
  const jti = crypto.randomUUID();
  const token = jwt.sign({ rol: usuario.rol }, secreto(), {
    algorithm: ALGORITMO,
    expiresIn: DURACION_SEGUNDOS,
    subject: usuario.id,
    jwtid: jti,
  });
  const { exp } = jwt.decode(token);
  return { token, jti, expiraEn: new Date(exp * 1000) };
}

/** Devuelve el contenido del token si es válido y no expiró; si no, null. */
function verificar(token) {
  const clave = secreto(); // fuera del try: si falta JWT_SECRET es un error de configuración, no un 401
  try {
    const payload = jwt.verify(token, clave, { algorithms: [ALGORITMO] });
    if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') return null;
    return payload;
  } catch (_) {
    return null;
  }
}

module.exports = { firmar, verificar, DURACION_SEGUNDOS };
