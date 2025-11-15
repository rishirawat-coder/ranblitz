/**
 * Currency Converter Utility
 * 
 * Converts plan prices (stored in USD) to provider-specific currencies:
 * - PayPal: USD (no conversion needed)
 * - Razorpay: INR
 * - Cashfree: INR
 * 
 * Uses live exchange rates from exchangerate.host API with fallback to static rates.
 */

const axios = require('axios');

// Exchange rate API configuration
// API: https://api.exchangerate.host/live
// Set EXCHANGE_RATE_API_KEY in .env file (optional, has default key)
const EXCHANGE_RATE_API = {
  baseUrl: 'https://api.exchangerate.host',
  accessKey: process.env.EXCHANGE_RATE_API_KEY || '0e093b539fb24076cfe98bdd20bdb6ad',
  cacheDuration: 60 * 60 * 1000, // 1 hour in milliseconds
  timeout: 5000 // API request timeout in milliseconds
};

// In-memory cache for exchange rates
let rateCache = {
  rates: {},
  timestamp: null
};

// Static exchange rates (fallback when API is unavailable)
// Updated to match approximate current rates
const STATIC_EXCHANGE_RATES = {
  USD: {
    INR: 88.7, // 1 USD = 88.7 INR (approximate, matches API default)
    EUR: 0.92,
    GBP: 0.79
  },
  INR: {
    USD: 1 / 88.7, // 1 INR = 0.01127 USD
    EUR: 0.92 / 88.7,
    GBP: 0.79 / 88.7
  },
  EUR: {
    USD: 1 / 0.92,
    INR: 88.7 / 0.92,
    GBP: 0.79 / 0.92
  },
  GBP: {
    USD: 1 / 0.79,
    INR: 88.7 / 0.79,
    EUR: 0.92 / 0.79
  }
};

// Provider-specific currency requirements
const PROVIDER_CURRENCIES = {
  paypal: 'USD',
  razorpay: 'INR',
  cashfree: 'INR'
};

/**
 * Get the required currency for a payment provider
 * @param {string} provider - Payment provider ('paypal', 'razorpay', 'cashfree')
 * @returns {string} Currency code (ISO 4217)
 */
function getProviderCurrency(provider) {
  const normalizedProvider = provider?.toLowerCase();
  return PROVIDER_CURRENCIES[normalizedProvider] || 'USD';
}

/**
 * Fetch live exchange rates from API
 * @param {string} fromCurrency - Source currency (default: USD)
 * @param {string} toCurrency - Target currency
 * @returns {Promise<number>} Exchange rate
 */
async function fetchLiveExchangeRate(fromCurrency = 'USD', toCurrency = 'INR') {
  try {
    // Check cache first
    const cacheKey = `${fromCurrency}_${toCurrency}`;
    const now = Date.now();
    
    if (rateCache.rates[cacheKey] && rateCache.timestamp && (now - rateCache.timestamp) < EXCHANGE_RATE_API.cacheDuration) {
      console.log(`Using cached exchange rate for ${fromCurrency} to ${toCurrency}: ${rateCache.rates[cacheKey]}`);
      return rateCache.rates[cacheKey];
    }

    // If converting from USD, use the API directly
    if (fromCurrency.toUpperCase() === 'USD') {
      const currencyCode = toCurrency.toUpperCase();
      const url = `${EXCHANGE_RATE_API.baseUrl}/live?access_key=${EXCHANGE_RATE_API.accessKey}&currencies=${currencyCode}&format=1`;
      
      const response = await axios.get(url, { timeout: EXCHANGE_RATE_API.timeout });
      
      if (response.data && response.data.success && response.data.quotes) {
        const quoteKey = `USD${currencyCode}`;
        const rate = parseFloat(response.data.quotes[quoteKey]);
        
        if (rate && !isNaN(rate)) {
          // Update cache
          rateCache.rates[cacheKey] = rate;
          rateCache.timestamp = now;
          
          console.log(`Fetched live exchange rate: 1 ${fromCurrency} = ${rate} ${toCurrency}`);
          return rate;
        }
      }
      
      throw new Error('Invalid response from exchange rate API');
    }
    
    // For non-USD conversions, convert via USD
    if (fromCurrency.toUpperCase() !== 'USD' && toCurrency.toUpperCase() !== 'USD') {
      const fromToUSD = await fetchLiveExchangeRate('USD', fromCurrency);
      const usdToTo = await fetchLiveExchangeRate('USD', toCurrency);
      return usdToTo / fromToUSD;
    }
    
    // Converting to USD - need to get rate from API for fromCurrency to USD
    // Since API only supports USD as base, we need to fetch USD to fromCurrency and invert
    if (toCurrency.toUpperCase() === 'USD') {
      const usdToFrom = await fetchLiveExchangeRate('USD', fromCurrency);
      return 1 / usdToFrom; // Inverse: if 1 USD = X fromCurrency, then 1 fromCurrency = 1/X USD
    }
    
    throw new Error(`Unsupported currency conversion: ${fromCurrency} to ${toCurrency}`);
  } catch (error) {
    console.error('Error fetching live exchange rate:', error.message);
    throw error;
  }
}

/**
 * Convert amount from one currency to another
 * @param {number} amount - Amount to convert
 * @param {string} fromCurrency - Source currency code (ISO 4217)
 * @param {string} toCurrency - Target currency code (ISO 4217)
 * @param {boolean} useLiveRates - Whether to use live exchange rates (default: true)
 * @returns {Promise<number>} Converted amount
 */
async function convertCurrency(amount, fromCurrency, toCurrency, useLiveRates = true) {
  // If same currency, no conversion needed
  if (fromCurrency === toCurrency) {
    return parseFloat(amount);
  }

  // Normalize currency codes
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();

  let rate;
  
  // Try to fetch live rates first
  if (useLiveRates) {
    try {
      rate = await fetchLiveExchangeRate(from, to);
    } catch (error) {
      console.warn(`Failed to fetch live exchange rate, falling back to static rate: ${error.message}`);
      // Fallback to static rates
      useLiveRates = false;
    }
  }

  // Use static exchange rates if live rates failed or disabled
  if (!useLiveRates) {
    if (STATIC_EXCHANGE_RATES[from] && STATIC_EXCHANGE_RATES[from][to]) {
      rate = STATIC_EXCHANGE_RATES[from][to];
      console.log(`Using static exchange rate: 1 ${from} = ${rate} ${to}`);
    } else if (from !== 'USD' && to !== 'USD') {
      // If direct conversion not available, try via USD
      const toUSD = await convertCurrency(amount, from, 'USD', false);
      return await convertCurrency(toUSD, 'USD', to, false);
    } else {
      throw new Error(`Exchange rate not available for ${from} to ${to}`);
    }
  }

  const convertedAmount = parseFloat(amount) * rate;
  
  // Round to 2 decimal places
  return Math.round(convertedAmount * 100) / 100;
}

/**
 * Convert plan price to provider-specific currency
 * @param {number} amount - Amount in plan's base currency (USD)
 * @param {string} provider - Payment provider ('paypal', 'razorpay', 'cashfree')
 * @param {string} planCurrency - Plan's currency (default: 'USD')
 * @returns {Promise<Object>} { amount: converted amount, currency: provider currency }
 */
async function convertForProvider(amount, provider, planCurrency = 'USD') {
  const providerCurrency = getProviderCurrency(provider);
  
  // If plan currency matches provider currency, no conversion needed
  if (planCurrency.toUpperCase() === providerCurrency.toUpperCase()) {
    return {
      amount: parseFloat(amount),
      currency: providerCurrency,
      originalAmount: parseFloat(amount),
      originalCurrency: planCurrency,
      exchangeRate: 1.0,
      converted: false
    };
  }

  // Convert to provider currency
  const convertedAmount = await convertCurrency(amount, planCurrency, providerCurrency);
  const exchangeRate = convertedAmount / parseFloat(amount);

  return {
    amount: convertedAmount,
    currency: providerCurrency,
    originalAmount: parseFloat(amount),
    originalCurrency: planCurrency,
    exchangeRate: exchangeRate,
    converted: true
  };
}

/**
 * Get exchange rate between two currencies
 * @param {string} fromCurrency - Source currency
 * @param {string} toCurrency - Target currency
 * @param {boolean} useLiveRates - Whether to use live exchange rates (default: true)
 * @returns {Promise<number>} Exchange rate
 */
async function getExchangeRate(fromCurrency, toCurrency, useLiveRates = true) {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();

  if (from === to) return 1.0;

  // Try to fetch live rate
  if (useLiveRates) {
    try {
      return await fetchLiveExchangeRate(from, to);
    } catch (error) {
      console.warn(`Failed to fetch live exchange rate, using static rate: ${error.message}`);
    }
  }

  // Fallback to static rates
  if (STATIC_EXCHANGE_RATES[from] && STATIC_EXCHANGE_RATES[from][to]) {
    return STATIC_EXCHANGE_RATES[from][to];
  }

  // Try via USD
  if (from !== 'USD' && to !== 'USD') {
    const fromToUSD = await getExchangeRate(from, 'USD', false);
    const usdToTo = await getExchangeRate('USD', to, false);
    return fromToUSD * usdToTo;
  }

  throw new Error(`Exchange rate not available for ${from} to ${to}`);
}

/**
 * Update static exchange rates (for manual updates)
 * @param {string} fromCurrency - Source currency
 * @param {string} toCurrency - Target currency
 * @param {number} rate - Exchange rate
 */
function updateExchangeRate(fromCurrency, toCurrency, rate) {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();

  if (!STATIC_EXCHANGE_RATES[from]) {
    STATIC_EXCHANGE_RATES[from] = {};
  }

  STATIC_EXCHANGE_RATES[from][to] = parseFloat(rate);

  // Update reverse rate
  if (!STATIC_EXCHANGE_RATES[to]) {
    STATIC_EXCHANGE_RATES[to] = {};
  }
  STATIC_EXCHANGE_RATES[to][from] = 1 / parseFloat(rate);
}

/**
 * Clear the exchange rate cache (useful for testing or forcing refresh)
 */
function clearRateCache() {
  rateCache = {
    rates: {},
    timestamp: null
  };
  console.log('Exchange rate cache cleared');
}

module.exports = {
  convertCurrency,
  convertForProvider,
  getProviderCurrency,
  getExchangeRate,
  updateExchangeRate,
  clearRateCache,
  fetchLiveExchangeRate,
  PROVIDER_CURRENCIES,
  STATIC_EXCHANGE_RATES
};

