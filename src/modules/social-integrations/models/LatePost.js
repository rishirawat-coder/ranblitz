const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const LatePost = sequelize.define('LatePost', {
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
    comment: 'Tenant that owns this post'
  },
  post_id: {
    type: DataTypes.BIGINT,
    allowNull: false,
    references: {
      model: 'posts',
      key: 'post_id'
    },
    comment: 'Reference to the Post in our system'
  },
  late_post_id: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
    comment: 'Late API post identifier'
  },
  late_profile_id: {
    type: DataTypes.STRING,
    allowNull: false,
    comment: 'Late profile ID this post belongs to'
  },
  content: {
    type: DataTypes.TEXT,
    allowNull: false,
    comment: 'Post content/caption'
  },
  platforms: {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: [],
    comment: 'Array of platforms this post targets'
  },
  scheduled_for: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Scheduled publish time'
  },
  published_at: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Actual publish time'
  },
  status: {
    type: DataTypes.STRING(50),
    allowNull: false,
    defaultValue: 'scheduled',
    comment: 'Post status: scheduled, publishing, published, failed'
  },
  media_items: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Media items attached to the post'
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Full Late API response'
  },
  created_by: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'users',
      key: 'id'
    },
    comment: 'User who created the post'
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
  tableName: 'late_posts',
  indexes: [
    {
      fields: ['tenant_id']
    },
    {
      fields: ['post_id']
    },
    {
      fields: ['late_profile_id']
    },
    {
      fields: ['late_post_id'],
      unique: true
    },
    {
      fields: ['status']
    },
    {
      fields: ['scheduled_for']
    },
    {
      fields: ['post_id', 'tenant_id']
    }
  ]
});

module.exports = LatePost;

