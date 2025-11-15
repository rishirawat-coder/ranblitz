const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const RoleGroup = sequelize.define('RoleGroup', {
  id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true
  },
  code: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true
  },
  name: {
    type: DataTypes.STRING,
    allowNull: false
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  scope: {
    type: DataTypes.ENUM('system', 'tenant'),
    allowNull: false,
    defaultValue: 'tenant'
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'role_groups'
});

module.exports = RoleGroup;


