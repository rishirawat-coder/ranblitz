const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const MediaAsset = sequelize.define(
  'MediaAsset',
  {
    asset_id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true
    },
    tenant_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    uploaded_by: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    file_url: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    storage_provider: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: 'local'
    },
    file_type: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    file_size: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    original_name: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    title: {
      type: DataTypes.STRING(255),
      allowNull: true
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    tags: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: []
    },
    rights_expiry: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    tableName: 'media_assets',
    underscored: true,
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    indexes: [
      { name: 'media_assets_tenant_user_idx', fields: ['tenant_id', 'uploaded_by'] },
      { name: 'media_assets_tenant_expiry_idx', fields: ['tenant_id', 'rights_expiry'] }
    ]
  }
);

module.exports = MediaAsset;



