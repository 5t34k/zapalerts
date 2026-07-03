/**
 * Nostr profile fetching and caching
 * LRU in-memory cache + IndexedDB persistence
 */

/**
 * Simple LRU cache using Map insertion order.
 * Delete + re-set on access moves entry to end (most recent).
 * Evicts oldest when at capacity.
 */
class LRUCache {
    constructor(maxSize = 500) {
        this._map = new Map();
        this._maxSize = maxSize;
    }
    get(key) {
        if (!this._map.has(key)) return undefined;
        const value = this._map.get(key);
        // Move to end (most recently used)
        this._map.delete(key);
        this._map.set(key, value);
        return value;
    }
    set(key, value) {
        if (this._map.has(key)) this._map.delete(key);
        this._map.set(key, value);
        // Evict oldest if over capacity
        if (this._map.size > this._maxSize) {
            const oldest = this._map.keys().next().value;
            this._map.delete(oldest);
        }
    }
    has(key) { return this._map.has(key); }
    delete(key) { return this._map.delete(key); }
    clear() { this._map.clear(); }
    get size() { return this._map.size; }
    entries() { return this._map.entries(); }
}

const Profiles = {
    cache: new LRUCache(500),
    pendingRequests: new Map(),
    CACHE_DURATION: CONSTANTS.PROFILE_CACHE_DURATION,
    FALLBACK_CACHE_DURATION: CONSTANTS.PROFILE_FALLBACK_CACHE_DURATION,

    /**
     * Get a profile from cache or fetch it
     * @param {string} pubkey - The hex pubkey to fetch
     * @param {SimplePool} relayPool - The nostr-tools SimplePool instance
     * @param {string[]} relays - Array of relay URLs to query
     */
    async get(pubkey, relayPool, relays) {
        // 1. Check in-memory LRU
        const cached = this.cache.get(pubkey);
        if (cached) {
            const cacheDuration = cached.isFallback ? this.FALLBACK_CACHE_DURATION : this.CACHE_DURATION;
            if (Date.now() - cached.fetchedAt < cacheDuration) {
                return cached;
            }
            // Stale in LRU — return it, refresh in background
            this._refreshInBackground(pubkey, relayPool, relays);
            return cached;
        }

        // 2. Check IndexedDB
        const idbProfile = await this._loadFromIDB(pubkey);
        if (idbProfile) {
            this.cache.set(pubkey, idbProfile);
            const cacheDuration = idbProfile.isFallback ? this.FALLBACK_CACHE_DURATION : this.CACHE_DURATION;
            if (Date.now() - idbProfile.fetchedAt < cacheDuration) {
                return idbProfile;
            }
            // Stale in IDB — return it, refresh in background
            this._refreshInBackground(pubkey, relayPool, relays);
            return idbProfile;
        }

        // 3. Fetch from relays
        if (this.pendingRequests.has(pubkey)) {
            return this.pendingRequests.get(pubkey);
        }

        const fetchPromise = this.fetchProfile(pubkey, relayPool, relays);
        this.pendingRequests.set(pubkey, fetchPromise);

        try {
            const profile = await fetchPromise;
            this.pendingRequests.delete(pubkey);
            return profile;
        } catch (error) {
            this.pendingRequests.delete(pubkey);
            throw error;
        }
    },

    /**
     * Refresh a profile in the background (non-blocking)
     */
    _refreshInBackground(pubkey, relayPool, relays) {
        if (this.pendingRequests.has(pubkey)) return;
        const fetchPromise = this.fetchProfile(pubkey, relayPool, relays);
        this.pendingRequests.set(pubkey, fetchPromise);
        fetchPromise
            .then(() => this.pendingRequests.delete(pubkey))
            .catch(() => this.pendingRequests.delete(pubkey));
    },

    /**
     * Fetch a profile from relays
     * @param {string} pubkey - The hex pubkey to fetch
     * @param {SimplePool} relayPool - The nostr-tools SimplePool instance
     * @param {string[]} relays - Array of relay URLs to query
     */
    async fetchProfile(pubkey, relayPool, relays) {
        const shortPubkey = pubkey.slice(0, 8);

        // If no relays provided, return fallback immediately
        if (!relays || relays.length === 0) {
            return this.createFallbackProfile(pubkey);
        }

        return new Promise((resolve) => {
            let resolved = false;
            let bestProfile = null;
            let bestCreatedAt = 0;
            let sub = null;
            let eoseCount = 0;
            let graceTimeout = null;
            const totalRelays = relays.length;

            const finalize = (reason) => {
                if (resolved) return;
                resolved = true;
                if (graceTimeout) clearTimeout(graceTimeout);
                if (sub) sub.close();
                const profile = bestProfile || this.createFallbackProfile(pubkey);
                this.cache.set(pubkey, profile);
                this._saveToIDB(profile);
                resolve(profile);
            };

            // Overall timeout - 8 seconds max (hard limit)
            const timeout = setTimeout(() => finalize('timeout'), CONSTANTS.PROFILE_FETCH_TIMEOUT);

            try {
                sub = relayPool.subscribeMany(
                    relays,
                    [{
                        kinds: [0],
                        authors: [pubkey],
                        limit: 1
                    }],
                    {
                        onevent: (event) => {
                            // Keep the most recent profile (highest created_at)
                            if (event.created_at > bestCreatedAt) {
                                bestCreatedAt = event.created_at;
                                bestProfile = this.parseProfile(pubkey, event);
                                }
                        },
                        oneose: () => {
                            eoseCount++;

                            if (eoseCount >= totalRelays) {
                                // All relays have reported - wait 500ms for stragglers then finalize
                                if (graceTimeout) clearTimeout(graceTimeout);
                                graceTimeout = setTimeout(() => {
                                    clearTimeout(timeout);
                                    finalize('all-eose');
                                }, 500);
                            } else if (eoseCount === 1) {
                                // First EOSE - start 2 second grace period for other relays
                                graceTimeout = setTimeout(() => {
                                    clearTimeout(timeout);
                                    finalize('first-eose-grace');
                                }, CONSTANTS.PROFILE_EOSE_GRACE_PERIOD);
                            }
                        }
                    }
                );
            } catch (error) {
                clearTimeout(timeout);
                if (graceTimeout) clearTimeout(graceTimeout);
                finalize('error');
            }
        });
    },

    /**
     * Parse a kind 0 event into a profile object
     */
    parseProfile(pubkey, event) {
        try {
            const content = JSON.parse(event.content);
            return {
                pubkey,
                name: content.name || content.username || null,
                displayName: content.display_name || content.displayName || null,
                picture: content.picture || content.image || null,
                nip05: content.nip05 || null,
                about: content.about || null,
                lud16: content.lud16 || null,
                lud06: content.lud06 || null,
                fetchedAt: Date.now(),
                raw: content
            };
        } catch (error) {
            console.error('Error parsing profile:', error);
            return this.createFallbackProfile(pubkey);
        }
    },

    /**
     * Create a fallback profile when fetch fails
     */
    createFallbackProfile(pubkey) {
        const npub = Utils.hexToNpub(pubkey);
        return {
            pubkey,
            name: null,
            displayName: null,
            picture: null,
            nip05: null,
            about: null,
            lud16: null,
            lud06: null,
            fetchedAt: Date.now(),
            raw: null,
            isFallback: true
        };
    },

    /**
     * Get display name for a profile
     */
    getDisplayName(profile) {
        if (!profile) return 'Anonymous';

        if (profile.displayName) return profile.displayName;
        if (profile.name) return profile.name;

        const npub = Utils.hexToNpub(profile.pubkey);
        return npub ? Utils.truncateNpub(npub) : Utils.truncateHex(profile.pubkey);
    },

    /**
     * Clear cache
     */
    clearCache() {
        this.cache.clear();
    },

    /**
     * Remove expired entries from cache
     */
    cleanupCache() {
        const now = Date.now();
        const expired = [];
        for (const [pubkey, profile] of this.cache.entries()) {
            const duration = profile.isFallback ? this.FALLBACK_CACHE_DURATION : this.CACHE_DURATION;
            if (now - profile.fetchedAt >= duration) {
                expired.push(pubkey);
            }
        }
        for (const key of expired) {
            this.cache.delete(key);
        }
    },

    // ── IndexedDB persistence ────────────────────────────────────────

    /**
     * Load a profile from IndexedDB
     */
    async _loadFromIDB(pubkey) {
        const db = History.db;
        if (!db) return null;
        try {
            return new Promise((resolve, reject) => {
                const tx = db.transaction([History.PROFILES_STORE], 'readonly');
                const store = tx.objectStore(History.PROFILES_STORE);
                const request = store.get(pubkey);
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => { console.warn('IDB profile load error:', request.error); resolve(null); };
            });
        } catch (e) { console.warn('IDB profile load failed:', e); return null; }
    },

    /**
     * Save a profile to IndexedDB
     */
    _saveToIDB(profile) {
        const db = History.db;
        if (!db) return;
        try {
            const record = {
                pubkey: profile.pubkey,
                name: profile.name,
                displayName: profile.displayName,
                picture: profile.picture,
                nip05: profile.nip05,
                fetchedAt: profile.fetchedAt,
                isFallback: profile.isFallback || false
            };
            const tx = db.transaction([History.PROFILES_STORE], 'readwrite');
            const store = tx.objectStore(History.PROFILES_STORE);
            store.put(record);
        } catch (e) { console.warn('IDB profile save failed:', e); }
    }
};

// Make available globally
window.Profiles = Profiles;

// Cleanup cache periodically
setInterval(() => Profiles.cleanupCache(), 5 * 60 * 1000);
