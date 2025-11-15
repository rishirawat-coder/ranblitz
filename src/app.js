// Set UTC timezone for the entire application
process.env.TZ = 'UTC';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const passport = require('passport');
const path = require('path');
const swaggerUi = require('swagger-ui-express');
const swaggerDocument = require('../swagger.json');

// Load environment variables
dotenv.config();

// Initialize express app
const app = express();

// Import loaders
const { connectDB } = require('./loaders/database');
const { connectRedis } = require('./loaders/redis');
const { setupPassport } = require('./loaders/passport');

// Import middlewares
const { errorLogger, errorHandler, notFound } = require('./middlewares/errorMiddleware');
const { apiLimiter, authLimiter } = require('./middlewares/rateLimitMiddleware');

// Import routes
const v1Routes = require('./routes/v1');

// Import cron jobs (they auto-start when imported)
if (process.env.NODE_ENV !== 'test') {
  require('./jobs/expireTrialsToFree');
  require('./jobs/handleExpiredSubscriptions');
  // require('./jobs/captureTrialPayments'); // Disabled - no longer needed
}

// Middleware
app.use(helmet());

const allowedOrigins = [
  "http://13.204.198.246:5173",
  "https://hrms.gounicrew.com"
];

// Middlewares
//app.use(helmet()); dfqtdfqwtdfwf
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like Postman, curl)
    if (!origin) return callback(null, true);

    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true  // needed if you use cookies or auth headers
}));
// Note: OPTIONS requests are already handled by the cors() middleware above
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from uploads directory
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Serve static files from public directory
app.use(express.static(path.join(__dirname, '../public')));

// Setup passport
app.use(passport.initialize());
setupPassport();

// Swagger API Documentation
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Ranblitz API Documentation',
  swaggerOptions: {
    docExpansion: 'none',
    filter: true,
    showRequestDuration: true
  }
}));

// Apply rate limiter to auth routes
app.use('/api/v1/auth', authLimiter);
app.use('/api/v1', apiLimiter);

// Routes
app.use('/api/v1', v1Routes);

// Tenant timezone response middleware (must be after routes, before error handlers)
const { tenantTimezoneResponseMiddleware } = require('./middlewares/tenantTimezoneMiddleware');
app.use('/api/v1', tenantTimezoneResponseMiddleware);

// Error handling middleware
app.use(notFound);
app.use(errorLogger);
app.use(errorHandler);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// Connect to database and Redis
const startServer = async () => {
  try {
    await connectDB();
    await connectRedis();
    
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

// Start server
if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = app;