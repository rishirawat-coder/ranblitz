const { Sequelize } = require('sequelize');
const dotenv = require('dotenv');

dotenv.config();

const commonDialectOptions = {
  useUTC: true,              // Force UTC for reads/writes
  dateStrings: false,        // Return Date objects, not strings
  typeCast: true,            // Correct type conversion for timestamps
};

const commonPool = {
  max: 5,
  min: 0,
  acquire: 30000,
  idle: 10000,
};

const config = {
  development: {
    url: process.env.DATABASE_URL,
    dialect: 'postgres',
    logging: console.log,
    timezone: '+00:00',              // Store all dates in UTC
    dialectOptions: {
      ...commonDialectOptions,
    },
    pool: commonPool,
  },

  test: {
    url: process.env.DATABASE_URL,
    dialect: 'postgres',
    logging: false,
    timezone: '+00:00',
    dialectOptions: {
      ...commonDialectOptions,
    },
    pool: commonPool,
  },

  production: {
    url: process.env.DATABASE_URL,
    dialect: 'postgres',
    logging: false,
    timezone: '+00:00',
    dialectOptions: {
      ...commonDialectOptions,
      ssl: {
        require: true,
        rejectUnauthorized: false,
      },
    },
    pool: {
      max: 10,
      min: 2,
      acquire: 30000,
      idle: 10000,
    },
  },
};

// Sequelize instance (for runtime use)
const sequelize = new Sequelize(process.env.DATABASE_URL, {
  dialect: 'postgres',
  logging: process.env.NODE_ENV === 'development' ? console.log : false,
  timezone: '+00:00', // Forces Sequelize to use UTC for date writes
  dialectOptions: commonDialectOptions,
  pool: commonPool,
  define: {
    timestamps: true,
    underscored: true,
    freezeTableName: false,
    charset: 'utf8mb4',
    collate: 'utf8mb4_unicode_ci',
  },
});

// Export both
module.exports = sequelize;
module.exports.config = config;
module.exports[process.env.NODE_ENV || 'development'] =
  config[process.env.NODE_ENV || 'development'];
