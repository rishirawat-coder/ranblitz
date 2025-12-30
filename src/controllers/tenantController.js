const { Op } = require('sequelize');
const { Tenant, Subscription, User, Role, PlanUsage } = require('../models');
const { PERMISSIONS } = require('../constants/permissions');
const { DEFAULT_ROLES } = require('../constants/roles');
const { assignRoleToUser } = require('../utils/accessControl');
const sequelize = require('../config/database');

/**
 * Get tenant details
 */
const getTenantById = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if user belongs to this tenant or is an admin
    const hasTenantReadPermission = (req.user.permissions || []).includes(PERMISSIONS.tenants.read.code);
    if (String(req.user.tenant_id) !== id && !hasTenantReadPermission) {
      return res.status(403).json({ message: 'Unauthorized access to tenant' });
    }

    const tenant = await Tenant.findByPk(id, {
      include: [{ model: Subscription }]
    });

    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    res.status(200).json({ tenant });
  } catch (error) {
    console.error('Get tenant error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get sub-tenants for a parent tenant
 * Sub-tenants are tenants where parent_tenant_id matches the requested tenant id
 */
const getSubTenantsByParentId = async (req, res) => {
  try {
    const { id } = req.params;
    const parentTenantId = Number.parseInt(id, 10);

    if (Number.isNaN(parentTenantId)) {
      return res.status(400).json({ message: 'Invalid tenant id' });
    }

    const hasTenantReadPermission = (req.user.permissions || []).includes(PERMISSIONS.tenants.read.code);
    if (String(req.user.tenant_id) !== String(parentTenantId) && !hasTenantReadPermission) {
      return res.status(403).json({ message: 'Unauthorized access to tenant' });
    }

    const subtenants = await Tenant.findAll({
      where: {
        parent_tenant_id: parentTenantId
      },
      order: [['id', 'ASC']]
    });

    res.status(200).json({ subtenants });
  } catch (error) {
    console.error('Get sub-tenants error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Update tenant details
 */
const updateTenant = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, domain, country, timezone, logo } = req.body;
    
    const isSameTenant = String(req.user.tenant_id) === id;
    const isSystemUser = req.user.tenant_id === null;
    if (!isSameTenant && !isSystemUser) {
      return res.status(403).json({ message: 'Unauthorized access to tenant' });
    }

    const tenant = await Tenant.findByPk(id);
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    // Normalize timezone if provided
    let normalizedTimezone;
    if (typeof timezone === 'string' && timezone.length) {
      normalizedTimezone = timezone;
      if (normalizedTimezone !== 'UTC' && normalizedTimezone.includes('/')) {
        const parts = normalizedTimezone.split('/');
        normalizedTimezone = parts.map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join('/');
      }
    }

    const updatePayload = {
      ...(name !== undefined ? { name } : {}),
      ...(domain !== undefined ? { domain } : {}),
      ...(country !== undefined ? { country } : {}),
      ...(logo !== undefined ? { logo } : {}),
      ...(normalizedTimezone !== undefined ? { timezone: normalizedTimezone } : {}),
    };

    await tenant.update(updatePayload);

    res.status(200).json({ 
      message: 'Tenant updated successfully',
      tenant
    });
  } catch (error) {
    console.error('Update tenant error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Get all tenants (super admin only)
 */
const getAllTenants = async (req, res) => {
  try {
    // Only allow this for platform admins (users with Admin role but no tenant)
    if (!req.user.tenant_id) {
      return res.status(403).json({ message: 'Unauthorized access' });

    }
    const tenants = await Tenant.findOne({
      include: [{ model: Subscription }],
      where: {
        id: req.user.tenant_id
      }
    });

    res.status(200).json({ tenants });
  } catch (error) {
    console.error('Get all tenants error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Change tenant plan
 */
const changeTenantPlan = async (req, res) => {
  try {
    const { id } = req.params;
    const { plan } = req.body;
    
    const isSameTenant = String(req.user.tenant_id) === id;
    const isSystemUser = req.user.tenant_id === null;
    if (!isSameTenant && !isSystemUser) {
      return res.status(403).json({ message: 'Unauthorized access to tenant' });
    }

    const tenant = await Tenant.findByPk(id, {
      include: [{ model: Subscription }]
    });
    
    if (!tenant) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    // Update subscription
    if (tenant.Subscription) {
      await tenant.Subscription.update({ plan });
    } else {
      await Subscription.create({
        tenant_id: id,
        plan,
        status: 'active',
        provider: 'manual'
      });
    }

    res.status(200).json({ 
      message: 'Tenant plan updated successfully',
      tenant: await Tenant.findByPk(id, {
        include: [{ model: Subscription }]
      })
    });
  } catch (error) {
    console.error('Change tenant plan error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
};

/**
 * Create a sub-tenant (child tenant)
 * Only admins of parent tenants (tenants with no parent_tenant_id) can create sub-tenants
 */
const createSubTenant = async (req, res) => {
  const transaction = await sequelize.transaction();
  
  try {
    const { name, domain, timezone, admin_email, admin_name, admin_password } = req.body;
    const parentTenantId = req.user.tenant_id;

    // Validate that the current user's role is admin
    if (!req.user.role || req.user.role.name !== DEFAULT_ROLES.ADMIN) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: 'Only admins can create sub-tenants'
      });
    }

    // Get parent tenant and check that it has no parent_tenant_id (means it's a parent tenant)
    const parentTenant = await Tenant.findByPk(parentTenantId, { transaction });
    
    if (!parentTenant) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: 'Parent tenant not found'
      });
    }

    if (parentTenant.parent_tenant_id !== null) {
      await transaction.rollback();
      return res.status(403).json({
        success: false,
        message: 'Only parent tenants (tenants without a parent) can create sub-tenants'
      });
    }

    // Check if admin email already exists
    const existingUser = await User.findOne({
      where: { email: admin_email },
      transaction
    });

    if (existingUser) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        message: 'Admin email already registered'
      });
    }

    // Normalize timezone to proper IANA format (capitalize first letter of each part)
    let normalizedTimezone = timezone || 'UTC';
    if (normalizedTimezone !== 'UTC' && normalizedTimezone.includes('/')) {
      const parts = normalizedTimezone.split('/');
      normalizedTimezone = parts.map(part => 
        part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()
      ).join('/');
    }

    // Create sub-tenant with parent_tenant_id = parent tenant's ID
    const subTenant = await Tenant.create({
      name: name || `${admin_name}'s Workspace`,
      domain: domain || null,
      timezone: normalizedTimezone,
      created_by: req.user.id,
      parent_tenant_id: parentTenantId,
      plan: 'free',
      status: 'active'
    }, { transaction });

    // Get Admin role
    const adminRole = await Role.findOne({
      where: {
        name: DEFAULT_ROLES.ADMIN,
        tenant_id: null
      },
      transaction
    });

    if (!adminRole) {
      await transaction.rollback();
      return res.status(500).json({
        success: false,
        message: 'RBAC roles are not initialised. Please run the latest migrations.'
      });
    }

    // Create admin user for the sub-tenant
    const adminUser = await User.create({
      email: admin_email,
      password: admin_password,
      name: admin_name,
      tenant_id: subTenant.id,
      is_active: true,
      twofa_enabled: false
    }, { transaction });

    // Update tenant with correct user ID
    await subTenant.update(
      { created_by: adminUser.id },
      { transaction }
    );

    // Assign admin role to the user
    await assignRoleToUser(adminUser.id, adminRole.id, { makeDefault: true, transaction });

    // Create usage record for the sub-tenant (each tenant has its own usage record)
    const now = new Date();
    await PlanUsage.create({
      tenant_id: subTenant.id,
      posts_used: '',
      social_accounts_used: 0,
      storage_used_mb: 0,
      no_of_tenant: 0,
      reset_date: now
    }, { transaction });

    // Increment tenant usage count for parent tenant
    const parentUsage = await PlanUsage.findOne({
      where: { tenant_id: parentTenantId },
      order: [['reset_date', 'DESC']],
      transaction
    });

    if (parentUsage) {
      await parentUsage.update(
        { no_of_tenant: parentUsage.no_of_tenant + 1 },
        { transaction }
      );
    }

    await transaction.commit();

    // Note: Sub-tenants do not have their own subscription
    // They use the parent tenant's subscription

    res.status(201).json({
      success: true,
      message: 'Sub-tenant created successfully',
      data: {
        tenant: {
          id: subTenant.id,
          name: subTenant.name,
          domain: subTenant.domain,
          timezone: subTenant.timezone,
          parent_tenant_id: subTenant.parent_tenant_id
        },
        admin_user: {
          id: adminUser.id,
          email: adminUser.email,
          name: adminUser.name
        }
      }
    });
  } catch (error) {
    await transaction.rollback();
    console.error('Create sub-tenant error:', error);
    
    // Handle Sequelize validation errors
    if (error.name === 'SequelizeValidationError' || error.name === 'SequelizeUniqueConstraintError') {
      const errors = error.errors || [];
      return res.status(400).json({
        success: false,
        message: 'Validation error',
        error: error.message,
        details: errors.map(err => ({
          field: err.path,
          message: err.message,
          value: err.value
        }))
      });
    }
    
    // Handle other errors
    res.status(500).json({
      success: false,
      message: 'Internal server error',
      error: error.message
    });
  }
};

module.exports = {
  getTenantById,
  getSubTenantsByParentId,
  updateTenant,
  getAllTenants,
  changeTenantPlan,
  createSubTenant
};

