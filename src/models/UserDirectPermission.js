const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const UserDirectPermission = sequelize.define('UserDirectPermission', {
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'users',
      key: 'id'
    },
    primaryKey: true
  },
  permission_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: 'permissions',
      key: 'id'
    },
    primaryKey: true
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'user_direct_permissions'
});

module.exports = UserDirectPermission;


