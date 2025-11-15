'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Add timezone column with default value for existing records
      await queryInterface.addColumn('tenants', 'timezone', {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'UTC',
        comment: 'Timezone for the tenant (e.g., UTC, America/New_York, Europe/London)'
      }, { transaction });

      // Update existing records to have UTC if they somehow don't have it
      await queryInterface.sequelize.query(
        "UPDATE tenants SET timezone = 'UTC' WHERE timezone IS NULL OR timezone = ''",
        { transaction }
      );

      // Remove default after setting values (since it's mandatory going forward)
      // Note: We keep the default in case of future migrations, but validation will require it
      
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.removeColumn('tenants', 'timezone', { transaction });
      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};


