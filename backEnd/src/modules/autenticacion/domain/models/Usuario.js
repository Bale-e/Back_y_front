/**
 * Entidad de Dominio: Usuario del panel de administración.
 * passwordHash nunca sale de esta capa: toPublico() es lo único que se devuelve por la API.
 */
class Usuario {
  constructor({ id, email, nombre = '', rol, activo = true, passwordHash = null }) {
    this.id = id;
    this.email = email;
    this.nombre = nombre;
    this.rol = rol;
    this.activo = activo;
    this.passwordHash = passwordHash;
  }

  toPublico() {
    return { id: this.id, email: this.email, nombre: this.nombre, rol: this.rol };
  }
}

module.exports = Usuario;
