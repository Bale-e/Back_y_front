const Edificio = require('../../domain/models/Edificio');
const { ESTADOS, ESTADO_INICIAL } = require('../../domain/services/ReglasEdificio');
const { getFieldCI, extraerCoordenadas } = require('../helpers/firestoreHelpers');

class EdificioDocumentMapper {
  static toDomain(doc) {
    if (!doc) return null;
    const nombre = getFieldCI(doc, 'nombre') || getFieldCI(doc, 'Nombre') || 'Edificio';
    const descripcion = getFieldCI(doc, 'descripcion') || '';
    const pisos = getFieldCI(doc, 'pisos') || getFieldCI(doc, 'Pisos') || [];
    const coordenadas = extraerCoordenadas(doc);
    const cuerpo = getFieldCI(doc, 'cuerpo') || getFieldCI(doc, 'Cuerpo') || null;
    // Sin campo "estado" (edificios antiguos) o con un valor desconocido: ACTIVO.
    const estadoRaw = String(getFieldCI(doc, 'estado') ?? '').toUpperCase();
    const estado = ESTADOS.includes(estadoRaw) ? estadoRaw : ESTADO_INICIAL;

    return new Edificio({
      id: doc.id,
      nombre,
      descripcion,
      pisos: Array.isArray(pisos) ? pisos : [pisos],
      coordenadas,
      cuerpo,
      estado,
      raw: doc,
    });
  }

  static toResponseDto(edificio) {
    if (!edificio) return null;
    // "estadoActualizadoPor" es interno (id del usuario): no se muestra en la API pública.
    const { estadoActualizadoPor, ...raw } = edificio.raw || {};
    return {
      ...raw,
      id: edificio.id,
      nombre: edificio.nombre,
      Nombre: edificio.nombre,
      descripcion: edificio.descripcion,
      pisos: edificio.pisos,
      Pisos: edificio.pisos,
      coordenadas: edificio.coordenadas,
      'Coordenadas 3D': edificio.coordenadas || raw['Coordenadas 3D'],
      cuerpo: edificio.cuerpo ?? raw.cuerpo ?? null,
      estado: edificio.estado,
    };
  }
}

module.exports = EdificioDocumentMapper;
