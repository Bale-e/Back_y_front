const { db } = require('../../../../shared/infrastructure/firebase/firebaseAdmin');
const ITokenRevocadoRepository = require('../../domain/ports/ITokenRevocadoRepository');

const COLECCION = 'tokens_revocados';
const JTI_VALIDO = /^[A-Za-z0-9-]{10,64}$/;

/**
 * Guarda el "jti" (id único) de cada sesión cerrada hasta que el token expire.
 * "expiraEn" es una fecha real de Firestore: se puede activar una política de
 * TTL sobre ese campo (Firestore → Políticas de TTL) para que borre solo los vencidos.
 */
class FirestoreTokenRevocadoRepository extends ITokenRevocadoRepository {
  async revocar(jti, expiraEnMs) {
    if (!JTI_VALIDO.test(String(jti))) throw new Error('jti inválido');
    await db.collection(COLECCION).doc(jti).set({
      revocadoEn: new Date().toISOString(),
      expiraEn: new Date(expiraEnMs),
    });
  }

  async estaRevocado(jti) {
    if (!JTI_VALIDO.test(String(jti))) return true; // ante la duda, se rechaza
    const doc = await db.collection(COLECCION).doc(jti).get();
    return doc.exists;
  }
}

module.exports = new FirestoreTokenRevocadoRepository();
