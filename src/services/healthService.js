const os = require('os');
const fs = require('fs');
const path = require('path');
const si = require('systeminformation');
const sequelize = require('../config/database');
const { getRedisClient } = require('../loaders/redis');

/**
 * Get system memory information
 */
const getMemoryInfo = () => {
  const totalMemory = os.totalmem();
  const freeMemory = os.freemem();
  const usedMemory = totalMemory - freeMemory;
  const memoryUsagePercent = (usedMemory / totalMemory) * 100;

  return {
    total: {
      bytes: totalMemory,
      mb: Math.round(totalMemory / (1024 * 1024)),
      gb: Math.round((totalMemory / (1024 * 1024 * 1024)) * 100) / 100
    },
    used: {
      bytes: usedMemory,
      mb: Math.round(usedMemory / (1024 * 1024)),
      gb: Math.round((usedMemory / (1024 * 1024 * 1024)) * 100) / 100
    },
    free: {
      bytes: freeMemory,
      mb: Math.round(freeMemory / (1024 * 1024)),
      gb: Math.round((freeMemory / (1024 * 1024 * 1024)) * 100) / 100
    },
    usage_percent: Math.round(memoryUsagePercent * 100) / 100
  };
};

/**
 * Get CPU information
 */
const getCpuInfo = async () => {
  try {
    const cpus = os.cpus();
    const loadAvg = os.loadavg();
    const cpuCount = cpus.length;
    
    // Get current CPU usage from systeminformation
    let currentCpuUsage = 0;
    try {
      const cpuData = await si.currentLoad();
      currentCpuUsage = cpuData.currentLoad || 0;
    } catch (err) {
      // Fallback to load average if systeminformation fails
      const load1min = loadAvg[0];
      currentCpuUsage = Math.min((load1min / cpuCount) * 100, 100);
    }
    
    const load1min = loadAvg[0];
    const load5min = loadAvg[1];
    const load15min = loadAvg[2];
    
    // CPU usage percentage based on load average
    const cpuUsage1min = Math.min((load1min / cpuCount) * 100, 100);
    const cpuUsage5min = Math.min((load5min / cpuCount) * 100, 100);
    const cpuUsage15min = Math.min((load15min / cpuCount) * 100, 100);
    
    // Determine CPU state
    let cpuState = 'idle';
    const avgUsage = currentCpuUsage || (cpuUsage1min + cpuUsage5min + cpuUsage15min) / 3;
    if (avgUsage >= 90) {
      cpuState = 'critical';
    } else if (avgUsage >= 75) {
      cpuState = 'high';
    } else if (avgUsage >= 50) {
      cpuState = 'moderate';
    } else if (avgUsage >= 25) {
      cpuState = 'normal';
    }

    return {
      cores: cpuCount,
      model: cpus[0]?.model || 'Unknown',
      architecture: os.arch(),
      speed: cpus[0]?.speed || 0,
      load_average: {
        '1min': Math.round(load1min * 100) / 100,
        '5min': Math.round(load5min * 100) / 100,
        '15min': Math.round(load15min * 100) / 100
      },
      usage: {
        current: Math.round(currentCpuUsage * 100) / 100,
        '1min': Math.round(cpuUsage1min * 100) / 100,
        '5min': Math.round(cpuUsage5min * 100) / 100,
        '15min': Math.round(cpuUsage15min * 100) / 100,
        average: Math.round(avgUsage * 100) / 100
      },
      state: cpuState
    };
  } catch (error) {
    // Fallback to basic CPU info
    const cpus = os.cpus();
    const loadAvg = os.loadavg();
    const cpuCount = cpus.length;
    const load1min = loadAvg[0];
    const cpuUsage1min = Math.min((load1min / cpuCount) * 100, 100);
    
    return {
      cores: cpuCount,
      model: cpus[0]?.model || 'Unknown',
      architecture: os.arch(),
      speed: cpus[0]?.speed || 0,
      usage: {
        current: Math.round(cpuUsage1min * 100) / 100,
        average: Math.round(cpuUsage1min * 100) / 100
      },
      state: cpuUsage1min >= 75 ? 'high' : 'normal',
      error: 'Could not retrieve detailed CPU information'
    };
  }
};

/**
 * Get storage information
 */
const getStorageInfo = async () => {
  try {
    // Get the root filesystem (where the project is located)
    const projectPath = process.cwd();
    const rootPath = process.platform === 'win32' 
      ? projectPath.split('\\')[0] + '\\'  // Get drive letter (e.g., C:\)
      : '/';
    
    try {
      // Use systeminformation to get accurate disk space
      const fsStats = await si.fsSize();
      
      // Find the filesystem that contains our project path
      let relevantFs = fsStats.find(fs => {
        if (process.platform === 'win32') {
          return projectPath.startsWith(fs.mount);
        } else {
          return projectPath.startsWith(fs.mount) || fs.mount === '/';
        }
      });
      
      // If not found, use the first filesystem or root
      if (!relevantFs) {
        relevantFs = fsStats.find(fs => fs.mount === rootPath) || fsStats[0];
      }
      
      if (relevantFs) {
        const totalSpace = relevantFs.size;
        const usedSpace = relevantFs.used;
        const freeSpace = relevantFs.available || (totalSpace - usedSpace);
        const usagePercent = totalSpace > 0 ? (usedSpace / totalSpace) * 100 : 0;
        
        return {
          total: {
            bytes: totalSpace,
            mb: Math.round(totalSpace / (1024 * 1024)),
            gb: Math.round((totalSpace / (1024 * 1024 * 1024)) * 100) / 100
          },
          used: {
            bytes: usedSpace,
            mb: Math.round(usedSpace / (1024 * 1024)),
            gb: Math.round((usedSpace / (1024 * 1024 * 1024)) * 100) / 100
          },
          free: {
            bytes: freeSpace,
            mb: Math.round(freeSpace / (1024 * 1024)),
            gb: Math.round((freeSpace / (1024 * 1024 * 1024)) * 100) / 100
          },
          usage_percent: Math.round(usagePercent * 100) / 100,
          mount: relevantFs.mount,
          type: relevantFs.type || 'unknown'
        };
      }
    } catch (siError) {
      // Fallback if systeminformation fails
      console.warn('Could not get storage info from systeminformation:', siError.message);
    }
    
    // Fallback: Calculate uploads directory size
    const uploadsPath = path.join(projectPath, 'uploads');
    let usedSpace = 0;
    if (fs.existsSync(uploadsPath)) {
      const files = fs.readdirSync(uploadsPath);
      files.forEach(file => {
        try {
          const filePath = path.join(uploadsPath, file);
          const fileStats = fs.statSync(filePath);
          if (fileStats.isFile()) {
            usedSpace += fileStats.size;
          }
        } catch (err) {
          // Ignore errors for individual files
        }
      });
    }

    return {
      total: {
        bytes: 0,
        mb: 0,
        gb: 0
      },
      used: {
        bytes: usedSpace,
        mb: Math.round(usedSpace / (1024 * 1024)),
        gb: Math.round((usedSpace / (1024 * 1024 * 1024)) * 100) / 100
      },
      free: {
        bytes: 0,
        mb: 0,
        gb: 0
      },
      usage_percent: 0,
      note: 'Storage metrics are limited. Only uploads directory size is calculated.'
    };
  } catch (error) {
    return {
      error: 'Could not retrieve storage information',
      message: error.message
    };
  }
};

/**
 * Check database health
 */
const getDatabaseHealth = async () => {
  try {
    const startTime = Date.now();
    await sequelize.authenticate();
    const responseTime = Date.now() - startTime;
    
    // Get connection pool info
    const pool = sequelize.connectionManager.pool;
    const poolInfo = {
      size: pool?.size || 0,
      available: pool?.available || 0,
      using: pool?.using || 0,
      waiting: pool?.waiting || 0
    };

    return {
      status: 'healthy',
      response_time_ms: responseTime,
      pool: poolInfo,
      dialect: sequelize.getDialect(),
      database: sequelize.config.database || 'unknown'
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message
    };
  }
};

/**
 * Check Redis health
 */
const getRedisHealth = async () => {
  try {
    const redisClient = getRedisClient();
    const startTime = Date.now();
    await redisClient.ping();
    const responseTime = Date.now() - startTime;
    
    // Get Redis info
    const info = await redisClient.info('server');
    const memoryInfo = await redisClient.info('memory');
    
    // Parse memory info
    let usedMemory = 0;
    let maxMemory = 0;
    if (memoryInfo) {
      const memoryLines = memoryInfo.split('\r\n');
      memoryLines.forEach(line => {
        if (line.startsWith('used_memory:')) {
          usedMemory = parseInt(line.split(':')[1]) || 0;
        }
        if (line.startsWith('maxmemory:')) {
          maxMemory = parseInt(line.split(':')[1]) || 0;
        }
      });
    }

    return {
      status: 'healthy',
      response_time_ms: responseTime,
      memory: {
        used: {
          bytes: usedMemory,
          mb: Math.round(usedMemory / (1024 * 1024) * 100) / 100
        },
        max: {
          bytes: maxMemory,
          mb: maxMemory > 0 ? Math.round(maxMemory / (1024 * 1024) * 100) / 100 : 'unlimited'
        }
      }
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message
    };
  }
};

/**
 * Get Node.js health information
 */
const getNodeHealth = () => {
  const uptime = process.uptime();
  const memoryUsage = process.memoryUsage();
  
  return {
    version: process.version,
    platform: process.platform,
    arch: process.arch,
    uptime: {
      seconds: Math.round(uptime),
      minutes: Math.round(uptime / 60),
      hours: Math.round((uptime / 3600) * 100) / 100,
      days: Math.round((uptime / 86400) * 100) / 100
    },
    memory: {
      rss: {
        bytes: memoryUsage.rss,
        mb: Math.round(memoryUsage.rss / (1024 * 1024) * 100) / 100
      },
      heap_total: {
        bytes: memoryUsage.heapTotal,
        mb: Math.round(memoryUsage.heapTotal / (1024 * 1024) * 100) / 100
      },
      heap_used: {
        bytes: memoryUsage.heapUsed,
        mb: Math.round(memoryUsage.heapUsed / (1024 * 1024) * 100) / 100
      },
      external: {
        bytes: memoryUsage.external,
        mb: Math.round(memoryUsage.external / (1024 * 1024) * 100) / 100
      }
    },
    pid: process.pid,
    env: process.env.NODE_ENV || 'development'
  };
};

/**
 * Get scalability information
 */
const getScalabilityInfo = async () => {
  try {
    const memory = getMemoryInfo();
    const cpu = await getCpuInfo();
    const nodeHealth = getNodeHealth();
    
    // Calculate scalability score (0-100)
    let scalabilityScore = 100;
    let scalabilityStatus = 'excellent';
    const issues = [];
    
    // Check memory
    if (memory.usage_percent > 90) {
      scalabilityScore -= 30;
      issues.push('Memory usage is critically high');
    } else if (memory.usage_percent > 75) {
      scalabilityScore -= 20;
      issues.push('Memory usage is high');
    } else if (memory.usage_percent > 50) {
      scalabilityScore -= 10;
      issues.push('Memory usage is moderate');
    }
    
    // Check CPU (with error handling)
    const cpuUsage = cpu?.usage?.average || cpu?.usage?.current || 0;
    const cpuCores = cpu?.cores || os.cpus().length;
    
    if (cpuUsage > 90) {
      scalabilityScore -= 30;
      issues.push('CPU usage is critically high');
    } else if (cpuUsage > 75) {
      scalabilityScore -= 20;
      issues.push('CPU usage is high');
    } else if (cpuUsage > 50) {
      scalabilityScore -= 10;
      issues.push('CPU usage is moderate');
    }
    
    // Check Node.js heap
    const heapUsagePercent = nodeHealth.memory.heap_total.bytes > 0 
      ? (nodeHealth.memory.heap_used.bytes / nodeHealth.memory.heap_total.bytes) * 100 
      : 0;
    if (heapUsagePercent > 90) {
      scalabilityScore -= 15;
      issues.push('Node.js heap usage is critically high');
    } else if (heapUsagePercent > 75) {
      scalabilityScore -= 10;
      issues.push('Node.js heap usage is high');
    }
    
    // Determine status
    if (scalabilityScore >= 80) {
      scalabilityStatus = 'excellent';
    } else if (scalabilityScore >= 60) {
      scalabilityStatus = 'good';
    } else if (scalabilityScore >= 40) {
      scalabilityStatus = 'moderate';
    } else if (scalabilityScore >= 20) {
      scalabilityStatus = 'poor';
    } else {
      scalabilityStatus = 'critical';
    }
    
    // Recommendations
    const recommendations = [];
    if (memory.usage_percent > 75) {
      recommendations.push('Consider increasing server RAM or optimizing memory usage');
    }
    if (cpuUsage > 75) {
      recommendations.push('Consider horizontal scaling (add more instances) or optimize CPU-intensive operations');
    }
    if (heapUsagePercent > 75) {
      recommendations.push('Consider increasing Node.js heap size with --max-old-space-size flag');
    }
    if (cpuCores < 4) {
      recommendations.push('Consider upgrading to a server with more CPU cores for better performance');
    }
    if (recommendations.length === 0) {
      recommendations.push('System is well-optimized for current load');
    }
    
    return {
      score: Math.max(0, Math.min(100, scalabilityScore)),
      status: scalabilityStatus,
      issues: issues.length > 0 ? issues : ['No critical issues detected'],
      recommendations,
      metrics: {
        memory_usage_percent: memory.usage_percent,
        cpu_usage_percent: Math.round(cpuUsage * 100) / 100,
        heap_usage_percent: Math.round(heapUsagePercent * 100) / 100,
        cpu_cores: cpuCores
      }
    };
  } catch (error) {
    return {
      score: 0,
      status: 'unknown',
      issues: ['Could not calculate scalability metrics'],
      recommendations: ['Check system health service'],
      error: error.message
    };
  }
};

/**
 * Get comprehensive health information
 */
const getHealthInfo = async () => {
  const [databaseHealth, redisHealth, cpu, storage, scalability] = await Promise.allSettled([
    getDatabaseHealth(),
    getRedisHealth(),
    getCpuInfo(),
    getStorageInfo(),
    getScalabilityInfo()
  ]);
  
  const memory = getMemoryInfo();
  const nodeHealth = getNodeHealth();
  
  // Extract values from settled promises
  const cpuInfo = cpu.status === 'fulfilled' ? cpu.value : { error: 'Could not retrieve CPU info' };
  const storageInfo = storage.status === 'fulfilled' ? storage.value : { error: 'Could not retrieve storage info' };
  const scalabilityInfo = scalability.status === 'fulfilled' ? scalability.value : { error: 'Could not calculate scalability' };
  
  // Determine overall health status
  let overallStatus = 'healthy';
  if (databaseHealth.status === 'rejected' || (databaseHealth.status === 'fulfilled' && databaseHealth.value.status === 'unhealthy')) {
    overallStatus = 'unhealthy';
  } else if (redisHealth.status === 'rejected' || (redisHealth.status === 'fulfilled' && redisHealth.value.status === 'unhealthy')) {
    overallStatus = 'degraded';
  } else if (scalability.status === 'critical' || scalability.status === 'poor') {
    overallStatus = 'degraded';
  }
  
  return {
    status: overallStatus,
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
    system: {
      memory,
      cpu: cpuInfo,
      storage: storageInfo,
      node: nodeHealth
    },
    services: {
      database: databaseHealth.status === 'fulfilled' ? databaseHealth.value : { status: 'unhealthy', error: databaseHealth.reason?.message },
      redis: redisHealth.status === 'fulfilled' ? redisHealth.value : { status: 'unhealthy', error: redisHealth.reason?.message }
    },
    scalability: scalabilityInfo,
    uptime: {
      system: {
        seconds: Math.round(os.uptime()),
        hours: Math.round((os.uptime() / 3600) * 100) / 100,
        days: Math.round((os.uptime() / 86400) * 100) / 100
      },
      node: nodeHealth.uptime
    }
  };
};

module.exports = {
  getHealthInfo,
  getMemoryInfo,
  getCpuInfo,
  getStorageInfo,
  getDatabaseHealth,
  getRedisHealth,
  getNodeHealth,
  getScalabilityInfo
};

