const { DataTypes } = require('sequelize');
const sequelize = require('../../../config/database');

const RecurringPaymentTransaction = sequelize.define('RecurringPaymentTransaction', {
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
    comment: 'Tenant who owns the recurring subscription'
  },
  subscription_id: {
    type: DataTypes.INTEGER,
    allowNull: true,
    references: {
      model: 'subscriptions',
      key: 'id'
    },
    comment: 'Associated subscription record'
  },
  provider: {
    type: DataTypes.ENUM('paypal', 'cashfree', 'razorpay'),
    allowNull: false,
    comment: 'Payment provider'
  },
  transaction_type: {
    type: DataTypes.ENUM('subscription_created', 'payment_success', 'payment_failed', 'subscription_cancelled', 'subscription_paused', 'subscription_resumed', 'refund'),
    allowNull: false,
    comment: 'Type of recurring transaction event'
  },
  gateway_subscription_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'Subscription ID from payment gateway (e.g., PayPal subscription ID)'
  },
  gateway_payment_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'Payment/transaction ID from gateway for this specific payment'
  },
  gateway_order_id: {
    type: DataTypes.STRING(255),
    allowNull: true,
    comment: 'Order ID from gateway (if applicable)'
  },
  amount: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: true,
    comment: 'Payment amount for this transaction'
  },
  currency: {
    type: DataTypes.STRING(3),
    allowNull: true,
    comment: 'Payment currency (ISO 4217)'
  },
  status: {
    type: DataTypes.STRING(50),
    allowNull: true,
    comment: 'Payment status from provider (e.g., COMPLETED, SUCCESS, failed, etc.)'
  },
  billing_cycle: {
    type: DataTypes.STRING(20),
    allowNull: true,
    comment: 'Billing cycle (Monthly, Yearly)'
  },
  next_billing_date: {
    type: DataTypes.DATE,
    allowNull: true,
    comment: 'Next scheduled billing date'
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
    comment: 'Additional metadata (plan_id, plan_name, cycle_number, etc.)'
  }
}, {
  timestamps: true,
  underscored: true,
  tableName: 'recurring_payment_transactions',
  indexes: [
    { fields: ['tenant_id'] },
    { fields: ['subscription_id'] },
    { fields: ['provider'] },
    { fields: ['gateway_subscription_id'] },
    { fields: ['gateway_payment_id'] },
    { fields: ['gateway_order_id'] },
    { fields: ['transaction_type'] },
    { fields: ['tenant_id', 'provider'] },
    { fields: ['next_billing_date'] },
    { fields: ['created_at'] }
  ]
});

module.exports = RecurringPaymentTransaction;

