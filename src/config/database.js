const { Sequelize } = require('sequelize');
const dotenv = require('dotenv');

dotenv.config();

const commonDialectOptions = {
  useUTC: true,              // Force UTC for reads/writes
  dateStrings: false,        // Return Date objects, not strings
  typeCast: true,            // Correct type conversion for timestamps
};

const commonPool = {
  max: 50,  // Increased for high concurrency (1000+ RPS)
  min: 5,   // Keep minimum connections warm
  acquire: 30000,
  idle: 10000,
  evict: 1000, // Check for idle connections every second
};

const config = {
  development: {
    url: process.env.DATABASE_URL,
    dialect: 'postgres',
    timezone: '+00:00', 
    logging: false,             // Store all dates in UTC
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
      max: 100,  // High concurrency production (1000+ RPS)
      min: 10,   // Keep more connections warm
      acquire: 30000,
      idle: 10000,
      evict: 1000,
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
