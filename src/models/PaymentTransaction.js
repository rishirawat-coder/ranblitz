const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const PaymentTransaction = sequelize.define('PaymentTransaction', {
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
    comment: 'Tenant who made the payment'
  },
  subscription_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'subscriptions',
      key: 'id'
    },
    comment: 'Associated subscription (null if order not yet captured)'
  },
  provider: {
    type: DataTypes.ENUM('paypal', 'cashfree', 'razorpay'),
    allowNull: false,
    comment: 'Payment provider'
  },
  transaction_type: {
    type: DataTypes.ENUM('order_created', 'payment_captured', 'payment_authorized', 'payment_failed', 'refund'),
    allowNull: false,
    comment: 'Type of transaction event'
  },
  order_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'Payment provider order ID'
  },
  payment_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'Payment provider payment/transaction ID'
  },
  amount: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
    comment: 'Payment amount'
  },
  currency: {
    type: DataTypes.STRING(3),
    allowNull: true,
    comment: 'Payment currency (ISO 4217)'
  },
  status: {
    type: DataTypes.STRING(50),
    allowNull: true,
    comment: 'Payment status from provider (e.g., COMPLETED, SUCCESS, captured, etc.)'
  },
  payment_response: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Full payment response from provider for tracking purposes'
  },
  error_response: {
    type: DataTypes.JSONB,
    allowNull: true,
    comment: 'Error response if payment failed'
  },
  metadata: {
    type: DataTypes.JSONB,
    allowNull: true,
    defaultValue: {},
    comment: 'Additional metadata (plan_id, plan_name, etc.)'
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'payment_transactions',
  indexes: [
    { fields: ['tenant_id'] },
    { fields: ['subscription_id'] },
    { fields: ['provider'] },
    { fields: ['order_id'] },
    { fields: ['payment_id'] },
    { fields: ['transaction_type'] },
    { fields: ['tenant_id', 'provider'] },
    { fields: ['created_at'] }
  ]
});

module.exports = PaymentTransaction;

