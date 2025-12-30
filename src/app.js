// Set UTC timezone for the entire application
process.env.TZ = 'UTC';

const express = require('express');
const http = require('http');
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
  // Disable HSTS so browsers don't force HTTPS on HTTP deployments
  hsts: false,
  // Explicitly disable CSP to avoid any browser-side upgrades of HTTP assets
  contentSecurityPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  originAgentCluster: false
}));

// CORS setup
const allowedOrigins = [
  "http://localhost:8080"
 
];

// Configure CORS with explicit options
// CORS middleware automatically handles OPTIONS preflight requests
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, Postman, curl)
    if (!origin) return callback(null, true);
    
    // Allow all origins in development, or check against allowed list
    if (process.env.NODE_ENV === 'development' || allowedOrigins.includes(origin) || origin.includes('localhost') || origin.includes('127.0.0.1')) {
      callback(null, true);
    } else {
      // In production, allow all origins for now (can be restricted later)
      callback(null, true);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  exposedHeaders: ['Content-Type', 'Authorization'],
  credentials: false,
  preflightContinue: false,
  optionsSuccessStatus: 204
}));

// Handle preflight OPTIONS requests explicitly
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin');
    res.setHeader('Access-Control-Max-Age', '86400'); // 24 hours
    return res.status(204).end();
  }
  next();
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Static files
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use(express.static(path.join(__dirname, '../public')));

// Passport setup
app.use(passport.initialize());
setupPassport();


// Serve swagger.json
app.get('/swagger.json', (req, res) => {
  res.json(swaggerDocument);
});

// Correct order: serve first, then setup
app.use('/api-docs', swaggerUi.serve, (req, res, next) => {

  const host = req.headers.host;

  const swaggerOptions = {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'Ranblitz API Documentation',
    swaggerOptions: {
      docExpansion: 'none',
      filter: true,
      showRequestDuration: true,
      url: `http://${host}/swagger.json`,
      tryItOutEnabled: true,
      defaultModelsExpandDepth: -1
    }
  };

  return swaggerUi.setup(swaggerDocument, swaggerOptions)(req, res, next);
});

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

// Date conversion middleware removed - all dates are now handled in UTC format

// Error handling - ensure CORS headers are set before error handlers
app.use((err, req, res, next) => {
  // Set CORS headers immediately on any error
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept, Origin');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Authorization');
  
  // Handle CORS preflight in error handler
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  
  next(err);
});

app.use(notFound);
app.use(errorLogger);
app.use(errorHandler);

// Health check
const { getHealthInfo } = require('./services/healthService');
app.get('/health', async (req, res) => {
  try {
    const healthInfo = await getHealthInfo();
    const statusCode = healthInfo.status === 'healthy' ? 200 : healthInfo.status === 'degraded' ? 200 : 503;
    res.status(statusCode).json(healthInfo);
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// DB & Redis and start server
const startServer = async () => {
  try {
    try {
      await connectDB();
    } catch (dbError) {
      if (process.env.NODE_ENV === 'production') {
        throw dbError;
      }
      console.warn('Database connection failed, continuing without DB:', dbError.message);
    }
    
    // Try to connect Redis, but don't fail if it doesn't connect
    // The app will work without Redis, just without caching
    try {
      await connectRedis();
    } catch (redisError) {
      console.warn('Redis connection failed, continuing without cache:', redisError.message);
      console.warn('API will work but without Redis caching benefits');
    }
    
    let port = Number.parseInt(process.env.PORT || '3000', 10);
    const maxPortAttempts = 10;

    for (let attempt = 0; attempt < maxPortAttempts; attempt += 1) {
      const server = http.createServer(app);

      const { initWebsocket } = require('./modules/notifications/websocket');
      initWebsocket(server);

      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(port, resolve);
        });

        console.log(`Server running on port ${port} with websocket`);
        return;
      } catch (listenError) {
        try {
          server.close();
        } catch (closeError) {
          console.error('Failed to close server after listen error:', closeError);
        }

        if (process.env.NODE_ENV !== 'production' && listenError && listenError.code === 'EADDRINUSE') {
          port += 1;
          continue;
        }

        throw listenError;
      }
    }

    throw new Error('Unable to find a free port to start the server');
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = app;
// Friendly route alias for content page
app.get('/content', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/content.html'));
});
