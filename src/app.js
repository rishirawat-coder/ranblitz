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
const postsModuleRoutes = require('./modules/posts/routes');
const mediaModuleRoutes = require('./modules/media/routes');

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

// Configure CORS with explicit options
// CORS middleware automatically handles OPTIONS preflight requests
app.use(cors({
  origin: '*', // Allow all origins
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  credentials: false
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
    url: "http://localhost:3000/swagger.json",   // IMPORTANT FIX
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
app.use('/api/posts', postsModuleRoutes.postsRouter);
app.use('/api/search', postsModuleRoutes.searchRouter);
app.use('/api/dashboard', postsModuleRoutes.dashboardRouter);
app.use('/api/comments', postsModuleRoutes.commentsRouter);
app.use('/api/media/assets', mediaModuleRoutes.mediaAssetsRouter);

// Tenant timezone middleware
const { tenantTimezoneResponseMiddleware } = require('./middlewares/tenantTimezoneMiddleware');
app.use('/api/v1', tenantTimezoneResponseMiddleware);
app.use(
  ['/api/posts', '/api/search', '/api/dashboard', '/api/comments'],
  tenantTimezoneResponseMiddleware
);
app.use(['/api/media/assets'], tenantTimezoneResponseMiddleware);

// Error handling - ensure CORS headers are set before error handlers
app.use((err, req, res, next) => {
  // Set CORS headers immediately on any error
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  next(err);
});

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
