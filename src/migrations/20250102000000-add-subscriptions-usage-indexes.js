module.exports = {
  up: async (queryInterface, Sequelize) => {
    // Index to speed up lookup by tenant and status for active subscriptions
    await queryInterface.addIndex('subscriptions', ['tenant_id', 'status'], {
      name: 'idx_subscriptions_tenant_status'
    });

    // Index to speed up usage fetch by tenant ordered by reset_date DESC
    await queryInterface.addIndex('plan_usage', ['tenant_id', 'reset_date'], {
      name: 'idx_plan_usage_tenant_resetdate'
    });
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.removeIndex('subscriptions', 'idx_subscriptions_tenant_status');
    await queryInterface.removeIndex('plan_usage', 'idx_plan_usage_tenant_resetdate');
  }
};

