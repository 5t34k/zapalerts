/**
 * Alert dispatch logic — always publishes to SyncBus for alerts.html rendering.
 * app.html is the hub (settings, Nostr, queue); alerts.html is the display.
 */

const Alerts = {
    settings: null,
    recentAlerts: [],
    MAX_RECENT: CONSTANTS.MAX_RECENT_ALERTS,
    currentTopZap: 0, // Track highest individual zap this session
    _pendingResolve: null,

    /**
     * Initialize alerts system
     */
    init(settings) {
        this.settings = settings;

        // Listen for completion signals from alerts.html
        SyncBus.subscribe('alert-status', (msg) => {
            if (msg.type === 'alert-complete') this._onAlertComplete(msg.eventId);
        });

        // Redirect TTS pre-warming to alerts.html via SyncBus
        Queue._prewarmHook = (upcoming) => {
            const globalTts = this.settings?.globalSettings?.tts;
            if (!globalTts) return;
            const items = [];
            for (const alertData of upcoming) {
                const config = this._resolveConfig(alertData);
                if (config?.tts?.enabled) {
                    const shouldSpeak = this._shouldSpeakTTS(alertData, config);
                    if (shouldSpeak) {
                        items.push({ eventId: alertData.eventId, data: alertData,
                                     ttsConfig: config.tts, globalTts });
                    }
                }
            }
            if (items.length) SyncBus.publish('alert-prewarm', { items });
        };
    },

    /**
     * Update settings reference
     */
    updateSettings(settings) {
        this.settings = settings;
    },

    /**
     * Find the matching tier for a zap amount
     */
    findMatchingTier(amountSats) {
        return TierMatcher.findMatchingTier(amountSats, this.settings?.alertTiers || []);
    },

    /**
     * Check for special conditions (fiat-aware).
     * Pure check — does NOT update currentTopZap. Call _applySpecialSideEffects() after display.
     */
    checkSpecialConditions(alertData) {
        const special = this.settings?.specialConditions || {};
        const isFiat = (this.settings.currency?.displayCurrency || 'sats') !== 'sats';
        const displayAmount = (isFiat && alertData.fiatAmount != null)
            ? Math.round(alertData.fiatAmount)
            : alertData.amountSats;
        const conditions = [];

        // Check palindrome — uses display amount
        if (special.palindrome?.enabled &&
            displayAmount >= (special.palindrome.minSats || 0) &&
            Utils.isPalindrome(displayAmount)) {
            conditions.push({
                type: 'palindrome',
                config: special.palindrome
            });
        }

        // Check new top zap — uses display amount
        if (special.newTopZap?.enabled &&
            displayAmount > this.currentTopZap &&
            displayAmount >= (special.newTopZap.minSats || 0)) {
            conditions.push({
                type: 'newTopZap',
                config: special.newTopZap
            });
        }

        return conditions;
    },

    /**
     * Reset the top zap tracker (called on stream reset)
     */
    resetTopZap() {
        this.currentTopZap = 0;
    },

    /**
     * Display an alert — always publishes to SyncBus for alerts.html rendering.
     */
    async display(alertData) {
        // Track last displayed alert for replay
        if (window.Keyboard) {
            Keyboard.setLastAlert(alertData);
        }

        // Track in recent alerts list (in-memory)
        const senderName = alertData.isMilestone ? 'Milestone Alert'
            : (alertData.filteredSenderName
                || (alertData.senderProfile ? Profiles.getDisplayName(alertData.senderProfile) : 'Anonymous'));
        this.recentAlerts.unshift({
            amountSats: alertData.amountSats,
            senderName,
            senderPubkey: alertData.senderProfile?.pubkey || null,
            message: alertData.filteredMessage || alertData.message || '',
            timestamp: alertData.timestamp || Math.floor(Date.now() / 1000)
        });
        if (this.recentAlerts.length > this.MAX_RECENT) {
            this.recentAlerts.length = this.MAX_RECENT;
        }

        // Resolve config (tier, special condition, or milestone) — commit side effects
        const config = this._resolveConfig(alertData, true);
        if (!config) {
            console.log(`No matching tier for ${alertData.amountSats} sats, skipping alert`);
            return;
        }

        const shouldSpeak = this._shouldSpeakTTS(alertData, config);

        // Deep clone config to avoid mutating live settings, then resolve
        // media keys to data URLs so alerts.html can render without IDB access
        const transportConfig = Utils.deepClone(config);
        await this._resolveMediaForTransport(transportConfig);

        // Publish to alerts.html for rendering
        SyncBus.publish('alert-display', {
            data: alertData, config: transportConfig, shouldSpeak,
            globalTts: this.settings?.globalSettings?.tts || {}
        });
        await this._waitForCompletion(alertData.eventId);
    },

    /**
     * Send a test alert
     * @param {number} amountSats - Amount in satoshis
     * @param {string} senderName - Display name for sender
     * @param {string} message - Zap message
     */
    async sendTestAlert(amountSats, senderName, message) {
        const testProfile = {
            pubkey: 'test-' + senderName,
            name: senderName,
            displayName: senderName,
            picture: CONSTANTS.DEFAULT_TEST_PICTURE,
            isTestProfile: true,
            isFallback: true
        };

        const filterResult = Filter.isEnabled ? Filter.filterMessage(message) : { filtered: false, message, blocked: false };

        if (filterResult.blocked) {
            console.log('Test alert blocked due to profane message');
            return;
        }

        const senderFilterResult = Filter.checkSenderName(testProfile);

        if (senderFilterResult.blocked) {
            console.log('Test alert blocked due to profane sender name');
            return;
        }

        const hasProfanity = filterResult.filtered || senderFilterResult.hasProfanity;
        const displayName = senderFilterResult.filteredName || senderName;
        const displayMessage = filterResult.message;

        // Resolve fiat fields (same logic as handleZap)
        const currencySettings = (typeof Storage !== 'undefined' ? Storage.load() : {}).currency || {};
        const displayCurrency = currencySettings.displayCurrency || 'sats';
        let fiatAmount = null;
        let fiatCurrency = null;
        if (displayCurrency !== 'sats' && typeof ExchangeRate !== 'undefined' && ExchangeRate.rate) {
            fiatAmount = ExchangeRate.satsToFiat(amountSats);
            fiatCurrency = displayCurrency;
        }

        // Build canonical ZapEvent for test zap
        const tier = this.findMatchingTier(amountSats);
        const zapEvent = ZapEvent.create({
            eventId: 'test-' + Date.now(),
            timestamp: Math.floor(Date.now() / 1000),
            amountSats,
            senderPubkey: 'test-' + senderName,
            senderName: displayName,
            senderPicture: CONSTANTS.DEFAULT_TEST_PICTURE,
            message,
            displayMessage,
            hasProfanity,
            isTest: true,
            source: 'test',
            tierMatched: tier?.id || null,
            fiatAmount,
            fiatCurrency,
            exchangeRate: fiatAmount != null ? ExchangeRate.rate : null,
        });

        // Dispatch through ZapBus — consumers handle broadcast, history, poll, milestones, queue
        await ZapBus.emit(zapEvent);
    },

    /**
     * Display an alert without animation or sound (quick replay mode).
     * Publishes with quick flag for alerts.html.
     */
    async displayQuick(alertData) {
        const config = this._resolveConfig(alertData);
        if (!config) return;

        const transportConfig = Utils.deepClone(config);
        await this._resolveMediaForTransport(transportConfig);

        SyncBus.publish('alert-display', {
            data: alertData, config: transportConfig, shouldSpeak: false, quick: true,
            globalTts: this.settings?.globalSettings?.tts || {}
        });
        await this._waitForCompletion(alertData.eventId);
    },

    // ── Private helpers ─────────────────────────────────

    /**
     * Resolve media keys in config to data URLs for SyncBus transport.
     * Data URLs (unlike blob URLs) survive JSON serialization and work
     * in alerts.html without requiring cross-tab IDB access.
     *
     * Large files (>2MB) are left as media: keys — inlining them would
     * exceed localStorage quota and silently fail. alerts.html resolves
     * these from IDB via AlertRenderer.resolveMedia() as a fallback.
     */
    async _resolveMediaForTransport(config) {
        if (!config?.media) return;
        const MAX_INLINE_SIZE = 2 * 1024 * 1024; // 2MB safe for localStorage
        for (const field of ['image', 'sound']) {
            if (config.media[field] && MediaStore.isMediaKey(config.media[field])) {
                try {
                    const record = await MediaStore.getBlob(config.media[field]);
                    if (!record || !record.blob) continue;
                    // base64 data URL is ~33% larger than binary
                    if (record.blob.size * 1.37 > MAX_INLINE_SIZE) {
                        console.log(`Media too large for SyncBus (${(record.blob.size / 1024 / 1024).toFixed(1)}MB), using IDB fallback: ${field}`);
                        continue;
                    }
                    const resolved = await MediaStore.resolveToDataUrl(config.media[field]);
                    if (resolved) config.media[field] = resolved;
                } catch (e) {
                    console.warn(`Failed to resolve media for transport: ${field}`, e);
                }
            }
        }
    },

    /**
     * Determine if TTS should be spoken for this alert
     */
    _shouldSpeakTTS(alertData, config) {
        if (!config.tts?.enabled) return false;
        const filterSettings = this.settings?.filter || {};
        if (filterSettings?.enabled && filterSettings.muteTTSOnProfanity) {
            if (alertData.hasProfanity) {
                console.log('TTS muted due to profanity in message');
                return false;
            }
        }
        return true;
    },

    /**
     * Resolve the tier/special/milestone config for an alert.
     * @param {boolean} commit - If true, apply side effects (update currentTopZap).
     *                           Only pass true from display(), not from prewarm.
     */
    _resolveConfig(alertData, commit = false) {
        if (alertData.isMilestone) {
            return this.settings?.specialConditions?.milestones || null;
        }
        const tier = this.findMatchingTier(alertData.amountSats);
        const specialConditions = this.checkSpecialConditions(alertData);
        if (specialConditions.length > 0) {
            if (commit) {
                for (const sc of specialConditions) {
                    if (sc.type === 'newTopZap') {
                        const isFiat = (this.settings.currency?.displayCurrency || 'sats') !== 'sats';
                        this.currentTopZap = (isFiat && alertData.fiatAmount != null)
                            ? Math.round(alertData.fiatAmount) : alertData.amountSats;
                    }
                }
            }
            return specialConditions[0].config;
        }
        return tier;
    },

    /**
     * Wait for alert-complete signal from alerts.html (with 30s timeout fallback).
     */
    _waitForCompletion(eventId, timeout = 30000) {
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                console.warn('Alert display timeout:', eventId);
                this._pendingResolve = null;
                resolve();
            }, timeout);
            this._pendingResolve = () => {
                clearTimeout(timer);
                this._pendingResolve = null;
                resolve();
            };
        });
    },

    /**
     * Called when alerts.html signals alert-complete.
     */
    _onAlertComplete() {
        if (this._pendingResolve) this._pendingResolve();
    },

    /**
     * Force-resolve any pending completion wait (e.g. on stats reset).
     */
    cancelPending() {
        if (this._pendingResolve) this._pendingResolve();
    }
};

// Make available globally
window.Alerts = Alerts;
