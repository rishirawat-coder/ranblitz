'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up (queryInterface, Sequelize) {
    // Add profileImage column to users table
    await queryInterface.addColumn('users', 'profile_image', {
      type: Sequelize.STRING,
      allowNull: true,
      comment: 'URL to user profile image (S3 or local)'
    });

    // Add logo column to tenants table
    await queryInterface.addColumn('tenants', 'logo', {
      type: Sequelize.STRING,
      allowNull: true,
      comment: 'URL to tenant logo (S3 or local)'
    });
  },

  async down (queryInterface, Sequelize) {
    // Remove profileImage column from users table
    await queryInterface.removeColumn('users', 'profile_image');

    // Remove logo column from tenants table
    await queryInterface.removeColumn('tenants', 'logo');
  }
};
