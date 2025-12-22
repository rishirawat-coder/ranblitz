const express = require('express');
const router = express.Router();
const { PERMISSIONS } = require('../../../constants/permissions');
const { requireAnyPermission } = require('../../../middlewares/rbacMiddleware');
const { Notification } = require('../../../models');
const { Op } = require('sequelize');

// List notifications for current user within tenant, unread first
router.get('/', requireAnyPermission([
  PERMISSIONS.posts.read.code, // allow general app readers
  PERMISSIONS.users.read.code // or users read permission
]), async (req, res, next) => {
  try {
    const tenantId = req.user.tenant_id;
    const userId = req.user.id;
    const includeTenantWide = String(req.query.includeTenantWide || 'false').toLowerCase() === 'true';
    const where = includeTenantWide
      ? { tenant_id: tenantId, [Op.or]: [{ user_id: userId }, { user_id: null }] }
      : { tenant_id: tenantId, user_id: userId };
    const items = await Notification.findAll({
      where,
      order: [['is_read', 'ASC'], ['created_at', 'DESC']],
      limit: Number(req.query.limit) || 50,
      offset: Number(req.query.offset) || 0
    });
    res.json({ data: items });
  } catch (err) {
    next(err);
  }
});

// Mark notification as read
router.post('/:id/read', requireAnyPermission([
  PERMISSIONS.posts.read.code,
  PERMISSIONS.users.read.code
]), async (req, res, next) => {
  try {
    const tenantId = req.user.tenant_id;
    const userId = req.user.id;
    const id = req.params.id;
    const notif = await Notification.findOne({ where: { notification_id: id, tenant_id: tenantId, user_id: userId } });
    if (!notif) return res.status(404).json({ error: 'Notification not found' });
    notif.is_read = true;
    notif.read_at = new Date();
    await notif.save();
    res.json({ data: notif });
  } catch (err) {
    next(err);
  }
});

module.exports = router;