const express = require('express');
const router = express.Router();
const { login, logout, me } = require('../controllers/AuthController');
const { requireAuth } = require('../middlewares/authenticate');
const { adminLimiter, adminLoginLimiter } = require('../middlewares/rateLimits');

// Nada de /auth se guarda en caché (ni en el navegador ni en proxies).
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/login', adminLoginLimiter, login);
router.post('/logout', adminLimiter, requireAuth, logout);
router.get('/me', adminLimiter, requireAuth, me);

module.exports = router;
