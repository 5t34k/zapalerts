/**
 * Nostr profile fetching and caching
 */

const Profiles = {
    cache: new Map(),
    pendingRequests: new Map(),
    CACHE_DURATION: 30 * 60 * 1000, // 30 minutes
    FALLBACK_CACHE_DURATION: 2 * 60 * 1000, // 2 minutes for fallbacks (retry sooner)

    /**
     * Get a profile from cache or fetch it
     * @param {string} pubkey - The hex pubkey to fetch
     * @param {SimplePool} relayPool - The nostr-tools SimplePool instance
     * @param {string[]} relays - Array of relay URLs to query
     */
    async get(pubkey, relayPool, relays) {
        // Check cache first
        const cached = this.cache.get(pubkey);
        if (cached) {
            const cacheDuration = cached.isFallback ? this.FALLBACK_CACHE_DURATION : this.CACHE_DURATION;
            if (Date.now() - cached.fetchedAt < cacheDuration) {
                return cached;
            }
        }

        // Check if there's already a pending request
        if (this.pendingRequests.has(pubkey)) {
            return this.pendingRequests.get(pubkey);
        }

        // Fetch from relays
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
                resolve(profile);
            };

            // Overall timeout - 8 seconds max (hard limit)
            const timeout = setTimeout(() => finalize('timeout'), 8000);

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
                                }, 2000);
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
        for (const [pubkey, profile] of this.cache.entries()) {
            const duration = profile.isFallback ? this.FALLBACK_CACHE_DURATION : this.CACHE_DURATION;
            if (now - profile.fetchedAt >= duration) {
                this.cache.delete(pubkey);
            }
        }
    }
};

// Make available globally
window.Profiles = Profiles;

// Cleanup cache periodically
setInterval(() => Profiles.cleanupCache(), 5 * 60 * 1000);
