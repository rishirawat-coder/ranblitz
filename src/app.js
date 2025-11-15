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

// Import cron jobs (auto-start)
if (process.env.NODE_ENV !== 'test') {
  require('./jobs/expireTrialsToFree');
  require('./jobs/handleExpiredSubscriptions');
}

// -------- FIX: Remove security headers that require HTTPS ----------
app.use((req, res, next) => {
  res.removeHeader("Cross-Origin-Opener-Policy");
  res.removeHeader("Cross-Origin-Embedder-Policy");
  res.removeHeader("Cross-Origin-Resource-Policy");
  res.removeHeader("Origin-Agent-Cluster");
  next();
});

// -------- FIX: Use helmet but disable features that force HTTPS ----
app.use(helmet({
  crossOriginOpenerPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  originAgentCluster: false
}));

// CORS setup
const allowedOrigins = [
  "http://13.204.198.246:5173",
  "https://hrms.gounicrew.com"
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.indexOf(origin) !== -1) callback(null, true);
    else callback(new Error("Not allowed by CORS"));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use(express.static(path.join(__dirname, '../public')));

// Passport setup
app.use(passport.initialize());
setupPassport();

// ------------- FIX: Force Swagger to use HTTP only ----------------
const swaggerOptions = {
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Ranblitz API Documentation',
  swaggerOptions: {
    docExpansion: 'none',
    filter: true,
    showRequestDuration: true,
    url: "http://13.203.155.124:3000/swagger.json",   // IMPORTANT FIX
    displayRequestDuration: true,
    tryItOutEnabled: true,
    defaultModelsExpandDepth: -1
  }
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, swaggerOptions));

// Rate limiter
app.use('/api/v1/auth', authLimiter);
app.use('/api/v1', apiLimiter);

// Routes
app.use('/api/v1', v1Routes);

// Tenant timezone middleware
const { tenantTimezoneResponseMiddleware } = require('./middlewares/tenantTimezoneMiddleware');
app.use('/api/v1', tenantTimezoneResponseMiddleware);

// Error handling
app.use(notFound);
app.use(errorLogger);
app.use(errorHandler);

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

// DB & Redis and start server
const startServer = async () => {
  try {
    await connectDB();
    await connectRedis();
    
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT} (HTTP only)`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = app;
