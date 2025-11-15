const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Plan = sequelize.define('Plan', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  plan_name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  plan_type: {
    type: DataTypes.ENUM('Free', 'Individual', 'Business'),
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  price: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    defaultValue: 0.00
  },
  currency: {
    type: DataTypes.STRING(3),
    allowNull: false,
    defaultValue: 'USD',
    comment: 'Currency code (ISO 4217 format, e.g., USD, EUR, GBP, INR)'
  },
  billing_cycle: {
    type: DataTypes.ENUM('Monthly', 'Yearly'),
    allowNull: false,
    defaultValue: 'Monthly'
  },
  trial_days: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  max_social_accounts: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  max_posts_per_month: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'unlimited'
  },
  no_of_tenant: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 1
  },
  supported_channels: {
    type: DataTypes.JSONB,
    allowNull: true,
    defaultValue: []
  },
  storage_limit_mb: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  enable_ai_features: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  enable_approval_workflow: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  enable_advanced_analytics: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  enable_inbox: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  enable_review_management: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  custom_domain_support: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'plans',
  indexes: [
    { fields: ['plan_type'] },
    { fields: ['is_active'] },
    { fields: ['billing_cycle'] }
  ]
});

module.exports = Plan;

