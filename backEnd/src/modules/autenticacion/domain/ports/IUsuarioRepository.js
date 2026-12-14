/**
 * Puerto de Salida (Driven Port): Repositorio de Usuarios
 */
class IUsuarioRepository {
  async obtenerPorEmail(email) {
    throw new Error('Método no implementado: obtenerPorEmail');
  }

  async obtenerPorId(id) {
    throw new Error('Método no implementado: obtenerPorId');
  }

  async crear(datos) {
    throw new Error('Método no implementado: crear');
  }

  async actualizar(id, cambios) {
    throw new Error('Método no implementado: actualizar');
  }
}

module.exports = IUsuarioRepository;
