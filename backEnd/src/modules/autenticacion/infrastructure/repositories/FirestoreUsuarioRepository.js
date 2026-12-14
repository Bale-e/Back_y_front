const { db } = require('../../../../shared/infrastructure/firebase/firebaseAdmin');
const IUsuarioRepository = require('../../domain/ports/IUsuarioRepository');
const Usuario = require('../../domain/models/Usuario');

const COLECCION = 'usuarios';

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function aDominio(doc) {
  if (!doc || !doc.exists) return null;
  const d = doc.data();
  return new Usuario({
    id: doc.id,
    email: d.email,
    nombre: d.nombre || '',
    rol: d.rol,
    // Si el campo falta o no es exactamente true, la cuenta se trata como inactiva.
    activo: d.activo === true,
    passwordHash: d.passwordHash || null,
  });
}

class FirestoreUsuarioRepository extends IUsuarioRepository {
  async obtenerPorEmail(email) {
    const snap = await db.collection(COLECCION).where('email', '==', normalizarEmail(email)).limit(1).get();
    return snap.empty ? null : aDominio(snap.docs[0]);
  }

  async obtenerPorId(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
    return aDominio(await db.collection(COLECCION).doc(id).get());
  }

  async crear({ email, nombre = '', rol, passwordHash }) {
    const ref = await db.collection(COLECCION).add({
      email: normalizarEmail(email),
      nombre,
      rol,
      activo: true,
      passwordHash,
      creadoEn: new Date().toISOString(),
    });
    return aDominio(await ref.get());
  }

  async actualizar(id, cambios) {
    const ref = db.collection(COLECCION).doc(id);
    await ref.update({ ...cambios, actualizadoEn: new Date().toISOString() });
    return aDominio(await ref.get());
  }
}

module.exports = new FirestoreUsuarioRepository();
