const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const PostAssignment = sequelize.define(
  'PostAssignment',
  {
    assignment_id: {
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
    user_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    role: {
      type: DataTypes.STRING(100),
      allowNull: false
    },
    is_complete: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    completed_at: {
      type: DataTypes.DATE,
      allowNull: true
    },
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'post_assignments',
    timestamps: false,
    underscored: true,
    indexes: [
      { name: 'post_assignments_post_idx', fields: ['tenant_id', 'post_id'] },
      { name: 'post_assignments_user_idx', fields: ['tenant_id', 'user_id'] }
    ]
  }
);

module.exports = PostAssignment;

