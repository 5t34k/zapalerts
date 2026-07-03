/**
 * Zap history logging with IndexedDB
 */

const History = {
    db: null,
    DB_NAME: CONSTANTS.DB_NAME,
    DB_VERSION: CONSTANTS.DB_VERSION,
    ZAPS_STORE: CONSTANTS.DB_STORE_ZAPS,
    PROFILES_STORE: CONSTANTS.DB_STORE_PROFILES,
    MEDIA_STORE: CONSTANTS.DB_STORE_MEDIA,

    /**
     * Initialize the database
     */
    async init() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

            request.onerror = () => {
                console.error('Failed to open IndexedDB:', request.error);
                reject(request.error);
            };

            request.onsuccess = () => {
                this.db = request.result;
                resolve();
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                const oldVersion = event.oldVersion;

                if (oldVersion < 1) {
                    // v1: zaps store
                    const zapsStore = db.createObjectStore(this.ZAPS_STORE, {
                        keyPath: 'eventId'
                    });
                    zapsStore.createIndex('timestamp', 'timestamp', { unique: false });
                    zapsStore.createIndex('senderPubkey', 'senderPubkey', { unique: false });
                    zapsStore.createIndex('recipientPubkey', 'recipientPubkey', { unique: false });
                    zapsStore.createIndex('amountSats', 'amountSats', { unique: false });
                }

                if (oldVersion < 2) {
                    // v2: profiles store
                    if (!db.objectStoreNames.contains(this.PROFILES_STORE)) {
                        const profilesStore = db.createObjectStore(this.PROFILES_STORE, {
                            keyPath: 'pubkey'
                        });
                        profilesStore.createIndex('fetchedAt', 'fetchedAt', { unique: false });
                    }
                }

                if (oldVersion < 3) {
                    // v3: media store (uploaded images, sounds as Blobs)
                    db.createObjectStore(this.MEDIA_STORE, { keyPath: 'key' });
                }
            };
        });
    },

    /**
     * Log a zap to history
     */
    async logZap(zapData, tierMatched, senderProfile) {
        if (!this.db) {
            console.warn('Database not initialized');
            return false;
        }

        const record = {
            eventId: zapData.eventId,
            timestamp: zapData.timestamp,
            amountSats: zapData.amountSats,
            senderPubkey: zapData.senderPubkey,
            senderName: senderProfile ? Profiles.getDisplayName(senderProfile) : null,
            senderPicture: senderProfile?.picture || null,
            recipientPubkey: zapData.recipientPubkey,
            message: zapData.message,
            isTest: zapData.isTest || false,
            tierMatched: tierMatched,
            fiatAmount: zapData.fiatAmount ?? null,
            fiatCurrency: zapData.fiatCurrency ?? null,
            exchangeRate: zapData.exchangeRate ?? null,
            fiatFromDonor: zapData.fiatFromDonor ?? false,
            raw: zapData
        };

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readwrite');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const request = store.put(record);

            request.onsuccess = () => resolve(true);
            request.onerror = () => {
                console.error('Failed to log zap:', request.error);
                reject(request.error);
            };
        });
    },

    /**
     * Get recent zaps
     */
    async getRecentZaps(limit = 50) {
        if (!this.db) return [];

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readonly');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const index = store.index('timestamp');
            const request = index.openCursor(null, 'prev');

            const results = [];
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor && results.length < limit) {
                    results.push(cursor.value);
                    cursor.continue();
                } else {
                    resolve(results);
                }
            };

            request.onerror = () => reject(request.error);
        });
    },

    /**
     * Get total zap amount for a session/time period
     */
    async getTotalSats(since = 0) {
        if (!this.db) return 0;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readonly');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const index = store.index('timestamp');
            const range = IDBKeyRange.lowerBound(since);
            const request = index.openCursor(range);

            let total = 0;
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    total += cursor.value.amountSats || 0;
                    cursor.continue();
                } else {
                    resolve(total);
                }
            };

            request.onerror = () => reject(request.error);
        });
    },

    /**
     * Get total fiat amount for a session/time period
     * Skips records with null fiatAmount. Returns 0 if no fiat data.
     */
    async getTotalFiat(since = 0) {
        if (!this.db) return 0;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readonly');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const index = store.index('timestamp');
            const range = IDBKeyRange.lowerBound(since);
            const request = index.openCursor(range);

            let total = 0;
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    if (cursor.value.fiatAmount != null) {
                        total += cursor.value.fiatAmount;
                    }
                    cursor.continue();
                } else {
                    resolve(total);
                }
            };

            request.onerror = () => reject(request.error);
        });
    },

    /**
     * Get top zappers
     */
    async getTopZappers(limit = 10, since = 0) {
        if (!this.db) return [];

        const zaps = await this.getRecentZaps(1000);
        const filtered = since > 0 ? zaps.filter(z => z.timestamp >= since) : zaps;

        // Aggregate by sender
        const totals = new Map();
        for (const zap of filtered) {
            const key = zap.senderPubkey;
            if (!key) continue;

            const existing = totals.get(key) || {
                pubkey: key,
                name: zap.senderName,
                picture: zap.senderPicture,
                totalSats: 0,
                zapCount: 0
            };

            existing.totalSats += zap.amountSats || 0;
            existing.zapCount += 1;
            totals.set(key, existing);
        }

        // Sort by total and return top N
        return Array.from(totals.values())
            .sort((a, b) => b.totalSats - a.totalSats)
            .slice(0, limit);
    },

    /**
     * Get all zaps since a given timestamp, sorted chronologically
     */
    async getZapsSince(since) {
        if (!this.db) return [];

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readonly');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const index = store.index('timestamp');
            const range = IDBKeyRange.lowerBound(since);
            const request = index.openCursor(range);

            const results = [];
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    results.push(cursor.value);
                    cursor.continue();
                } else {
                    resolve(results);
                }
            };

            request.onerror = () => reject(request.error);
        });
    },

    /**
     * Clear all history
     */
    async clearHistory() {
        if (!this.db) return;

        return new Promise((resolve, reject) => {
            const transaction = this.db.transaction([this.ZAPS_STORE], 'readwrite');
            const store = transaction.objectStore(this.ZAPS_STORE);
            const request = store.clear();

            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });
    }
};

// Make available globally
window.History = History;
