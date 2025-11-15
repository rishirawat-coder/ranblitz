const sequelize = require('../config/database');

const connectDB = async () => {
  try {
    await sequelize.authenticate();
    console.log('Database connection established successfully.');
    console.log('Note: Please run "npm run migrate" to apply database migrations.');
    
    // No longer using sync - migrations are preferred
    // Use: npm run migrate
    
    return sequelize;
  } catch (error) {
    console.error('Unable to connect to the database:', error);
    throw error;
  }
};

module.exports = { connectDB, sequelize };