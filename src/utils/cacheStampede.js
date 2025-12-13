/**
 * Cache Stampede Protection Utility
 * Prevents multiple concurrent requests from hitting the database
 * when cache expires simultaneously
 */

const { getRedisClient } = require('../loaders/redis');

// In-memory lock store (faster than Redis for very short locks)
const inMemoryLocks = new Map();

/**
 * Acquire a lock for cache regeneration
 * Uses both in-memory and Redis locks for redundancy
 * @param {string} key - Cache key
 * @param {number} lockTTL - Lock time-to-live in milliseconds (default: 5000ms)
 * @returns {Promise<boolean>} True if lock acquired, false otherwise
 */
const acquireLock = async (key, lockTTL = 5000) => {
  const lockKey = `lock:${key}`;
  const now = Date.now();
  
  // Check in-memory lock first (fastest)
  const inMemoryLock = inMemoryLocks.get(lockKey);
  if (inMemoryLock && inMemoryLock > now) {
    return false; // Lock already held
  }
  
  // Try to acquire Redis lock
  try {
    const redisClient = getRedisClient();
    // Use SET NX EX for atomic lock acquisition
    const result = await redisClient.set(
      lockKey,
      '1',
      {
        NX: true, // Only set if not exists
        EX: Math.ceil(lockTTL / 1000) // Convert to seconds
      }
    );
    
    if (result === 'OK') {
      // Lock acquired, store in-memory too
      inMemoryLocks.set(lockKey, now + lockTTL);
      // Clean up in-memory lock after TTL
      setTimeout(() => inMemoryLocks.delete(lockKey), lockTTL);
      return true;
    }
    
    return false; // Lock already held by another process
  } catch (error) {
    // Redis failed, use in-memory lock only
    if (!inMemoryLock || inMemoryLock <= now) {
      inMemoryLocks.set(lockKey, now + lockTTL);
      setTimeout(() => inMemoryLocks.delete(lockKey), lockTTL);
      return true;
    }
    return false;
  }
};

/**
 * Release a lock
 * @param {string} key - Cache key
 */
const releaseLock = async (key) => {
  const lockKey = `lock:${key}`;
  
  // Remove in-memory lock
  inMemoryLocks.delete(lockKey);
  
  // Remove Redis lock
  try {
    const redisClient = getRedisClient();
    await redisClient.del(lockKey);
  } catch (error) {
    // Ignore Redis errors
  }
};

/**
 * Execute a function with cache stampede protection
 * Only one request will execute the function, others will wait for cache
 * @param {string} cacheKey - Cache key
 * @param {Function} fetchFn - Function to fetch data if cache miss
 * @param {number} lockTTL - Lock time-to-live in milliseconds
 * @returns {Promise<any>} Cached or freshly fetched data
 */
const withStampedeProtection = async (cacheKey, fetchFn, lockTTL = 5000) => {
  // Try to acquire lock
  const lockAcquired = await acquireLock(cacheKey, lockTTL);
  
  if (!lockAcquired) {
    // Another request is already fetching, wait and check cache
    // Exponential backoff: 50ms, 100ms, 200ms, 400ms
    const retries = [50, 100, 200, 400];
    
    for (const delay of retries) {
      await new Promise(resolve => setTimeout(resolve, delay));
      
      try {
        const redisClient = getRedisClient();
        const cached = await Promise.race([
          redisClient.get(cacheKey),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('timeout')), 10)
          )
        ]);
        
        if (cached) {
          try {
            return JSON.parse(cached);
          } catch (e) {
            // Invalid JSON, continue waiting
          }
        }
      } catch (error) {
        // Redis error or timeout, continue waiting
      }
    }
    
    // Still no cache after retries, fetch anyway (fallback)
    // This prevents infinite waiting
    const data = await fetchFn();
    return data;
  }
  
  // We have the lock, fetch data
  try {
    const data = await fetchFn();
    return data;
  } finally {
    // Always release lock
    await releaseLock(cacheKey);
  }
};

module.exports = {
  acquireLock,
  releaseLock,
  withStampedeProtection
};

