const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const Comment = sequelize.define(
  'Comment',
  {
    comment_id: {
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
    message: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    parent_comment_id: {
      type: DataTypes.BIGINT,
      allowNull: true
    },
    mentions: {
      type: DataTypes.JSONB,
      allowNull: true,
      defaultValue: []
    },
    is_deleted: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'comments',
    timestamps: false,
    underscored: true,
    indexes: [
      { name: 'comments_post_idx', fields: ['tenant_id', 'post_id'] },
      { name: 'comments_parent_idx', fields: ['parent_comment_id'] }
    ]
  }
);

module.exports = Comment;

