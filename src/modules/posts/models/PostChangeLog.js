const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const PostChangeLog = sequelize.define(
  'PostChangeLog',
  {
    change_id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true
    },
    tenant_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    post_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    changed_by: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    field_name: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    old_value: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    new_value: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    changed_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'post_change_log',
    timestamps: false,
    underscored: true,
    indexes: [
      { name: 'post_change_log_post_idx', fields: ['tenant_id', 'post_id'] }
    ]
  }
);

module.exports = PostChangeLog;

