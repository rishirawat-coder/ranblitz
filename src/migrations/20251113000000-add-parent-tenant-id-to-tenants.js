'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.addColumn(
        'tenants',
        'parent_tenant_id',
        {
          type: Sequelize.INTEGER,
          allowNull: true,
          references: {
            model: 'tenants',
            key: 'id'
          },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          comment: 'Parent tenant ID for hierarchical tenant structure'
        },
        { transaction }
      );

      // Add index for better query performance
      await queryInterface.addIndex(
        'tenants',
        ['parent_tenant_id'],
        {
          name: 'tenants_parent_tenant_id_idx',
          transaction
        }
      );

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.removeIndex('tenants', 'tenants_parent_tenant_id_idx', { transaction });
      await queryInterface.removeColumn('tenants', 'parent_tenant_id', { transaction });

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

