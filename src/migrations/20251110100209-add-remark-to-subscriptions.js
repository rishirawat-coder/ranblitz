'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('subscriptions', 'remark', {
      type: Sequelize.TEXT,
      allowNull: true,
      comment: 'Additional remarks or notes about the subscription (e.g., force activated, manually renewed, etc.)'
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeColumn('subscriptions', 'remark');
  }
};

