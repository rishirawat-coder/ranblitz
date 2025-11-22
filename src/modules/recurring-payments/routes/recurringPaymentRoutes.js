const express = require('express');
const router = express.Router();
const authMiddleware = require('../../../middlewares/authMiddleware');
const tenantScopeMiddleware = require('../../../middlewares/tenantScopeMiddleware');
const { requirePermission } = require('../../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../../constants/permissions');
const {
  createRecurringSubscription,
  getRecurringSubscription,
  cancelRecurringSubscription,
  getRecurringPaymentHistory
} = require('../controllers/recurringPaymentController');
const {
  handlePayPalWebhook
} = require('../webhooks/paypalWebhook');
const {
  handleCashfreeWebhook
} = require('../webhooks/cashfreeWebhook');
const {
  handleRazorpayWebhook
} = require('../webhooks/razorpayWebhook');

// Webhook endpoints (no auth required - verified by signature)
router.post('/webhooks/paypal', handlePayPalWebhook);
router.post('/webhooks/cashfree', handleCashfreeWebhook);
router.post('/webhooks/razorpay', handleRazorpayWebhook);

// Protected routes
router.post(
  '/create',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.create.code),
  createRecurringSubscription
);

router.get(
  '/subscription/:provider/:subscriptionId',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  getRecurringSubscription
);

router.post(
  '/subscription/:provider/:subscriptionId/cancel',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  cancelRecurringSubscription
);

router.get(
  '/history',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  getRecurringPaymentHistory
);

module.exports = router;

