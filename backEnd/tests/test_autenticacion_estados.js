/**
 * Pruebas de login, roles y estados de edificios.
 * No tocan Firestore: usan repositorios falsos en memoria, así que se pueden
 * correr sin credenciales y sin riesgo para los datos reales.
 *
 *   node --test tests/test_autenticacion_estados.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.JWT_SECRET = 'secreto-de-prueba-secreto-de-prueba-0123456789';

// Los mappers importan helpers que pueden cargar Firebase. Aquí se reemplazan por una
// versión mínima para que las pruebas no necesiten credenciales ni toquen Firestore.
const rutaHelpers = require.resolve('../src/modules/gestion_espacios/infrastructure/helpers/firestoreHelpers');
require.cache[rutaHelpers] = {
  id: rutaHelpers, filename: rutaHelpers, loaded: true,
  exports: {
    getFieldCI: (obj, campo) => {
      const k = Object.keys(obj || {}).find((x) => x.toLowerCase() === String(campo).toLowerCase());
      return k === undefined ? undefined : obj[k];
    },
    extraerCoordenadas: () => null,
  },
};

const passwordHasher = require('../src/modules/autenticacion/infrastructure/services/PasswordHasher');
const tokenService = require('../src/modules/autenticacion/infrastructure/services/TokenService');
const LoginUseCase = require('../src/modules/autenticacion/application/use-cases/LoginUseCase');
const LogoutUseCase = require('../src/modules/autenticacion/application/use-cases/LogoutUseCase');
const Usuario = require('../src/modules/autenticacion/domain/models/Usuario');
const { crearFabricaDeRoles } = require('../src/modules/api/infrastructure/middlewares/authenticate');
const { contieneRutaProtegida } = require('../src/modules/api/infrastructure/middlewares/proteccionColecciones');
const { validarCambioEstado } = require('../src/modules/api/infrastructure/middlewares/validateEdificio');
const reglas = require('../src/modules/gestion_espacios/domain/services/ReglasEdificio');
const CambiarEstadoEdificioUseCase = require('../src/modules/gestion_espacios/application/use-cases/CambiarEstadoEdificioUseCase');
const EliminarEdificioUseCase = require('../src/modules/gestion_espacios/application/use-cases/EliminarEdificioUseCase');
const CrearEdificioUseCase = require('../src/modules/gestion_espacios/application/use-cases/CrearEdificioUseCase');
const ActualizarEdificioUseCase = require('../src/modules/gestion_espacios/application/use-cases/ActualizarEdificioUseCase');

// ── Repositorios falsos ──────────────────────────────────────
function repoUsuarios(lista) {
  return {
    obtenerPorEmail: async (email) => lista.find((u) => u.email === String(email).trim().toLowerCase()) || null,
    obtenerPorId: async (id) => lista.find((u) => u.id === id) || null,
  };
}
function repoRevocados() {
  const set = new Set();
  return { revocar: async (jti) => set.add(jti), estaRevocado: async (jti) => set.has(jti), set };
}
function repoEdificios(lista) {
  return {
    obtenerTodos: async () => lista,
    obtenerPorId: async (id) => lista.find((e) => e.id === id) || null,
    crear: async (datos) => { const e = { id: 'nuevo', nombre: datos.Nombre, estado: datos.estado, raw: datos, pisos: [] }; lista.push(e); return e; },
    // Igual que FirestoreEdificioRepository real: guarda con merge pero DEVUELVE solo los campos enviados.
    actualizar: async (id, datos) => {
      const e = lista.find((x) => x.id === id);
      if (datos.estado) e.estado = datos.estado;
      if (datos.Nombre) e.nombre = datos.Nombre;
      e.raw = { ...(e.raw || {}), ...datos };
      return { id, nombre: 'Edificio', pisos: [], estado: datos.estado || 'ACTIVO', raw: { id, ...datos } };
    },
    eliminar: async (id) => ({ ok: true, id }),
  };
}

const CLAVE = 'clave-segura-123';
let hash;
const cuenta = (extra) => new Usuario({ id: 'u1', email: 'ana@inacap.cl', nombre: 'Ana', rol: 'EDITOR', activo: true, passwordHash: hash, ...extra });

test.before(async () => { hash = await passwordHasher.hashear(CLAVE); });

// ── Login ────────────────────────────────────────────────────
test('login correcto devuelve token, expiración y usuario sin hash', async () => {
  const uc = new LoginUseCase({ usuarioRepository: repoUsuarios([cuenta()]), passwordHasher, tokenService });
  const r = await uc.execute({ email: ' ANA@inacap.cl ', password: CLAVE });
  assert.equal(r.tipo, 'Bearer');
  assert.ok(r.token.split('.').length === 3);
  assert.deepEqual(r.usuario, { id: 'u1', email: 'ana@inacap.cl', nombre: 'Ana', rol: 'EDITOR' });
  assert.equal(r.usuario.passwordHash, undefined);
  assert.ok(new Date(r.expiraEn) > new Date());
});

test('login falla con el mismo mensaje: clave mala, correo inexistente o cuenta inactiva', async () => {
  const mk = (lista) => new LoginUseCase({ usuarioRepository: repoUsuarios(lista), passwordHasher, tokenService });
  const casos = [
    [mk([cuenta()]), { email: 'ana@inacap.cl', password: 'otra-clave-123' }],
    [mk([]), { email: 'nadie@inacap.cl', password: CLAVE }],
    [mk([cuenta({ activo: false })]), { email: 'ana@inacap.cl', password: CLAVE }],
    [mk([cuenta({ rol: 'SUPERMAN' })]), { email: 'ana@inacap.cl', password: CLAVE }],
  ];
  for (const [uc, datos] of casos) {
    await assert.rejects(() => uc.execute(datos), (e) => e.statusCode === 401 && e.message === 'Credenciales inválidas.');
  }
});

test('login con datos faltantes o de tipo incorrecto da 400', async () => {
  const uc = new LoginUseCase({ usuarioRepository: repoUsuarios([]), passwordHasher, tokenService });
  for (const datos of [{}, { email: 'a@b.cl' }, { email: 1, password: 2 }, { email: {}, password: [] }]) {
    await assert.rejects(() => uc.execute(datos), (e) => e.statusCode === 400);
  }
});

// ── Middleware de roles ──────────────────────────────────────
function armar({ usuarios = [cuenta()], tokenFijo } = {}) {
  const revocados = repoRevocados();
  const requerirRol = crearFabricaDeRoles({
    tokenService,
    usuarioRepository: repoUsuarios(usuarios),
    tokenRevocadoRepository: revocados,
    leerTokenFijo: () => tokenFijo,
  });
  return { requerirRol, revocados };
}
async function ejecutar(mw, authorization) {
  const req = { headers: authorization === undefined ? {} : { authorization } };
  let error;
  await mw(req, {}, (e) => { error = e; });
  return { error, req };
}
const jwtDe = (u) => tokenService.firmar(u);

test('sin cabecera o con formato incorrecto: 401', async () => {
  const { requerirRol } = armar();
  const mw = requerirRol();
  for (const h of [undefined, '', 'Bearer', 'Basic abc', 'Bearer abc.def', 'Bearer basura']) {
    const { error } = await ejecutar(mw, h);
    assert.equal(error.statusCode, 401, `cabecera: ${h}`);
  }
});

test('EDITOR: pasa en rutas de editor, 403 en rutas de admin', async () => {
  const { requerirRol } = armar();
  const { token } = jwtDe(cuenta());
  assert.equal((await ejecutar(requerirRol('ADMIN', 'EDITOR'), `Bearer ${token}`)).error, undefined);
  assert.equal((await ejecutar(requerirRol('ADMIN'), `Bearer ${token}`)).error.statusCode, 403);
});

test('ADMIN pasa en todo y req.usuario trae el rol', async () => {
  const admin = cuenta({ id: 'a1', rol: 'ADMIN' });
  const { requerirRol } = armar({ usuarios: [admin] });
  const { token } = jwtDe(admin);
  const { error, req } = await ejecutar(requerirRol('ADMIN'), `Bearer ${token}`);
  assert.equal(error, undefined);
  assert.equal(req.usuario.rol, 'ADMIN');
  assert.equal(req.usuario.origen, 'jwt');
});

test('token alterado, vencido o con algoritmo "none" se rechazan', async () => {
  const { requerirRol } = armar();
  const { token } = jwtDe(cuenta());
  const [h, p, s] = token.split('.');
  const alterado = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), rol: 'ADMIN' })).toString('base64url')}.${s}`;
  assert.equal((await ejecutar(requerirRol(), `Bearer ${alterado}`)).error.statusCode, 401);

  const sinFirma = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`;
  assert.equal((await ejecutar(requerirRol(), `Bearer ${sinFirma}`)).error.statusCode, 401);

  const jwt = require('jsonwebtoken');
  const vencido = jwt.sign({ rol: 'ADMIN' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: -10, subject: 'u1', jwtid: 'abcdefghij-1234' });
  assert.equal((await ejecutar(requerirRol(), `Bearer ${vencido}`)).error.statusCode, 401);

  const otroSecreto = jwt.sign({ rol: 'ADMIN' }, 'otro-secreto-otro-secreto-otro-secreto-123', { algorithm: 'HS256', expiresIn: 60, subject: 'u1', jwtid: 'abcdefghij-1234' });
  assert.equal((await ejecutar(requerirRol(), `Bearer ${otroSecreto}`)).error.statusCode, 401);
});

test('el rol se toma de la base: si lo bajan o desactivan, el token deja de servir', async () => {
  const u = cuenta({ rol: 'ADMIN', id: 'a1' });
  const { token } = jwtDe(u);
  u.rol = 'EDITOR';
  assert.equal((await ejecutar(armar({ usuarios: [u] }).requerirRol('ADMIN'), `Bearer ${token}`)).error.statusCode, 403);
  u.activo = false;
  assert.equal((await ejecutar(armar({ usuarios: [u] }).requerirRol(), `Bearer ${token}`)).error.statusCode, 401);
});

test('logout revoca el token y después da 401', async () => {
  const { requerirRol, revocados } = armar();
  const { token } = jwtDe(cuenta());
  const { req } = await ejecutar(requerirRol(), `Bearer ${token}`);
  await new LogoutUseCase({ tokenRevocadoRepository: revocados }).execute(req.usuario);
  assert.equal(revocados.set.size, 1);
  assert.equal((await ejecutar(requerirRol(), `Bearer ${token}`)).error.statusCode, 401);
});

test('ADMIN_TOKEN fijo: sirve como ADMIN solo si existe y tiene 24+ caracteres; sin valor por defecto', async () => {
  const fijo = 'x'.repeat(32);
  const a = armar({ tokenFijo: fijo });
  const r = await ejecutar(a.requerirRol('ADMIN'), `Bearer ${fijo}`);
  assert.equal(r.error, undefined);
  assert.equal(r.req.usuario.rol, 'ADMIN');
  assert.equal(r.req.usuario.origen, 'legacy');
  assert.equal((await ejecutar(a.requerirRol('ADMIN'), 'Bearer otra-cosa')).error.statusCode, 401);

  // sin ADMIN_TOKEN configurado: la antigua clave escrita en el código ya no abre nada
  const sin = armar({ tokenFijo: undefined });
  assert.equal((await ejecutar(sin.requerirRol('ADMIN'), 'Bearer Inago_Mapa_26')).error.statusCode, 401);
  // token fijo demasiado corto: desactivado
  const corto = armar({ tokenFijo: 'corto123' });
  assert.equal((await ejecutar(corto.requerirRol('ADMIN'), 'Bearer corto123')).error.statusCode, 401);
});

// ── Protección de colecciones internas en el explorador ──────
test('el explorador no puede apuntar a usuarios ni tokens_revocados', () => {
  assert.equal(contieneRutaProtegida({ coleccion: 'usuarios' }), true);
  assert.equal(contieneRutaProtegida({ path: 'usuarios/abc123' }), true);
  assert.equal(contieneRutaProtegida({ ruta: 'Tokens_Revocados/xyz' }), true);
  assert.equal(contieneRutaProtegida({ a: { b: ['x', 'edificios/usuarios/z'] } }), true);
  assert.equal(contieneRutaProtegida({ coleccion: 'Edificios', descripcion: 'sala para usuarios' }), false);
  assert.equal(contieneRutaProtegida({ path: 'Edificios/abc/Locaciones' }), false);
});

// ── Reglas de estados ────────────────────────────────────────
const ok = (p) => assert.doesNotThrow(() => reglas.validarTransicion(p));
const falla = (p, codigo) => assert.throws(() => reglas.validarTransicion(p), (e) => e.statusCode === codigo);

test('transiciones de estado válidas e inválidas', () => {
  ok({ actual: 'ACTIVO', nuevo: 'EN_MANTENCION', rol: 'EDITOR', motivo: 'Pintura' });
  ok({ actual: 'ACTIVO', nuevo: 'CERRADO', rol: 'EDITOR', motivo: 'Obras' });
  ok({ actual: 'EN_MANTENCION', nuevo: 'ACTIVO', rol: 'EDITOR' });
  ok({ actual: 'CERRADO', nuevo: 'EN_MANTENCION', rol: 'ADMIN', motivo: 'Revisión' });
  falla({ actual: 'CERRADO', nuevo: 'ACTIVO', rol: 'ADMIN' }, 409);          // no se salta mantención
  falla({ actual: 'ACTIVO', nuevo: 'ACTIVO', rol: 'ADMIN' }, 409);           // mismo estado
  falla({ actual: 'CERRADO', nuevo: 'EN_MANTENCION', rol: 'EDITOR', motivo: 'x' }, 403); // reabrir = ADMIN
  falla({ actual: 'ACTIVO', nuevo: 'CERRADO', rol: 'EDITOR' }, 400);         // falta motivo
  falla({ actual: 'ACTIVO', nuevo: 'CERRADO', rol: 'EDITOR', motivo: '   ' }, 400);
  falla({ actual: 'ACTIVO', nuevo: 'ABIERTO', rol: 'ADMIN', motivo: 'x' }, 400);
});

test('validarCambioEstado limpia el cuerpo y rechaza lo raro', () => {
  const correr = (body) => { const req = { body }; let err; validarCambioEstado(req, {}, (e) => { err = e; }); return { req, err }; };
  const a = correr({ estado: ' cerrado ', motivo: '  Obras  ' });
  assert.equal(a.err, undefined);
  assert.deepEqual(a.req.body, { estado: 'CERRADO', motivo: 'Obras' });
  assert.equal(correr({ estado: 'ACTIVO' }).req.body.motivo, null);
  for (const mala of [{}, { estado: 5 }, { estado: 'ROTO' }, { estado: 'ACTIVO', extra: 1 }, { estado: 'CERRADO', motivo: '<b>x</b>' }, { estado: 'CERRADO', motivo: 'x'.repeat(201) }, [], null]) {
    assert.equal(correr(mala).err.statusCode, 400);
  }
});

test('nombres: normalización y unicidad', async () => {
  assert.equal(reglas.normalizarNombre('  Edificio   Áéí A '), 'edificio aei a');
  const repo = repoEdificios([{ id: 'e1', nombre: 'Edificio A' }, { id: 'e2', nombre: 'Edificio B' }]);
  await assert.rejects(() => reglas.asegurarNombreUnico(repo, 'edificio  a'), (e) => e.statusCode === 409);
  await assert.doesNotReject(() => reglas.asegurarNombreUnico(repo, 'Edificio A', 'e1')); // el mismo edificio
  await assert.doesNotReject(() => reglas.asegurarNombreUnico(repo, 'Edificio C'));
});

test('crear: parte ACTIVO y no permite nombre repetido', async () => {
  const lista = [{ id: 'e1', nombre: 'Edificio A' }];
  const uc = new CrearEdificioUseCase(repoEdificios(lista));
  const r = await uc.execute({ Nombre: 'Edificio Z' });
  assert.equal(r.estado, 'ACTIVO');
  await assert.rejects(() => uc.execute({ Nombre: 'EDIFICIO A' }), (e) => e.statusCode === 409);
});

test('actualizar: no permite renombrar a un nombre ya usado', async () => {
  const lista = [{ id: 'e1', nombre: 'Edificio A', estado: 'ACTIVO' }, { id: 'e2', nombre: 'Edificio B', estado: 'ACTIVO' }];
  const uc = new ActualizarEdificioUseCase(repoEdificios(lista));
  await assert.rejects(() => uc.execute('e2', { Nombre: 'Edificio A' }), (e) => e.statusCode === 409);
  const r = await uc.execute('e2', { descripcion: 'Nueva' });
  assert.equal(r.nombre, 'Edificio B'); // aunque solo se envió la descripción
  await assert.doesNotReject(() => uc.execute('e2', { Nombre: 'Edificio B' }));
  await assert.rejects(() => uc.execute('zzz', { Nombre: 'X' }), (e) => e.statusCode === 404);
});

test('cambiar estado: guarda motivo y quién; el público no ve estadoActualizadoPor', async () => {
  const lista = [{ id: 'e1', nombre: 'Edificio A', estado: 'ACTIVO', raw: {} }];
  const uc = new CambiarEstadoEdificioUseCase(repoEdificios(lista));
  const r = await uc.execute('e1', { estado: 'EN_MANTENCION', motivo: 'Pintura' }, { id: 'u1', rol: 'EDITOR' });
  assert.equal(r.estado, 'EN_MANTENCION');
  assert.equal(r.nombre, 'Edificio A'); // respuesta completa, no solo los campos enviados
  assert.equal(r.estadoMotivo, 'Pintura');
  assert.equal(r.estadoActualizadoPor, undefined);
  assert.equal(lista[0].raw.estadoActualizadoPor, 'u1');
  await assert.rejects(() => uc.execute('nope', { estado: 'ACTIVO' }, { id: 'u1', rol: 'ADMIN' }), (e) => e.statusCode === 404);
});

test('cambiar estado: edificio sin campo estado se trata como ACTIVO', async () => {
  const lista = [{ id: 'e1', nombre: 'Viejo', raw: {} }]; // sin estado
  const uc = new CambiarEstadoEdificioUseCase(repoEdificios(lista));
  await assert.rejects(() => uc.execute('e1', { estado: 'ACTIVO' }, { id: 'u', rol: 'ADMIN' }), (e) => e.statusCode === 409);
  await assert.doesNotReject(() => uc.execute('e1', { estado: 'CERRADO', motivo: 'x' }, { id: 'u', rol: 'EDITOR' }));
});

test('eliminar: solo un edificio CERRADO', async () => {
  const lista = [
    { id: 'a', nombre: 'A', estado: 'ACTIVO' },
    { id: 'b', nombre: 'B', estado: 'CERRADO' },
    { id: 'c', nombre: 'C' },
  ];
  const uc = new EliminarEdificioUseCase(repoEdificios(lista));
  await assert.rejects(() => uc.execute('a'), (e) => e.statusCode === 409);
  await assert.rejects(() => uc.execute('c'), (e) => e.statusCode === 409);
  assert.deepEqual(await uc.execute('b'), { ok: true, id: 'b' });
  await assert.rejects(() => uc.execute('x'), (e) => e.statusCode === 404);
});
