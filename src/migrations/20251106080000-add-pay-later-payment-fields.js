'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Create payment_status enum type
      await queryInterface.sequelize.query(
        `CREATE TYPE enum_subscriptions_payment_status AS ENUM ('Pending', 'Authorized', 'Captured', 'Failed')`,
        { transaction }
      );

      // Add new columns to subscriptions table
      await queryInterface.addColumn(
        'subscriptions',
        'authorization_id',
        {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'PayPal authorization reference for Pay Later flow'
        },
        { transaction }
      );

      await queryInterface.addColumn(
        'subscriptions',
        'payment_status',
        {
          type: Sequelize.ENUM('Pending', 'Authorized', 'Captured', 'Failed'),
          allowNull: true,
          defaultValue: null,
          comment: 'Payment state: Pending, Authorized (Pay Later), Captured, or Failed'
        },
        { transaction }
      );

      await queryInterface.addColumn(
        'subscriptions',
        'next_payment_action',
        {
          type: Sequelize.STRING(100),
          allowNull: true,
          comment: 'Next payment action (e.g., capture_after_trial)'
        },
        { transaction }
      );

      await queryInterface.addColumn(
        'subscriptions',
        'payment_retry_count',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          defaultValue: 0,
          comment: 'Number of retry attempts for failed payment captures'
        },
        { transaction }
      );

      // Update existing subscriptions: set payment_status based on current state
      await queryInterface.sequelize.query(
        `UPDATE subscriptions 
         SET payment_status = CASE
           WHEN payment_gateway IS NOT NULL AND transaction_id IS NOT NULL THEN 'Captured'::enum_subscriptions_payment_status
           WHEN payment_gateway IS NOT NULL AND transaction_id IS NULL THEN 'Pending'::enum_subscriptions_payment_status
           ELSE NULL
         END`,
        { transaction }
      );

      // Add indexes for performance
      await queryInterface.addIndex(
        'subscriptions',
        ['payment_status'],
        {
          name: 'subscriptions_payment_status_idx',
          transaction
        }
      );

      await queryInterface.addIndex(
        'subscriptions',
        ['authorization_id'],
        {
          name: 'subscriptions_authorization_id_idx',
          transaction
        }
      );

      await queryInterface.addIndex(
        'subscriptions',
        ['trial_end_date', 'payment_status'],
        {
          name: 'subscriptions_trial_payment_idx',
          transaction
        }
      );

      await transaction.commit();
      console.log('✅ Added Pay Later payment fields to subscriptions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error adding Pay Later payment fields:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Remove indexes
      await queryInterface.removeIndex('subscriptions', 'subscriptions_trial_payment_idx', { transaction });
      await queryInterface.removeIndex('subscriptions', 'subscriptions_authorization_id_idx', { transaction });
      await queryInterface.removeIndex('subscriptions', 'subscriptions_payment_status_idx', { transaction });

      // Remove columns
      await queryInterface.removeColumn('subscriptions', 'payment_retry_count', { transaction });
      await queryInterface.removeColumn('subscriptions', 'next_payment_action', { transaction });
      await queryInterface.removeColumn('subscriptions', 'payment_status', { transaction });
      await queryInterface.removeColumn('subscriptions', 'authorization_id', { transaction });

      // Drop enum type
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_subscriptions_payment_status`,
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Removed Pay Later payment fields from subscriptions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error removing Pay Later payment fields:', error);
      throw error;
    }
  }
};

