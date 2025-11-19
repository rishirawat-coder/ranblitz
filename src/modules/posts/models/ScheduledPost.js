const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const ScheduledPost = sequelize.define(
  'ScheduledPost',
  {
    schedule_id: {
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
    scheduled_time: {
      type: DataTypes.DATE,
      allowNull: false
    },
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'scheduled_posts',
    timestamps: false,
    underscored: true,
    indexes: [
      {
        unique: true,
        name: 'scheduled_posts_post_unique',
        fields: ['tenant_id', 'post_id']
      }
    ]
  }
);

module.exports = ScheduledPost;

