'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Create provider enum type (reuse existing or create if needed)
      await queryInterface.sequelize.query(
        `DO $$ BEGIN CREATE TYPE enum_recurring_payment_transactions_provider AS ENUM ('paypal', 'cashfree', 'razorpay'); EXCEPTION WHEN duplicate_object THEN null; END $$;`,
        { transaction }
      );

      // Create transaction_type enum type for recurring payments
      await queryInterface.sequelize.query(
        `DO $$ BEGIN CREATE TYPE enum_recurring_payment_transactions_transaction_type AS ENUM ('subscription_created', 'payment_success', 'payment_failed', 'subscription_cancelled', 'subscription_paused', 'subscription_resumed', 'refund'); EXCEPTION WHEN duplicate_object THEN null; END $$;`,
        { transaction }
      );

      // Create recurring_payment_transactions table
      await queryInterface.createTable('recurring_payment_transactions', {
        id: {
          type: Sequelize.INTEGER,
          autoIncrement: true,
          primaryKey: true
        },
        tenant_id: {
          type: Sequelize.INTEGER,
          allowNull: false,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
          comment: 'Tenant who owns the recurring subscription'
        },
        subscription_id: {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'subscriptions',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          comment: 'Associated subscription record'
        },
        provider: {
          type: Sequelize.ENUM('paypal', 'cashfree', 'razorpay'),
          allowNull: false,
          comment: 'Payment provider'
        },
        transaction_type: {
          type: Sequelize.ENUM('subscription_created', 'payment_success', 'payment_failed', 'subscription_cancelled', 'subscription_paused', 'subscription_resumed', 'refund'),
          allowNull: false,
          comment: 'Type of recurring transaction event'
        },
        gateway_subscription_id: {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Subscription ID from payment gateway (e.g., PayPal subscription ID)'
        },
        gateway_payment_id: {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Payment/transaction ID from gateway for this specific payment'
        },
        gateway_order_id: {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Order ID from gateway (if applicable)'
        },
        amount: {
          type: Sequelize.DECIMAL(10, 2),
          allowNull: true,
          comment: 'Payment amount for this transaction'
        },
        currency: {
          type: Sequelize.STRING(3),
          allowNull: true,
          comment: 'Payment currency (ISO 4217)'
        },
        status: {
          type: Sequelize.STRING(50),
          allowNull: true,
          comment: 'Payment status from provider (e.g., COMPLETED, SUCCESS, failed, etc.)'
        },
        billing_cycle: {
          type: Sequelize.STRING(20),
          allowNull: true,
          comment: 'Billing cycle (Monthly, Yearly)'
        },
        next_billing_date: {
          type: Sequelize.DATE,
          allowNull: true,
          comment: 'Next scheduled billing date'
        },
        payment_response: {
          type: Sequelize.JSONB,
          allowNull: true,
          comment: 'Full payment response from provider for tracking purposes'
        },
        error_response: {
          type: Sequelize.JSONB,
          allowNull: true,
          comment: 'Error response if payment failed'
        },
        metadata: {
          type: Sequelize.JSONB,
          allowNull: true,
          defaultValue: {},
          comment: 'Additional metadata (plan_id, plan_name, cycle_number, etc.)'
        },
        created_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        },
        updated_at: {
          type: Sequelize.DATE,
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP')
        }
      }, { transaction });

      // Create indexes
      await queryInterface.addIndex('recurring_payment_transactions', ['tenant_id'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['subscription_id'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['provider'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['gateway_subscription_id'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['gateway_payment_id'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['gateway_order_id'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['transaction_type'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['tenant_id', 'provider'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['next_billing_date'], { transaction });
      await queryInterface.addIndex('recurring_payment_transactions', ['created_at'], { transaction });

      await transaction.commit();
      console.log('✅ Created recurring_payment_transactions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error creating recurring_payment_transactions table:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Drop table
      await queryInterface.dropTable('recurring_payment_transactions', { transaction });

      // Drop enum types
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_recurring_payment_transactions_transaction_type`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_recurring_payment_transactions_provider`,
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Dropped recurring_payment_transactions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error dropping recurring_payment_transactions table:', error);
      throw error;
    }
  }
};

