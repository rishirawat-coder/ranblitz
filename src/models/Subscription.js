const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Subscription = sequelize.define('Subscription', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  tenant_id: {
    type: DataTypes.INTEGER,
    references: {
      model: 'tenants',
      key: 'id'
    }
  },
  plan_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'plans',
      key: 'id'
    }
  },
  // Snapshot of plan data at subscription time
  plan_name: {
    type: DataTypes.STRING,
    allowNull: true
  },
  plan_type: {
    type: DataTypes.ENUM('Free', 'Individual', 'Business'),
    allowNull: true
  },
  price: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true
  },
  currency: {
    type: DataTypes.STRING(3),
    allowNull: true,
    defaultValue: 'USD',
    comment: 'Currency code (ISO 4217 format, e.g., USD, EUR, GBP, INR)'
  },
  billing_cycle: {
    type: DataTypes.ENUM('Monthly', 'Yearly'),
    allowNull: true
  },
  trial_days: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  max_social_accounts: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  max_posts_per_month: {
    type: DataTypes.STRING,
    allowNull: true,
    defaultValue: 'unlimited'
  },
  no_of_tenant: {
    type: DataTypes.INTEGER,
    allowNull: true,
    defaultValue: 1
  },
  supported_channels: {
    type: DataTypes.JSONB,
    allowNull: true,
    defaultValue: []
  },
  storage_limit_mb: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  enable_ai_features: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  enable_approval_workflow: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  enable_advanced_analytics: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  enable_inbox: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  enable_review_management: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  custom_domain_support: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false
  },
  // Subscription specific fields
  start_date: {
    type: DataTypes.DATE,
    allowNull: true
  },
  end_date: {
    type: DataTypes.DATE,
    allowNull: true
  },
  renewal_date: {
    type: DataTypes.DATE,
    allowNull: true
  },
  status: {
    type: DataTypes.ENUM('Active', 'Trial', 'Expired', 'Cancelled', 'Upcoming'),
    allowNull: false,
    defaultValue: 'Trial'
  },
  auto_renew: {
    type: DataTypes.BOOLEAN,
    allowNull: true,
    defaultValue: false, // No recurring payment flow implemented - user must manually renew
    comment: 'Whether subscription auto-renews. Currently false as no recurring payment flow is implemented.'
  },
  payment_gateway: {
    type: DataTypes.ENUM('Stripe', 'Razorpay', 'PayPal'),
    allowNull: true
  },
  transaction_id: {
    type: DataTypes.STRING,
    allowNull: true
  },
  // Legacy fields (for backward compatibility)
  provider: {
    type: DataTypes.ENUM('stripe', 'paypal', 'cashfree', 'razorpay', 'manual'),
    allowNull: true,
    defaultValue: 'manual'
  },
  trial_end_date: {
    type: DataTypes.DATE,
    allowNull: true
  },
  authorization_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'PayPal authorization reference for Pay Later flow'
  },
  payment_status: {
    type: DataTypes.ENUM('Pending', 'Authorized', 'Captured', 'Failed'),
    allowNull: true,
    defaultValue: null,
    comment: 'Payment state: Pending, Authorized (Pay Later), Captured, or Failed'
  },
  next_payment_action: {
    type: DataTypes.STRING(100),
    allowNull: true,
    comment: 'Next payment action (e.g., capture_after_trial)'
  },
  payment_retry_count: {
    type: DataTypes.INTEGER,
    allowNull: true,
    defaultValue: 0,
    comment: 'Number of retry attempts for failed payment captures'
  },
  remark: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'Additional remarks or notes about the subscription (e.g., force activated, manually renewed, etc.)'
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'subscriptions',
  indexes: [
    { fields: ['tenant_id'] },
    { fields: ['plan_id'] },
    { fields: ['tenant_id', 'status'] },
    { fields: ['renewal_date'] },
    { fields: ['payment_status'] },
    { fields: ['authorization_id'] },
    { fields: ['trial_end_date', 'payment_status'] }
  ]
});

module.exports = Subscription;