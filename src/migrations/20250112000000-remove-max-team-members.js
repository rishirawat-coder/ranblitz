'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Remove max_team_members from plans table
      await queryInterface.removeColumn('plans', 'max_team_members', { transaction });

      // Remove max_team_members from subscriptions table
      await queryInterface.removeColumn('subscriptions', 'max_team_members', { transaction });

      // Remove team_members_used from plan_usage table
      await queryInterface.removeColumn('plan_usage', 'team_members_used', { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Add max_team_members back to plans table
      await queryInterface.addColumn('plans', 'max_team_members', {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      }, { transaction });

      // Add max_team_members back to subscriptions table
      await queryInterface.addColumn('subscriptions', 'max_team_members', {
        type: Sequelize.INTEGER,
        allowNull: true
      }, { transaction });

      // Add team_members_used back to plan_usage table
      await queryInterface.addColumn('plan_usage', 'team_members_used', {
        type: Sequelize.INTEGER,
        allowNull: false,
        defaultValue: 0
      }, { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

