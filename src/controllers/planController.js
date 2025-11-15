const { Plan } = require('../models');
const { PERMISSIONS } = require('../constants/permissions');

/**
 * Create a new plan
 */
const createPlan = async (req, res) => {
  try {
    const {
      plan_name,
      plan_type,
      description,
      price,
      currency,
      billing_cycle,
      trial_days,
      max_social_accounts,
      max_posts_per_month,
      no_of_tenant,
      supported_channels,
      storage_limit_mb,
      enable_ai_features,
      enable_approval_workflow,
      enable_advanced_analytics,
      enable_inbox,
      enable_review_management,
      custom_domain_support
    } = req.body;

    const plan = await Plan.create({
      plan_name,
      plan_type,
      description,
      price: price || 0.00,
      currency: currency || 'USD',
      billing_cycle: billing_cycle || 'Monthly',
      trial_days: trial_days || 0,
      max_social_accounts: max_social_accounts || 0,
      max_posts_per_month: max_posts_per_month || 0,
      no_of_tenant: no_of_tenant || 1,
      supported_channels: supported_channels || [],
      storage_limit_mb: storage_limit_mb || 0,
      enable_ai_features: enable_ai_features || false,
      enable_approval_workflow: enable_approval_workflow || false,
      enable_advanced_analytics: enable_advanced_analytics || false,
      enable_inbox: enable_inbox || false,
      enable_review_management: enable_review_management || false,
      custom_domain_support: custom_domain_support || false,
      is_active: true
    });

    res.status(201).json({ message: 'Plan created successfully', plan });
  } catch (error) {
    console.error('Create plan error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Get all plans
 */
const getAllPlans = async (req, res) => {
  try {
    const { is_active, plan_type, billing_cycle } = req.query;
    
    const where = {};
    if (is_active !== undefined) {
      where.is_active = is_active === 'true';
    }
    if (plan_type) {
      where.plan_type = plan_type;
    }
    if (billing_cycle) {
      where.billing_cycle = billing_cycle;
    }

    const plans = await Plan.findAll({
      where,
      order: [['created_at', 'DESC']]
    });

    res.status(200).json({ plans });
  } catch (error) {
    console.error('Get plans error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get plan by ID
 */
const getPlanById = async (req, res) => {
  try {
    const { id } = req.params;

    const plan = await Plan.findByPk(id);

    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }

    res.status(200).json({ plan });
  } catch (error) {
    console.error('Get plan error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Update plan
 */
const updatePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    const plan = await Plan.findByPk(id);

    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }

    await plan.update(updateData);

    res.status(200).json({ message: 'Plan updated successfully', plan });
  } catch (error) {
    console.error('Update plan error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
};

/**
 * Soft delete plan (set is_active to false)
 */
const deletePlan = async (req, res) => {
  try {
    const { id } = req.params;

    const plan = await Plan.findByPk(id);

    if (!plan) {
      return res.status(404).json({ message: 'Plan not found' });
    }

    // Soft delete: set is_active to false
    await plan.update({ is_active: false });

    res.status(200).json({ message: 'Plan deleted successfully' });
  } catch (error) {
    console.error('Delete plan error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  createPlan,
  getAllPlans,
  getPlanById,
  updatePlan,
  deletePlan
};

