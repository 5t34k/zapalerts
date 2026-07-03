/**
 * Exchange rate service — fetches BTC/fiat rates, caches in localStorage.
 *
 * Rate is stored as "sats per 1 fiat unit" so conversions are:
 *   satsToFiat(sats) = sats / rate
 *   fiatToSats(fiat) = Math.round(fiat * rate)
 *
 * Only app.html sets up a 15-minute refresh interval that calls APIs.
 * Widget pages call getRate() which reads from the localStorage cache
 * without making any API calls.
 */

const ExchangeRate = {
    rate: null,
    currency: null,
    lastFetched: null,
    _refreshInterval: null,

    /**
     * Get the current exchange rate (sats per 1 fiat unit).
     * Checks localStorage cache first; only fetches from APIs if stale or missing.
     * Returns the rate or null if unavailable.
     */
    async getRate(currency) {
        if (!currency || currency === 'sats') return null;

        // Check localStorage cache
        const cached = this._loadCache();
        if (cached && cached.currency === currency) {
            const age = Date.now() - cached.lastFetched;
            if (age < CONSTANTS.EXCHANGE_RATE_REFRESH_INTERVAL) {
                this.rate = cached.rate;
                this.currency = cached.currency;
                this.lastFetched = cached.lastFetched;
                return this.rate;
            }
        }

        // Cache is stale or missing — fetch from APIs
        const rate = await this._fetchRate(currency);
        if (rate !== null) {
            this.rate = rate;
            this.currency = currency;
            this.lastFetched = Date.now();
            this._saveCache();
            return this.rate;
        }

        // All APIs failed — use last known cached rate if available
        if (cached && cached.currency === currency) {
            this.rate = cached.rate;
            this.currency = cached.currency;
            this.lastFetched = cached.lastFetched;
            return this.rate;
        }

        return null;
    },

    /**
     * Convert sats to fiat amount.
     */
    satsToFiat(sats) {
        if (!this.rate) return null;
        return sats / this.rate;
    },

    /**
     * Convert fiat amount to sats.
     */
    fiatToSats(fiatAmount) {
        if (!this.rate) return null;
        return Math.round(fiatAmount * this.rate);
    },

    /**
     * Validate a claimed fiat amount against actual sats.
     * Returns true if the claim is within tolerance.
     */
    validateFiatClaim(claimedFiat, actualSats) {
        if (!this.rate) return false;
        const computedFiat = this.satsToFiat(actualSats);
        if (computedFiat === 0) return claimedFiat === 0;
        const diff = Math.abs(claimedFiat - computedFiat) / computedFiat;
        return diff <= (CONSTANTS.FIAT_TOLERANCE_PERCENT / 100);
    },

    /**
     * Load rate from localStorage cache only (synchronous, no API calls).
     * Used by widgets so they never fetch — app.html is the sole source of truth.
     */
    loadCachedRate(currency) {
        if (!currency || currency === 'sats') return null;
        const cached = this._loadCache();
        if (cached && cached.currency === currency && cached.rate) {
            this.rate = cached.rate;
            this.currency = cached.currency;
            this.lastFetched = cached.lastFetched;
            return this.rate;
        }
        return null;
    },

    /**
     * Publish the current rate via SyncBus so widgets update in real time.
     * Called by app.html after each successful fetch.
     */
    broadcastRate() {
        if (this.rate && typeof SyncBus !== 'undefined') {
            SyncBus.publish('exchange-rate', {
                rate: this.rate,
                currency: this.currency,
                lastFetched: this.lastFetched,
            });
            // Also publish currency-config so widgets can re-render
            SyncBus.publish('currency-config', {
                displayCurrency: this.currency,
                rate: this.rate,
                currency: this.currency,
                lastFetched: this.lastFetched,
            });
        }
    },

    /**
     * Start the 15-minute auto-refresh interval (app.html only).
     */
    startAutoRefresh(currency) {
        this.stopAutoRefresh();
        if (!currency || currency === 'sats') return;
        this._refreshInterval = setInterval(async () => {
            await this.getRate(currency);
            this.broadcastRate();
        }, CONSTANTS.EXCHANGE_RATE_REFRESH_INTERVAL);
    },

    /**
     * Stop the auto-refresh interval.
     */
    stopAutoRefresh() {
        if (this._refreshInterval) {
            clearInterval(this._refreshInterval);
            this._refreshInterval = null;
        }
    },

    /**
     * Fetch BTC price from multiple APIs and average the results.
     * Returns sats per 1 fiat unit, or null on failure.
     */
    async _fetchRate(currency) {
        const fetchers = [
            this._fetchCoinGecko(currency),
            this._fetchCoinbase(currency),
        ];

        const results = await Promise.allSettled(fetchers);
        const prices = [];

        for (const result of results) {
            if (result.status === 'fulfilled' && result.value !== null) {
                prices.push(result.value);
            }
        }

        if (prices.length === 0) {
            console.warn('[ExchangeRate] All API fetches failed');
            return null;
        }

        // Average BTC prices, then convert to sats-per-fiat-unit
        const avgBtcPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
        // 1 BTC = 100,000,000 sats. If BTC = $68,000, then 1 USD = 100M / 68000 ≈ 1471 sats
        const satsPerFiat = 100_000_000 / avgBtcPrice;
        return satsPerFiat;
    },

    /**
     * Fetch BTC price from CoinGecko (price of 1 BTC in fiat).
     */
    async _fetchCoinGecko(currency) {
        try {
            const cur = currency.toLowerCase();
            const resp = await fetch(
                `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=${cur}`
            );
            if (!resp.ok) return null;
            const data = await resp.json();
            return data?.bitcoin?.[cur] ?? null;
        } catch (err) {
            console.warn('[ExchangeRate] CoinGecko fetch failed:', err.message);
            return null;
        }
    },

    /**
     * Fetch BTC price from Coinbase (price of 1 BTC in fiat).
     */
    async _fetchCoinbase(currency) {
        try {
            const cur = currency.toUpperCase();
            const resp = await fetch(
                `https://api.coinbase.com/v2/prices/BTC-${cur}/spot`
            );
            if (!resp.ok) return null;
            const data = await resp.json();
            const price = parseFloat(data?.data?.amount);
            return isNaN(price) ? null : price;
        } catch (err) {
            console.warn('[ExchangeRate] Coinbase fetch failed:', err.message);
            return null;
        }
    },

    _loadCache() {
        try {
            const raw = localStorage.getItem(CONSTANTS.STORAGE_KEYS.EXCHANGE_RATE);
            if (!raw) return null;
            return JSON.parse(raw);
        } catch (err) {
            console.warn('[ExchangeRate] Failed to load cache:', err.message);
            return null;
        }
    },

    _saveCache() {
        try {
            localStorage.setItem(CONSTANTS.STORAGE_KEYS.EXCHANGE_RATE, JSON.stringify({
                rate: this.rate,
                currency: this.currency,
                lastFetched: this.lastFetched,
            }));
        } catch (err) {
            console.warn('[ExchangeRate] Failed to save cache:', err.message);
        }
    },
};

window.ExchangeRate = ExchangeRate;
