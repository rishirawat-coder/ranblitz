'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if currency column already exists
      const [existingColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'plans' AND column_name = 'currency'`,
        { transaction }
      );

      if (existingColumns.length === 0) {
        // Add currency column
        await queryInterface.addColumn('plans', 'currency', {
          type: Sequelize.STRING(3),
          allowNull: false,
          defaultValue: 'USD',
          comment: 'Currency code (ISO 4217 format, e.g., USD, EUR, GBP, INR)'
        }, { transaction });

        console.log('✅ Added currency column to plans table');
      } else {
        console.log('ℹ️  Currency column already exists in plans table');
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      console.error('❌ Migration failed:', error);
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if currency column exists
      const [existingColumns] = await queryInterface.sequelize.query(
        `SELECT column_name FROM information_schema.columns 
         WHERE table_name = 'plans' AND column_name = 'currency'`,
        { transaction }
      );

      if (existingColumns.length > 0) {
        await queryInterface.removeColumn('plans', 'currency', { transaction });
        console.log('✅ Removed currency column from plans table');
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};


