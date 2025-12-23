const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Tenant = sequelize.define('Tenant', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  domain: {
    type: DataTypes.STRING,
    allowNull: true,
    unique: true
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  plan: {
    type: DataTypes.STRING,
    defaultValue: 'free'
  },
  status: {
    type: DataTypes.ENUM('active', 'inactive', 'suspended'),
    defaultValue: 'active'
  },
  logo: {
    type: DataTypes.STRING,
    allowNull: true
  },
  timezone: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'UTC',
    comment: 'Timezone for the tenant (e.g., UTC, America/New_York, Europe/London)'
  },
  country: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Country for the tenant (e.g., IN, United States)'
  },
  parent_tenant_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'tenants',
      key: 'id'
    },
    comment: 'Parent tenant ID for hierarchical tenant structure'
  },
  created_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  timestamps: true,
  underscored: true
});

module.exports = Tenant;