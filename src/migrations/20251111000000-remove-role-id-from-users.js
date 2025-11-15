'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if role_id column exists
      const [results] = await queryInterface.sequelize.query(
        `SELECT column_name 
         FROM information_schema.columns 
         WHERE table_name = 'users' AND column_name = 'role_id'`,
        { transaction }
      );

      if (results.length > 0) {
        // Remove foreign key constraint first
        await queryInterface.sequelize.query(
          `ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_id_fkey`,
          { transaction }
        );

        // Remove index if exists
        await queryInterface.sequelize.query(
          `DROP INDEX IF EXISTS users_role_id_idx`,
          { transaction }
        );

        // Remove the column
        await queryInterface.removeColumn('users', 'role_id', { transaction });

        console.log('✅ Removed role_id column from users table');
      } else {
        console.log('ℹ️  role_id column does not exist in users table');
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  },

  down: async (queryInterface, Sequelize) => {
    const transaction = await queryInterface.sequelize.transaction();

    try {
      // Check if role_id column exists
      const [results] = await queryInterface.sequelize.query(
        `SELECT column_name 
         FROM information_schema.columns 
         WHERE table_name = 'users' AND column_name = 'role_id'`,
        { transaction }
      );

      if (results.length === 0) {
        // Add the column back
        await queryInterface.addColumn(
          'users',
          'role_id',
          {
            type: Sequelize.INTEGER,
            allowNull: true, // Allow null since we're restoring
            references: {
              model: 'roles',
              key: 'id'
            },
            onUpdate: 'CASCADE',
            onDelete: 'RESTRICT'
          },
          { transaction }
        );

        // Add index
        await queryInterface.addIndex('users', ['role_id'], {
          name: 'users_role_id_idx',
          transaction
        });

        // Populate role_id from user_roles table where is_default = true
        await queryInterface.sequelize.query(
          `UPDATE users u
           SET role_id = (
             SELECT ur.role_id 
             FROM user_roles ur 
             WHERE ur.user_id = u.id AND ur.is_default = true 
             LIMIT 1
           )
           WHERE EXISTS (
             SELECT 1 FROM user_roles ur 
             WHERE ur.user_id = u.id AND ur.is_default = true
           )`,
          { transaction }
        );

        console.log('✅ Restored role_id column to users table');
      }

      await transaction.commit();
    } catch (error) {
      await transaction.rollback();
      throw error;
    }
  }
};

