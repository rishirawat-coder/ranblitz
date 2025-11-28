const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const LateProfile = sequelize.define('LateProfile', {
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
    comment: 'Tenant that owns this profile'
  },
  late_profile_id: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    comment: 'Late API profile identifier'
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Profile display name'
  },
  timezone: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'IANA timezone identifier'
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Additional metadata from Late API'
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether the profile is active'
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
  tableName: 'late_profiles',
  indexes: [
    {
      fields: ['tenant_id']
    },
    {
      fields: ['late_profile_id'],
      unique: true
    }
  ]
});

// Note: Relationships are defined in src/models/index.js to avoid circular dependencies

module.exports = LateProfile;

