/**
 * Crea (o actualiza) un usuario del panel de administración.
 * La contraseña se pide por teclado (no se ve al escribir) y nunca queda en el código ni en el historial.
 *
 * Uso:   node scripts/crear_usuario.js correo@dominio.cl ADMIN "Nombre Apellido"
 * Roles: ADMIN | EDITOR
 */
const path = require('path');
const readline = require('readline');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
require('../src/shared/infrastructure/firebase/firebaseAdmin'); // inicializa Firebase (termina si faltan variables)
const usuarioRepository = require('../src/modules/autenticacion/infrastructure/repositories/FirestoreUsuarioRepository');
const passwordHasher = require('../src/modules/autenticacion/infrastructure/services/PasswordHasher');
const { ROLES_VALIDOS, esRolValido } = require('../src/modules/autenticacion/domain/roles');

function preguntar(texto) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(texto, (r) => { rl.close(); resolve(r.trim()); });
  });
}

function pedirOculto(texto) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) return reject(new Error('Ejecuta este script directamente en la terminal (no con redirecciones).'));
    process.stdout.write(texto);
    let valor = '';
    function terminar() {
      stdin.removeListener('data', alDato);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
    }
    function alDato(chunk) {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') { terminar(); return resolve(valor); }
        if (c === '\u0003') { terminar(); process.exit(130); } // Ctrl+C
        if (c === '\u007f' || c === '\b') { valor = valor.slice(0, -1); continue; }
        if (c >= ' ') valor += c;
      }
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', alDato);
  });
}

function validarClave(clave, email) {
  if (clave.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (Buffer.byteLength(clave) > 72) return 'La contraseña es demasiado larga (máximo 72 bytes).';
  if (clave.toLowerCase() === email) return 'La contraseña no puede ser igual al correo.';
  return null;
}

async function main() {
  const [emailArg, rolArg, ...resto] = process.argv.slice(2);
  const email = String(emailArg || '').trim().toLowerCase();
  const rol = String(rolArg || '').trim().toUpperCase();
  const nombre = resto.join(' ').trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !esRolValido(rol)) {
    console.error('Uso: node scripts/crear_usuario.js correo@dominio.cl ROL "Nombre Apellido"');
    console.error(`Roles válidos: ${ROLES_VALIDOS.join(' | ')}`);
    process.exit(1);
  }

  const existente = await usuarioRepository.obtenerPorEmail(email);
  if (existente) {
    const r = (await preguntar(`Ya existe ${email}. ¿Cambiar su contraseña y dejarlo como ${rol}? (s/n) `)).toLowerCase();
    if (r !== 's') { console.log('Sin cambios.'); process.exit(0); }
  }

  const clave = await pedirOculto('Contraseña (mínimo 12 caracteres): ');
  const problema = validarClave(clave, email);
  if (problema) { console.error(problema); process.exit(1); }
  const repetida = await pedirOculto('Repite la contraseña: ');
  if (clave !== repetida) { console.error('Las contraseñas no coinciden.'); process.exit(1); }

  const passwordHash = await passwordHasher.hashear(clave);
  if (existente) {
    await usuarioRepository.actualizar(existente.id, { passwordHash, rol, activo: true, ...(nombre && { nombre }) });
    console.log(`Usuario actualizado: ${email} (${rol})`);
  } else {
    await usuarioRepository.crear({ email, nombre, rol, passwordHash });
    console.log(`Usuario creado: ${email} (${rol})`);
  }
  process.exit(0);
}

main().catch((e) => { console.error('Error:', e.message); process.exit(1); });
