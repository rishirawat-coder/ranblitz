const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const PostAttachment = sequelize.define(
  'PostAttachment',
  {
    attachment_id: {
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
    file_url: {
      type: DataTypes.TEXT,
      allowNull: false
    },
    file_type: {
      type: DataTypes.STRING(50),
      allowNull: false
    },
    file_size: {
      type: DataTypes.BIGINT,
      allowNull: false
    },
    created_at: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW
    }
  },
  {
    tableName: 'post_attachments',
    timestamps: false,
    underscored: true,
    indexes: [
      { name: 'post_attachments_post_idx', fields: ['tenant_id', 'post_id'] }
    ]
  }
);

module.exports = PostAttachment;

