const express = require('express');
const authRoutes = require('./auth');
const userRoutes = require('./user');
const tenantRoutes = require('./tenant');
const billingRoutes = require('./billing');
const roleRoutes = require('./role');
const invitationRoutes = require('./invitation');
const authInvitationRoutes = require('./auth-invitation');
const userPermissionsRoutes = require('./user-permissions');
const uploadRoutes = require('./upload');
const permissionRoutes = require('./permissions');
const planRoutes = require('./plan');
const subscriptionRoutes = require('./subscription');
const usageRoutes = require('./usage');
const {
  postsRouter,
  searchRouter,
  dashboardRouter,
  commentsRouter
} = require('../../modules/posts/routes');
const { mediaAssetsRouter } = require('../../modules/media/routes');
const { recurringPaymentRouter } = require('../../modules/recurring-payments/routes');
const { socialIntegrationRouter } = require('../../modules/social-integrations/routes');
const notificationsRoutes = require('../../modules/notifications/routes/notifications.routes');
const { getHealthInfo } = require('../../services/healthService');

const router = express.Router();

// API Routes
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/tenants', tenantRoutes);
router.use('/billing', billingRoutes);
router.use('/roles', roleRoutes);
router.use('/invitations', invitationRoutes);
router.use('/auth/invitation', authInvitationRoutes);
router.use('/user-permissions', userPermissionsRoutes);
router.use('/upload', uploadRoutes);
router.use('/permissions', permissionRoutes);
router.use('/plans', planRoutes);
router.use('/subscriptions', subscriptionRoutes);
router.use('/usage', usageRoutes);
router.use('/posts', postsRouter);
router.use('/search', searchRouter);
router.use('/dashboard', dashboardRouter);
router.use('/comments', commentsRouter);
router.use('/media/assets', mediaAssetsRouter);
router.use('/recurring-payments', recurringPaymentRouter);
router.use('/social', socialIntegrationRouter);
router.use('/notifications', notificationsRoutes);

// Health check endpoint
router.get('/health', async (req, res) => {
  try {
    const healthInfo = await getHealthInfo();
    const statusCode = healthInfo.status === 'healthy' ? 200 : healthInfo.status === 'degraded' ? 200 : 503;
    res.status(statusCode).json(healthInfo);
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

module.exports = router;