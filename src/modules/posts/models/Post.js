const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');
const { POST_STATUSES } = require('../constants');

const Post = sequelize.define(
  'Post',
  {
    post_id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true
    },
    tenant_id: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    post_name: {
      type: DataTypes.STRING(255),
      allowNull: false
    },
    post_type: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    content_type: {
      type: DataTypes.STRING(20),
      allowNull: true,
      defaultValue: 'post',
      comment: 'Content type: reels | post | story'
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    platforms: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: []
    },
    status: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: POST_STATUSES.DRAFT
    },
    created_by: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    scheduled_time: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    tableName: 'posts',
    timestamps: true,
    underscored: true,
    indexes: [
      { name: 'posts_tenant_status_idx', fields: ['tenant_id', 'status'] },
      { name: 'posts_tenant_type_idx', fields: ['tenant_id', 'post_type'] },
      { name: 'posts_tenant_created_idx', fields: ['tenant_id', 'created_at'] }
    ]
  }
);

module.exports = Post;

