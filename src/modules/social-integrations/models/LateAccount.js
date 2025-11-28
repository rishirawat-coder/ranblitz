const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const LateAccount = sequelize.define('LateAccount', {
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
    comment: 'Tenant that owns this account'
  },
  late_profile_id: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Late profile ID this account belongs to'
  },
  late_account_id: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    comment: 'Late API account identifier'
  },
  platform: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Social platform (instagram, linkedin, twitter, facebook, reddit, etc.)'
  },
  username: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Account username/handle'
  },
  display_name: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Account display name'
  },
  account_type: {
    type: DataTypes.STRING,
    allowNull: true,
    comment: 'Account type (personal, organization, page, etc.)'
  },
  access_token: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'OAuth access token for the account (encrypted in production)'
  },
  refresh_token: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'OAuth refresh token for the account (encrypted in production)'
  },
  profile_picture: {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: 'URL to the account profile picture/avatar'
  },
  is_active: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
    comment: 'Whether the account connection is active'
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Additional metadata from Late API (page info, org details, etc.)'
  },
  connected_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW,
    comment: 'When the account was connected'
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
  tableName: 'late_accounts',
  indexes: [
    {
      fields: ['tenant_id']
    },
    {
      fields: ['late_profile_id']
    },
    {
      fields: ['late_account_id'],
      unique: true
    },
    {
      fields: ['platform']
    }
  ]
});

// Note: Relationships are defined in src/models/index.js to avoid circular dependencies

module.exports = LateAccount;

