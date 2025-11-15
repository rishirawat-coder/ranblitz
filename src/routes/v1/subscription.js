const express = require('express');
const router = express.Router();
const subscriptionController = require('../../controllers/subscriptionController');
const authMiddleware = require('../../middlewares/authMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');
const { validateSubscribe, validateRenew, validateCreateSubscription, validateCapturePayment, validateForceActivate, handleValidationErrors } = require('../../validations/subscriptionValidation');

// Create subscription (handles Free and Paid plans)
router.post(
  '/create-subscription',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.create.code),
  validateCreateSubscription,
  handleValidationErrors,
  subscriptionController.createSubscription
);

// Capture payment and activate subscription
router.post(
  '/capture-payment',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.create.code),
  validateCapturePayment,
  handleValidationErrors,
  subscriptionController.capturePayment
);

// Force activate upcoming plan
router.post(
  '/force-activate',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  validateForceActivate,
  handleValidationErrors,
  subscriptionController.forceActivatePlan
);

// Subscription routes
router.post(
  '/',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.create.code),
  validateSubscribe,
  handleValidationErrors,
  subscriptionController.subscribeToPlan
);

router.get(
  '/org/:orgId',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  subscriptionController.getSubscriptionByOrgId
);

// Get active and upcoming plans by tenant ID
router.get(
  '/tenant/:tenant_id/plans',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  subscriptionController.getActiveAndUpcomingPlans
);

// Get active and upcoming plans (uses authenticated user's tenant)
router.get(
  '/plans',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  subscriptionController.getActiveAndUpcomingPlans
);

router.get(
  '/history/:orgId',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  subscriptionController.getSubscriptionHistory
);

router.put(
  '/:id/renew',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  validateRenew,
  handleValidationErrors,
  subscriptionController.renewSubscription
);

router.put(
  '/:id/cancel',
  authMiddleware,
  tenantScopeMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  subscriptionController.cancelSubscription
);

module.exports = router;

