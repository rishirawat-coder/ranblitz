const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const LateAnalytics = sequelize.define('LateAnalytics', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  tenant_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'tenants',
      key: 'id'
    },
    comment: 'Tenant that owns this analytics record'
  },
  late_profile_id: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Late profile ID (if analytics for profile)'
  },
  late_account_id: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Late account ID (if analytics for account)'
  },
  late_post_id: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Late post ID (if analytics for post)'
  },
  analytics_type: {
    type: DataTypes.STRING(50),
    allowNull: false,
    comment: 'Type: profile, account, post'
  },
  metrics: {
    type: DataTypes.JSONB,
    allowNull: false,
    comment: 'Analytics metrics (impressions, clicks, engagements, etc.)'
  },
  period_start: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Analytics period start date'
  },
  period_end: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Analytics period end date'
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Full analytics data from Late API'
  },
  created_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  },
  updated_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'late_analytics',
  indexes: [
    {
      fields: ['tenant_id']
    },
    {
      fields: ['late_profile_id']
    },
    {
      fields: ['late_account_id']
    },
    {
      fields: ['late_post_id']
    },
    {
      fields: ['analytics_type']
    },
    {
      fields: ['period_start', 'period_end']
    }
  ]
});

module.exports = LateAnalytics;

