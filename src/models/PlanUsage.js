const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PlanUsage = sequelize.define('PlanUsage', {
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
    }
  },
  posts_used: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: ''
  },
  social_accounts_used: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  storage_used_mb: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  no_of_tenant: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0
  },
  reset_date: {
    type: DataTypes.DATE,
    allowNull: false,
    defaultValue: DataTypes.NOW
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'plan_usage',
  indexes: [
    { fields: ['tenant_id'] },
    { fields: ['reset_date'] }
  ]
});

module.exports = PlanUsage;


