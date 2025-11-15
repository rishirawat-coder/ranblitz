'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if column exists before adding
      const [plansColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'plans' AND column_name = 'no_of_tenant'`,
        { transaction }
      );

      if (plansColumns.length === 0) {
        await queryInterface.addColumn(
          'plans',
          'no_of_tenant',
          {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 1
          },
          { transaction }
        );
      }

      const [planUsageColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'plan_usage' AND column_name = 'no_of_tenant'`,
        { transaction }
      );

      if (planUsageColumns.length === 0) {
        await queryInterface.addColumn(
          'plan_usage',
          'no_of_tenant',
          {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0
          },
          { transaction }
        );
      }

      const [subscriptionsColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'subscriptions' AND column_name = 'no_of_tenant'`,
        { transaction }
      );

      if (subscriptionsColumns.length === 0) {
        await queryInterface.addColumn(
          'subscriptions',
          'no_of_tenant',
          {
            type: Sequelize.INTEGER,
            allowNull: true,
            defaultValue: 1
          },
          { transaction }
        );
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.removeColumn('subscriptions', 'no_of_tenant', { transaction });
      await queryInterface.removeColumn('plan_usage', 'no_of_tenant', { transaction });
      await queryInterface.removeColumn('plans', 'no_of_tenant', { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};


