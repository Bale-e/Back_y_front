const express = require('express');
const router = express.Router();
const {
  listarEdificios,
  obtenerEdificioPorId,
  obtenerEdificioPorNombre,
  crearEdificio,
  actualizarEdificio,
  cambiarEstadoEdificio,
  eliminarEdificio,
} = require('../controllers/EdificiosController');
const {
  listarLocacionesDeEdificio,
  listarLocacionesPorPiso,
  listarLocacionesPorTipo,
  obtenerLocacionPorNombreEnEdificio,
} = require('../controllers/LocacionesController');
const { requireAdmin, requireEditor } = require('../middlewares/authenticate');
const { adminLimiter } = require('../middlewares/rateLimits');
const { validarEdificio, validarIdDocumento, validarCambioEstado } = require('../middlewares/validateEdificio');

router.get('/', listarEdificios);
router.get('/nombre/:nombre', obtenerEdificioPorNombre);
router.get('/:id', obtenerEdificioPorId);

// Escritura. Roles (ver authenticate.js):
//   - Crear, editar y cambiar estado: EDITOR o ADMIN.
//   - Eliminar: solo ADMIN (y el edificio debe estar CERRADO).
// Además: límite de solicitudes por IP y cuerpo validado (solo campos conocidos).
router.post('/', adminLimiter, requireEditor, validarEdificio(), crearEdificio);
router.put('/:id', adminLimiter, requireEditor, validarIdDocumento, validarEdificio({ parcial: true }), actualizarEdificio);
router.patch('/:id/estado', adminLimiter, requireEditor, validarIdDocumento, validarCambioEstado, cambiarEstadoEdificio);
router.delete('/:id', adminLimiter, requireAdmin, validarIdDocumento, eliminarEdificio);

// Locaciones anidadas bajo un edificio: /edificios/:id/locaciones...
router.get('/:id/locaciones', listarLocacionesDeEdificio);
router.get('/:id/locaciones/piso/:piso', listarLocacionesPorPiso);
router.get('/:id/locaciones/tipo/:tipo', listarLocacionesPorTipo);
router.get('/:id/locaciones/nombre/:nombre', obtenerLocacionPorNombreEnEdificio);

module.exports = router;
