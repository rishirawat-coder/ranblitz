'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Create provider enum type
      await queryInterface.sequelize.query(
        `CREATE TYPE enum_payment_transactions_provider AS ENUM ('paypal', 'cashfree', 'razorpay')`,
        { transaction }
      );

      // Create transaction_type enum type
      await queryInterface.sequelize.query(
        `CREATE TYPE enum_payment_transactions_transaction_type AS ENUM ('order_created', 'payment_captured', 'payment_authorized', 'payment_failed', 'refund')`,
        { transaction }
      );

      // Create payment_transactions table
      await queryInterface.createTable('payment_transactions', {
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
          comment: 'Tenant who made the payment'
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
          comment: 'Associated subscription (null if order not yet captured)'
        },
        provider: {
          type: Sequelize.ENUM('paypal', 'cashfree', 'razorpay'),
          allowNull: false,
          comment: 'Payment provider'
        },
        transaction_type: {
          type: Sequelize.ENUM('order_created', 'payment_captured', 'payment_authorized', 'payment_failed', 'refund'),
          allowNull: false,
          comment: 'Type of transaction event'
        },
        order_id: {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Payment provider order ID'
        },
        payment_id: {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Payment provider payment/transaction ID'
        },
        amount: {
          type: Sequelize.DECIMAL(10, 2),
          allowNull: true,
          comment: 'Payment amount'
        },
        currency: {
          type: Sequelize.STRING(3),
          allowNull: true,
          comment: 'Payment currency (ISO 4217)'
        },
        status: {
          type: Sequelize.STRING(50),
          allowNull: true,
          comment: 'Payment status from provider (e.g., COMPLETED, SUCCESS, captured, etc.)'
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
          comment: 'Additional metadata (plan_id, plan_name, etc.)'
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
      await queryInterface.addIndex('payment_transactions', ['tenant_id'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['subscription_id'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['provider'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['order_id'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['payment_id'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['transaction_type'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['tenant_id', 'provider'], { transaction });
      await queryInterface.addIndex('payment_transactions', ['created_at'], { transaction });

      await transaction.commit();
      console.log('✅ Created payment_transactions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error creating payment_transactions table:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Drop table
      await queryInterface.dropTable('payment_transactions', { transaction });

      // Drop enum types
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_payment_transactions_transaction_type`,
        { transaction }
      );
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_payment_transactions_provider`,
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Dropped payment_transactions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error dropping payment_transactions table:', error);
      throw error;
    }
  }
};

