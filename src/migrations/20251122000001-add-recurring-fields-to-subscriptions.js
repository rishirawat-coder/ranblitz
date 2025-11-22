'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Add recurring subscription fields
      await queryInterface.addColumn(
        'subscriptions',
        'gateway_subscription_id',
        {
          type: Sequelize.STRING(255),
          allowNull: true,
          comment: 'Recurring subscription ID from payment gateway (e.g., PayPal subscription ID)'
        },
        { transaction }
      );

      await queryInterface.addColumn(
        'subscriptions',
        'is_recurring',
        {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
          comment: 'Whether this subscription uses recurring payments'
        },
        { transaction }
      );

      // Create enum type if it doesn't exist
      await queryInterface.sequelize.query(
        `DO $$ BEGIN CREATE TYPE enum_subscriptions_recurring_provider AS ENUM ('paypal', 'cashfree', 'razorpay'); EXCEPTION WHEN duplicate_object THEN null; END $$;`,
        { transaction }
      );

      // Add recurring_provider column
      await queryInterface.sequelize.query(
        `ALTER TABLE "subscriptions" ADD COLUMN "recurring_provider" enum_subscriptions_recurring_provider;`,
        { transaction }
      );

      // Add comment
      await queryInterface.sequelize.query(
        `COMMENT ON COLUMN "subscriptions"."recurring_provider" IS 'Payment provider for recurring payments (if is_recurring is true)';`,
        { transaction }
      );

      // Create index for gateway_subscription_id
      await queryInterface.addIndex(
        'subscriptions',
        ['gateway_subscription_id'],
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Added recurring payment fields to subscriptions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error adding recurring fields to subscriptions:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Remove index
      await queryInterface.removeIndex('subscriptions', ['gateway_subscription_id'], { transaction });

      // Remove columns
      await queryInterface.removeColumn('subscriptions', 'recurring_provider', { transaction });
      await queryInterface.removeColumn('subscriptions', 'is_recurring', { transaction });
      await queryInterface.removeColumn('subscriptions', 'gateway_subscription_id', { transaction });

      // Drop enum type
      await queryInterface.sequelize.query(
        `DROP TYPE IF EXISTS enum_subscriptions_recurring_provider;`,
        { transaction }
      );

      await transaction.commit();
      console.log('✅ Removed recurring payment fields from subscriptions table');
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Error removing recurring fields from subscriptions:', error);
      throw error;
    }
  }
};

