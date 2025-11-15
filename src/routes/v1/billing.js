const express = require('express');
const { Subscription, Tenant } = require('../../models');
const authMiddleware = require('../../middlewares/authMiddleware');
const { requirePermission } = require('../../middlewares/rbacMiddleware');
const tenantScopeMiddleware = require('../../middlewares/tenantScopeMiddleware');
const { PERMISSIONS } = require('../../constants/permissions');

const router = express.Router();

// Get subscription details
router.get(
  '/subscription',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.read.code),
  tenantScopeMiddleware,
  async (req, res) => {
  try {
    const subscription = await Subscription.findOne({
      where: { tenant_id: req.tenant_id },
      include: [{ model: Tenant, attributes: ['name'] }]
    });

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    res.status(200).json({ subscription });
  } catch (error) {
    console.error('Get subscription error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
  }
);

// Update subscription plan
router.put(
  '/subscription',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.update.code),
  tenantScopeMiddleware,
  async (req, res) => {
  try {
    const { plan } = req.body;
    
    let subscription = await Subscription.findOne({
      where: { tenant_id: req.tenant_id }
    });

    if (!subscription) {
      subscription = await Subscription.create({
        tenant_id: req.tenant_id,
        plan,
        status: 'active',
        provider: 'manual'
      });
    } else {
      await subscription.update({ plan });
    }

    res.status(200).json({
      message: 'Subscription updated successfully',
      subscription
    });
  } catch (error) {
    console.error('Update subscription error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
  }
);

// Create Stripe checkout session
router.post(
  '/checkout/stripe',
  authMiddleware,
  requirePermission(PERMISSIONS.billing.manage.code),
  tenantScopeMiddleware,
  async (req, res) => {
  try {
    const { plan } = req.body;
    
    // This would integrate with Stripe API in a real implementation
    // For now, we'll just simulate a successful checkout
    
    // Update subscription
    let subscription = await Subscription.findOne({
      where: { tenant_id: req.tenant_id }
    });

    if (!subscription) {
      subscription = await Subscription.create({
        tenant_id: req.tenant_id,
        plan,
        status: 'active',
        provider: 'stripe',
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days from now
      });
    } else {
      await subscription.update({
        plan,
        provider: 'stripe',
        status: 'active',
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days from now
      });
    }

    res.status(200).json({
      message: 'Checkout successful',
      subscription,
      checkout_url: `${process.env.APP_URL}/billing/success?session_id=mock_session_id`
    });
  } catch (error) {
    console.error('Stripe checkout error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
  }
);

// Create PayPal checkout session
router.post(
  '/checkout/paypal',
  authMiddleware,
  requirePermission(PERMISSIONS.billing.manage.code),
  tenantScopeMiddleware,
  async (req, res) => {
  try {
    const { plan } = req.body;
    
    // This would integrate with PayPal API in a real implementation
    // For now, we'll just simulate a successful checkout
    
    // Update subscription
    let subscription = await Subscription.findOne({
      where: { tenant_id: req.tenant_id }
    });

    if (!subscription) {
      subscription = await Subscription.create({
        tenant_id: req.tenant_id,
        plan,
        status: 'active',
        provider: 'paypal',
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days from now
      });
    } else {
      await subscription.update({
        plan,
        provider: 'paypal',
        status: 'active',
        renewal_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days from now
      });
    }

    res.status(200).json({
      message: 'Checkout successful',
      subscription,
      checkout_url: `${process.env.APP_URL}/billing/success?order_id=mock_order_id`
    });
  } catch (error) {
    console.error('PayPal checkout error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
  }
);

// Cancel subscription
router.post(
  '/subscription/cancel',
  authMiddleware,
  requirePermission(PERMISSIONS.subscriptions.manage.code),
  tenantScopeMiddleware,
  async (req, res) => {
  try {
    const subscription = await Subscription.findOne({
      where: { tenant_id: req.tenant_id }
    });

    if (!subscription) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    await subscription.update({
      status: 'cancelled',
      renewal_date: null
    });

    res.status(200).json({
      message: 'Subscription cancelled successfully',
      subscription
    });
  } catch (error) {
    console.error('Cancel subscription error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
  }
);

module.exports = router;