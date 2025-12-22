const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const Notification = sequelize.define(
  'Notification',
  {
    notification_id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true
    },
    tenant_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    user_id: {
      type: DataTypes.BIGINT,
      allowNull: true
    },
    post_id: {
      type: DataTypes.BIGINT,
      allowNull: true
    },
    type: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    message: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    payload: {
      type: DataTypes.JSONB,
      allowNull: true
    },
    is_read: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    read_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'notifications',
    timestamps: false,
    underscored: true,
    indexes: [
      { name: 'notifications_tenant_idx', fields: ['tenant_id'] },
      { name: 'notifications_tenant_user_read_idx', fields: ['tenant_id', 'user_id', 'is_read'] },
      { name: 'notifications_type_idx', fields: ['type'] },
      { name: 'notifications_post_idx', fields: ['post_id'] }
    ]
  }
);

module.exports = Notification;