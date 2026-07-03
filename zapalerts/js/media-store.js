/**
 * MediaStore — IndexedDB-backed storage for uploaded media (images, sounds).
 * Replaces inline base64 data URLs in settings with short `media:` reference keys.
 * Uses History.db for the IDB connection (shared database, 'media' object store).
 */

const MediaStore = {
    /** Blob URL cache: media key → blob URL (created once per session, reused) */
    _cache: new Map(),

    STORE: CONSTANTS.DB_STORE_MEDIA,

    /**
     * Get the IDB database handle, waiting for History.init() if needed
     */
    _getDb() {
        return History.db;
    },

    /**
     * Generate a media key
     * @param {string} ownerId - e.g. tier ID, 'palindrome', 'takeover-0'
     * @param {string} type - e.g. 'image', 'sound', 'bgimage'
     */
    makeKey(ownerId, type) {
        return `media:${ownerId}:${type}`;
    },

    /**
     * Check if a string is a media key
     */
    isMediaKey(str) {
        return typeof str === 'string' && str.startsWith('media:');
    },

    /**
     * Store a Blob in IDB
     * @param {string} key - media key (from makeKey)
     * @param {Blob} blob - the file blob
     * @param {object} [meta] - optional metadata { name, type, size }
     */
    async store(key, blob, meta = {}) {
        const db = this._getDb();
        if (!db) throw new Error('Database not initialized');

        // Invalidate cached blob URL so resolve() returns the new blob
        if (this._cache.has(key)) {
            URL.revokeObjectURL(this._cache.get(key));
            this._cache.delete(key);
        }

        const record = {
            key,
            blob,
            name: meta.name || '',
            type: meta.type || blob.type || '',
            size: meta.size || blob.size || 0,
            storedAt: Date.now()
        };

        return new Promise((resolve, reject) => {
            const tx = db.transaction([this.STORE], 'readwrite');
            const store = tx.objectStore(this.STORE);
            const request = store.put(record);
            request.onsuccess = () => resolve(key);
            request.onerror = () => {
                console.error('MediaStore.store failed:', request.error);
                reject(request.error);
            };
        });
    },

    /**
     * Resolve a media value to a usable URL.
     * - `media:` keys → look up IDB, return cached blob URL
     * - `data:` URLs → pass through
     * - `http`/`https` URLs → pass through
     * - falsy → return null
     */
    async resolve(keyOrUrl) {
        if (!keyOrUrl) return null;

        // Pass through non-media values
        if (!this.isMediaKey(keyOrUrl)) return keyOrUrl;

        // Check blob URL cache
        if (this._cache.has(keyOrUrl)) return this._cache.get(keyOrUrl);

        // Look up in IDB
        const record = await this._getRaw(keyOrUrl);
        if (!record || !record.blob) return null;

        const blobUrl = URL.createObjectURL(record.blob);
        this._cache.set(keyOrUrl, blobUrl);
        return blobUrl;
    },

    /**
     * Remove a media entry from IDB and revoke its blob URL
     */
    async remove(key) {
        if (!key || !this.isMediaKey(key)) return;

        // Revoke cached blob URL
        if (this._cache.has(key)) {
            URL.revokeObjectURL(this._cache.get(key));
            this._cache.delete(key);
        }

        const db = this._getDb();
        if (!db) return;

        return new Promise((resolve, reject) => {
            const tx = db.transaction([this.STORE], 'readwrite');
            const store = tx.objectStore(this.STORE);
            const request = store.delete(key);
            request.onsuccess = () => resolve();
            request.onerror = () => {
                console.warn('MediaStore.remove failed:', request.error);
                resolve();
            };
        });
    },

    /**
     * Get raw blob + metadata from IDB (for export)
     * @returns {{ blob, name, type, size, storedAt } | null}
     */
    async getBlob(key) {
        const record = await this._getRaw(key);
        if (!record) return null;
        return { blob: record.blob, name: record.name, type: record.type, size: record.size, storedAt: record.storedAt };
    },

    /**
     * Internal: raw IDB get
     */
    async _getRaw(key) {
        const db = this._getDb();
        if (!db) return null;

        return new Promise((resolve, reject) => {
            const tx = db.transaction([this.STORE], 'readonly');
            const store = tx.objectStore(this.STORE);
            const request = store.get(key);
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => {
                console.warn('MediaStore._getRaw failed:', request.error);
                resolve(null);
            };
        });
    },

    /**
     * Convert a Blob to a data URL
     */
    blobToDataUrl(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    },

    /**
     * Convert a data URL to a Blob
     */
    dataUrlToBlob(dataUrl) {
        const [header, base64] = dataUrl.split(',');
        const mime = header.match(/:(.*?);/)[1];
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return new Blob([bytes], { type: mime });
    },

    /**
     * Clear all media from IDB (for settings reset)
     */
    async clear() {
        // Revoke all cached blob URLs
        for (const url of this._cache.values()) {
            URL.revokeObjectURL(url);
        }
        this._cache.clear();

        const db = this._getDb();
        if (!db) return;

        return new Promise((resolve, reject) => {
            const tx = db.transaction([this.STORE], 'readwrite');
            const store = tx.objectStore(this.STORE);
            const request = store.clear();
            request.onsuccess = () => resolve();
            request.onerror = () => {
                console.warn('MediaStore.clear failed:', request.error);
                resolve();
            };
        });
    },

    /**
     * Resolve a media key to a data URL (for SyncBus transport).
     * Unlike resolve() which returns blob URLs (document-scoped),
     * this returns data URLs that survive JSON serialization.
     */
    async resolveToDataUrl(keyOrUrl) {
        if (!keyOrUrl) return null;
        if (!this.isMediaKey(keyOrUrl)) return keyOrUrl;
        const record = await this._getRaw(keyOrUrl);
        if (!record || !record.blob) return null;
        return await this.blobToDataUrl(record.blob);
    },

    /**
     * Walk all media fields in a settings object and call callback for each.
     * Callback receives (obj, field, currentValue, ownerId) and should return
     * the new value (or the same value to leave unchanged).
     * ownerId is the unique owner context (tier ID, condition name, etc.).
     *
     * @param {object} settings - full settings object
     * @param {function} callback - async (obj, field, value, ownerId) => newValue
     * @returns {Promise<boolean>} whether any field was modified
     */
    async walkMediaFields(settings, callback) {
        let changed = false;

        const process = async (obj, field, ownerId) => {
            if (!obj || obj[field] === undefined || obj[field] === null) return;
            const newVal = await callback(obj, field, obj[field], ownerId);
            if (newVal !== obj[field]) {
                obj[field] = newVal;
                changed = true;
            }
        };

        // Alert tiers: media.image, media.sound
        if (settings.alertTiers) {
            for (const tier of settings.alertTiers) {
                if (tier.media) {
                    await process(tier.media, 'image', tier.id);
                    await process(tier.media, 'sound', tier.id);
                }
            }
        }

        // Special conditions: palindrome, milestones, newTopZap
        if (settings.specialConditions) {
            for (const name of ['palindrome', 'milestones', 'newTopZap']) {
                const cond = settings.specialConditions[name];
                if (cond?.media) {
                    await process(cond.media, 'image', name);
                    await process(cond.media, 'sound', name);
                }
            }
        }

        // Takeover thresholds + hype effect
        if (settings.widgets?.takeover) {
            const takeover = settings.widgets.takeover;
            if (takeover.thresholds) {
                for (let i = 0; i < takeover.thresholds.length; i++) {
                    await process(takeover.thresholds[i], 'imageData', `takeover-${i}`);
                    await process(takeover.thresholds[i], 'soundData', `takeover-${i}`);
                }
            }
            if (takeover.hypeEffect) {
                await process(takeover.hypeEffect, 'imageData', 'hypeEffect');
                await process(takeover.hypeEffect, 'soundData', 'hypeEffect');
            }
        }

        // Widget background boxes
        const widgetNames = [
            'counter', 'ticker', 'topZap', 'topZapper', 'leaderboard',
            'allZappers', 'target', 'poll', 'auction', 'hypemeter'
        ];
        if (settings.widgets) {
            for (const name of widgetNames) {
                const bgBox = settings.widgets[name]?.backgroundBox;
                if (bgBox) {
                    await process(bgBox, 'backgroundImage', `bgbox-${name}`);
                }
            }
        }

        return changed;
    }
};

window.MediaStore = MediaStore;
