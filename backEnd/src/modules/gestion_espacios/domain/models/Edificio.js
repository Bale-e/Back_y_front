/**
 * Entidad de Dominio: Edificio
 */
class Edificio {
  constructor({ id, nombre, descripcion = '', pisos = [], coordenadas = null, cuerpo = null, estado = 'ACTIVO', raw = {} }) {
    this.id = id;
    this.nombre = nombre;
    this.descripcion = descripcion;
    this.pisos = pisos;
    this.coordenadas = coordenadas;
    this.cuerpo = cuerpo;
    this.estado = estado;
    this.raw = raw;
  }
}

module.exports = Edificio;
