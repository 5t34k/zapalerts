/**
 * Main application logic
 */

const App = {
    settings: null,
    obsMode: false,
    widgetWindows: [],
    streamCumulativeSats: 0,
    MILESTONES_STORAGE_KEY: CONSTANTS.STORAGE_KEYS.MILESTONES,

    /**
     * Initialize the application
     */
    async init() {
        console.log('Zap Alerts by 5t34k initializing...');

        // Hard reset: ?reset=true wipes all stored data
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('reset') === 'true') {
            console.warn('Hard reset triggered via URL parameter');
            localStorage.clear();
            const databases = await indexedDB.databases();
            databases.forEach(db => indexedDB.deleteDatabase(db.name));
            const cleanUrl = window.location.origin + window.location.pathname;
            window.location.replace(cleanUrl);
            return;
        }

        // Load settings
        this.settings = Storage.load();

        // Safety: Reset testMode.listenToAllZaps on load to prevent accidental flooding
        // This mode listens to ALL zaps on the network which can overwhelm the queue
        if (this.settings.testMode?.listenToAllZaps) {
            console.warn('Test mode (listenToAllZaps) was enabled - resetting to prevent queue flooding');
            this.settings.testMode.listenToAllZaps = false;
            Storage.save(this.settings);
        }

        // Initialize IndexedDB for history
        try {
            await History.init();
            console.log('History database initialized');
        } catch (error) {
            console.error('Failed to initialize history database:', error);
        }

        // One-time migration: inline data URLs → IDB media store
        // Version 2 re-runs to fix key collision from v1
        if (this.settings._mediaMigrated !== 2 && History.db) {
            try {
                const changed = await MediaStore.walkMediaFields(this.settings, async (obj, field, value, ownerId) => {
                    if (typeof value === 'string' && value.startsWith('data:')) {
                        const blob = MediaStore.dataUrlToBlob(value);
                        const key = MediaStore.makeKey(ownerId, field);
                        await MediaStore.store(key, blob, { type: blob.type, size: blob.size });
                        return key;
                    }
                    // Re-migrate v1 collision keys (e.g. "media:image:image") to proper keys
                    if (MediaStore.isMediaKey(value)) {
                        const record = await MediaStore.getBlob(value);
                        if (record?.blob) {
                            const correctKey = MediaStore.makeKey(ownerId, field);
                            if (value !== correctKey) {
                                await MediaStore.store(correctKey, record.blob, { name: record.name, type: record.type, size: record.size });
                                return correctKey;
                            }
                        }
                    }
                    return value;
                });
                this.settings._mediaMigrated = 2;
                Storage.save(this.settings);
                if (changed) {
                    console.log('Media migration complete — media keys fixed');
                }
            } catch (e) {
                console.warn('Media migration failed (will retry next load):', e);
            }
        }

        // Detect OBS mode (600x600 Browser Source viewport)
        this.obsMode = (window.innerWidth === CONSTANTS.OBS_SETTINGS_WIDTH && window.innerHeight === CONSTANTS.OBS_SETTINGS_HEIGHT);
        if (this.obsMode) console.log('OBS mode detected (600x600 viewport)');

        // Detect any OBS browser source (via user agent)
        this.isOBS = this.obsMode || /OBS/i.test(navigator.userAgent);

        // OBS browser source at large viewport: show migration notice
        // (Remove this block once users have migrated to alerts.html)
        if (/OBS/i.test(navigator.userAgent) && !this.obsMode) {
            this._showMigrationNotice();
            return;
        }

        // Initialize modules
        AudioEngine.init(this.isOBS);
        Filter.init(this.settings);
        Queue.init(this.settings);
        TTS.init(this.settings.globalSettings?.tts?.engine);
        Alerts.init(this.settings);
        Settings.init(this.settings);
        if (this.obsMode) SettingsPanel.applyObsMode();

        // Initialize OBS compatibility (custom dropdowns + hex color inputs)
        if (typeof ObsCompat !== 'undefined') ObsCompat.init();

        // Initialize keyboard shortcuts
        Keyboard.init();

        // Initialize and show welcome modal if needed
        if (!this.isOBS) Welcome.init();

        // Initialize milestone tracking
        this.initMilestoneTracking();

        // Initialize exchange rate if fiat mode is active (app.html is the sole price source)
        const displayCurrency = this.settings.currency?.displayCurrency || 'sats';
        if (displayCurrency !== 'sats') {
            await ExchangeRate.getRate(displayCurrency);
            ExchangeRate.broadcastRate();
            ExchangeRate.startAutoRefresh(displayCurrency);
        }
        // Publish currency config for all widget/alert pages (even sats mode)
        this.publishCurrencyConfig(displayCurrency);

        // Register ZapBus consumers (before Nostr starts delivering zaps)
        this._registerZapBusConsumers();

        // Initialize Nostr connection
        await Nostr.init(this.settings);

        // Set up zap handler
        Nostr.setZapCallback((zapData) => this.handleZap(zapData));

        // Start listening
        Nostr.subscribe();

        // Cross-instance sync (OBS dual browser-source)
        this.initCrossInstanceSync();

        // One-time cleanup of legacy localStorage keys (pre-SyncBus)
        ['zap-alerts-zap', 'zap-alerts-session-zaps', 'zap-alerts-test-alert',
         'zap-alerts-queue-command', 'zap-alerts-queue-state', 'zap-alerts-settings-sync'
        ].forEach(key => { try { localStorage.removeItem(key); } catch (e) {} });

        console.log('Zap Alerts ready!');

        // Apply background color
        const transparent = this.settings.globalSettings.transparentBackground;
        const color = transparent ? 'transparent' : this.settings.globalSettings.chromaKeyColor;
        document.body.style.backgroundColor = color;
        document.documentElement.style.setProperty('--chroma-key', color);

    },

    /**
     * Handle incoming zap
     */
    async handleZap(zapData) {
        console.log('Processing zap:', zapData);

        // Check if sender is a banned profile
        const bannedProfileResult = Filter.checkBannedProfile(zapData.senderPubkey);
        if (bannedProfileResult.banned) {
            if (bannedProfileResult.action === 'block') {
                console.log('Zap blocked - sender is a banned profile');
                return;
            }
            // If action is 'anonymize', we'll handle it below
        }

        // Check if message should be filtered/blocked
        const filterResult = Filter.filterMessage(zapData.message);
        if (filterResult.blocked) {
            console.log('Zap blocked by filter');
            return;
        }

        // Fetch sender profile (skip if banned and anonymizing)
        let senderProfile = null;
        if (zapData.senderPubkey && !bannedProfileResult.banned) {
            try {
                senderProfile = await Profiles.get(
                    zapData.senderPubkey,
                    Nostr.getPool(),
                    Nostr.getEnabledRelays()
                );
            } catch (error) {
                console.error('Failed to fetch sender profile:', error);
            }
        }

        // Check sender name for profanity (skip if already anonymized due to banned profile)
        let senderFilterResult = { hasProfanity: false, filteredName: null };
        if (!bannedProfileResult.banned) {
            senderFilterResult = Filter.checkSenderName(senderProfile);
            if (senderFilterResult.blocked) {
                console.log('Zap blocked due to profane sender name');
                return;
            }
        }

        // Track if either message or sender name has profanity
        const hasProfanity = filterResult.filtered || senderFilterResult.hasProfanity;

        // Determine sender name - use replacement if banned profile with anonymize action
        let senderName;
        let displayMessage = filterResult.filtered ? filterResult.message : zapData.message;
        if (bannedProfileResult.banned && bannedProfileResult.action === 'anonymize') {
            senderName = bannedProfileResult.replacementName;
            displayMessage = ''; // Hide message for banned profiles
            senderProfile = null; // Don't show profile picture
        } else {
            senderName = senderFilterResult.filteredName
                || (senderProfile ? Profiles.getDisplayName(senderProfile) : 'Anonymous');
        }

        // Resolve fiat fields
        const currencySettings = this.settings.currency || {};
        const displayCurrency = currencySettings.displayCurrency || 'sats';
        const isFiatMode = displayCurrency !== 'sats';
        let fiatAmount = null;
        let fiatCurrency = null;
        let exchangeRateUsed = null;
        let fiatFromDonor = false;

        if (isFiatMode && ExchangeRate.rate) {
            // Check for embedded fiat claim from donor
            if (zapData.fiatCurrency && zapData.fiatAmount != null) {
                const tolerance = currencySettings.fiatTolerance || CONSTANTS.FIAT_TOLERANCE_PERCENT;
                const origTolerance = CONSTANTS.FIAT_TOLERANCE_PERCENT;
                // Temporarily use configured tolerance
                CONSTANTS.FIAT_TOLERANCE_PERCENT = tolerance;
                if (ExchangeRate.validateFiatClaim(zapData.fiatAmount, zapData.amountSats)) {
                    fiatAmount = zapData.fiatAmount;
                    fiatCurrency = zapData.fiatCurrency;
                    fiatFromDonor = true;
                }
                CONSTANTS.FIAT_TOLERANCE_PERCENT = origTolerance;
            }
            // Fallback: compute from sats at current rate
            if (fiatAmount == null) {
                fiatAmount = ExchangeRate.satsToFiat(zapData.amountSats);
                fiatCurrency = displayCurrency;
            }
            exchangeRateUsed = ExchangeRate.rate;
        }

        // Build canonical ZapEvent
        const tier = Alerts.findMatchingTier(zapData.amountSats);
        const zapEvent = ZapEvent.create({
            eventId: zapData.eventId,
            timestamp: zapData.timestamp,
            amountSats: zapData.amountSats,
            senderPubkey: bannedProfileResult.banned ? null : zapData.senderPubkey,
            senderName,
            senderPicture: senderProfile?.picture || null,
            recipientPubkey: zapData.recipientPubkey || null,
            message: zapData.message,
            displayMessage,
            hasProfanity: hasProfanity || bannedProfileResult.banned,
            source: zapData.isGlobal ? 'global' : 'nostr',
            tierMatched: tier?.id || null,
            fiatAmount,
            fiatCurrency,
            exchangeRate: exchangeRateUsed,
            fiatFromDonor,
        });

        // Dispatch through ZapBus — consumers handle broadcast, history, poll, milestones, queue
        await ZapBus.emit(zapEvent);
    },

    /**
     * Open a widget page and track the window reference for postMessage
     */
    openWidget(url) {
        const win = window.open(url, '_blank');
        if (win) {
            this.widgetWindows.push(win);
        }
    },

    /**
     * Register ZapBus consumers — all dispatch logic lives here.
     * Order matters: broadcast → history → poll → milestones+queue
     */
    _registerZapBusConsumers() {
        // Consumer 1: Widget broadcast
        ZapBus.on((zapEvent) => {
            ZapBus.broadcast(zapEvent, this.widgetWindows);
            this.widgetWindows = this.widgetWindows.filter(w => !w.closed);
        });

        // Consumer 2: History logging
        ZapBus.on(async (zapEvent) => {
            if (zapEvent.isMilestone) return;
            if (zapEvent.isTest && !this.settings.testMode?.logTestZaps) return;
            try {
                await History.logZap({
                    eventId: zapEvent.eventId, timestamp: zapEvent.timestamp,
                    amountSats: zapEvent.amountSats, senderPubkey: zapEvent.senderPubkey,
                    recipientPubkey: zapEvent.recipientPubkey, message: zapEvent.message,
                    isTest: zapEvent.isTest || false,
                    fiatAmount: zapEvent.fiatAmount,
                    fiatCurrency: zapEvent.fiatCurrency,
                    exchangeRate: zapEvent.exchangeRate,
                    fiatFromDonor: zapEvent.fiatFromDonor,
                }, zapEvent.tierMatched, zapEvent.senderProfile);
            } catch (e) { console.error('Failed to log zap:', e); }
        });

        // Consumer 3: Poll vote
        ZapBus.on((zapEvent) => {
            if (zapEvent.isMilestone || zapEvent.source === 'replay') return;
            if (!Poll.isRunning || !zapEvent.displayMessage) return;
            const matchedOption = Poll.matchKeyword(zapEvent.displayMessage);
            if (matchedOption >= 0) {
                const maxVoters = this.settings.widgets?.poll?.maxVotersPerOption || CONSTANTS.MAX_VOTERS_PER_POLL_OPTION;
                Poll.addVote(matchedOption, {
                    eventId: zapEvent.eventId, amountSats: zapEvent.amountSats,
                    senderPubkey: zapEvent.senderPubkey, senderName: zapEvent.senderName,
                    senderProfile: zapEvent.senderProfile
                }, maxVoters);
                zapEvent._isPollVote = true;
            }
        });

        // Consumer 4: Milestones + Alert queue
        ZapBus.on(async (zapEvent) => {
            if (zapEvent.source === 'replay') return;
            if (zapEvent.isMilestone) return;  // Milestones queued at creation, not here
            if (zapEvent._isPollVote) return;

            this.streamCumulativeSats += zapEvent.amountSats;
            if (zapEvent.fiatAmount != null) {
                this.streamCumulativeFiat = (this.streamCumulativeFiat || 0) + zapEvent.fiatAmount;
            }
            const milestoneAlerts = this.checkMilestones(zapEvent.timestamp);

            const alertData = {
                eventId: zapEvent.eventId,
                amountSats: zapEvent.amountSats,
                senderProfile: zapEvent.senderProfile,
                filteredSenderName: zapEvent.senderName,
                message: zapEvent.message,
                filteredMessage: zapEvent.displayMessage,
                hasProfanity: zapEvent.hasProfanity,
                recipientPubkey: zapEvent.recipientPubkey,
                timestamp: zapEvent.timestamp,
                fiatAmount: zapEvent.fiatAmount,
                fiatCurrency: zapEvent.fiatCurrency,
            };

            for (const ma of milestoneAlerts) {
                if (Queue.isEnabled) {
                    Queue.add(ma);
                } else {
                    await Alerts.display(ma);
                }
            }

            if (Queue.isEnabled) {
                Queue.add(alertData);
            } else {
                Alerts.display(alertData);
            }
        });
    },

    /**
     * Initialize milestone tracking
     * Reconstructs cumulative sats from IndexedDB and listens for stream changes
     */
    async initMilestoneTracking() {
        // Reconstruct cumulative sats from IndexedDB
        const streamState = Stream.getState();
        try {
            this.streamCumulativeSats = await History.getTotalSats(streamState.startTime);
            console.log(`Milestone tracking: reconstructed ${this.streamCumulativeSats} cumulative sats`);
        } catch (e) {
            console.error('Failed to reconstruct cumulative sats:', e);
        }

        // Reconstruct cumulative fiat if in fiat mode
        const isFiatMode = (this.settings.currency?.displayCurrency || 'sats') !== 'sats';
        if (isFiatMode) {
            try {
                this.streamCumulativeFiat = await History.getTotalFiat(streamState.startTime);
                console.log(`Milestone tracking: reconstructed ${this.streamCumulativeFiat} cumulative fiat`);
            } catch (e) {
                console.error('Failed to reconstruct cumulative fiat:', e);
            }
        }

        // Log session-end (placeholder for future dashboard/SessionCollector)
        document.addEventListener('session-end', (e) => {
            const { sessionId, duration } = e.detail;
            console.log(`Session ended: ${sessionId}, duration ${Math.floor(duration / 60)}m ${duration % 60}s`);
        });

        // Listen for stats reset to clear milestones and in-memory state
        document.addEventListener('stream-change', (e) => {
            const state = e.detail;
            this.streamCumulativeSats = 0;
            this.streamCumulativeFiat = 0;
            this.resetTriggeredMilestones(state.startTime);

            // Clear recent alerts history
            Alerts.recentAlerts = [];

            // Reset top zap tracker
            Alerts.resetTopZap();

            // Cancel any in-flight alert wait and wipe the queue
            Alerts.cancelPending();
            Queue.clear();
            Queue.isProcessing = false;

            // Clear hype meter state
            try {
                localStorage.removeItem(CONSTANTS.STORAGE_KEYS.HYPE_METER);
            } catch (e) { console.warn('Failed to clear hype meter:', e); }

            if (window.Settings) {
                Settings.renderQueueHistory();
            }

            console.log('Stats reset: milestones, top zap, hype meter, and history cleared');
        });
    },

    /**
     * Get the list of triggered milestones from localStorage
     */
    getTriggeredMilestones() {
        try {
            const stored = JSON.parse(localStorage.getItem(this.MILESTONES_STORAGE_KEY) || '{}');
            // Validate that triggered milestones belong to current stream
            const streamState = Stream.getState();
            if (stored.streamStartTime && streamState.startTime &&
                stored.streamStartTime === streamState.startTime) {
                return stored.triggered || [];
            }
        } catch (e) {
            console.error('Failed to read triggered milestones:', e);
        }
        return [];
    },

    /**
     * Add a triggered milestone to localStorage
     */
    addTriggeredMilestone(amount) {
        try {
            const streamState = Stream.getState();
            const stored = JSON.parse(localStorage.getItem(this.MILESTONES_STORAGE_KEY) || '{}');
            const triggered = (stored.streamStartTime === streamState.startTime)
                ? (stored.triggered || [])
                : [];
            triggered.push(amount);
            localStorage.setItem(this.MILESTONES_STORAGE_KEY, JSON.stringify({
                streamStartTime: streamState.startTime,
                triggered
            }));
        } catch (e) {
            console.error('Failed to save triggered milestone:', e);
        }
    },

    /**
     * Reset triggered milestones for a new stream
     */
    resetTriggeredMilestones(startTime) {
        try {
            localStorage.setItem(this.MILESTONES_STORAGE_KEY, JSON.stringify({
                streamStartTime: startTime,
                triggered: []
            }));
        } catch (e) {
            console.error('Failed to reset triggered milestones:', e);
        }
    },

    /**
     * Check if any milestones have been crossed and return milestone alert objects
     * @returns {Array} Array of milestone alert data objects
     */
    checkMilestones(triggerTimestamp) {
        const milestoneConfig = this.settings?.specialConditions?.milestones;
        if (!milestoneConfig?.enabled) return [];

        const amounts = milestoneConfig.amounts || [];
        if (amounts.length === 0) return [];

        const triggered = this.getTriggeredMilestones();
        const milestoneAlerts = [];
        const ts = triggerTimestamp || Math.floor(Date.now() / 1000);

        const isFiat = (this.settings.currency?.displayCurrency || 'sats') !== 'sats';
        const cumulative = isFiat ? (this.streamCumulativeFiat || 0) : this.streamCumulativeSats;

        for (const amount of amounts) {
            if (cumulative >= amount && !triggered.includes(amount)) {
                // Milestone crossed - persist and create alert
                this.addTriggeredMilestone(amount);

                const milestoneEvent = ZapEvent.create({
                    eventId: 'milestone-' + amount + '-' + Date.now(),
                    timestamp: ts,
                    amountSats: amount,
                    isMilestone: true,
                    milestoneAmount: amount,
                    source: 'milestone',
                    fiatAmount: isFiat ? amount : null,
                    fiatCurrency: isFiat ? (this.settings.currency?.displayCurrency || null) : null,
                });

                // Backward-compat fields for Alerts.display()
                milestoneAlerts.push({
                    ...milestoneEvent,
                    filteredSenderName: '',
                    filteredMessage: '',
                });
            }
        }

        return milestoneAlerts;
    },

    /**
     * Update all settings across modules
     */
    updateAllSettings(settings) {
        this.settings = settings;
        Filter.updateSettings(settings);
        Queue.updateSettings(settings);
        Alerts.updateSettings(settings);
        Nostr.updateSettings(settings);
    },

    /**
     * Publish currency config via SyncBus for all widget/alert pages.
     */
    publishCurrencyConfig(displayCurrency) {
        SyncBus.publish('currency-config', {
            displayCurrency: displayCurrency || 'sats',
            rate: ExchangeRate.rate,
            currency: ExchangeRate.currency,
            lastFetched: ExchangeRate.lastFetched,
        });
    },

    // ── Migration notice (OBS large viewport) ─────────────────────

    /**
     * Show migration notice for OBS users at large viewports.
     * Directs them to use alerts.html for the display source.
     */
    _showMigrationNotice() {
        document.body.innerHTML = '';
        const notice = document.createElement('div');
        notice.style.cssText = 'display:flex;align-items:center;justify-content:center;height:100vh;' +
            'background:#1a1a2e;color:#e0e0e0;font-family:sans-serif;text-align:center;padding:2rem;';
        notice.innerHTML = '<div style="max-width:90%;">' +
            '<h2 style="color:#fff;margin-bottom:1rem;font-size:3rem;">Zap Alerts Updated</h2>' +
            '<p style="font-size:2rem;margin-bottom:0.5rem;">Change your <strong>Main Alerts Display</strong> (Zap Alerts Main) browser source URL to:</p>' +
            '<code style="background:#333;padding:0.75rem 1.5rem;border-radius:8px;display:inline-block;' +
            'margin:1rem 0;font-size:2.5rem;color:#00e5ff;word-break:break-all;">zapsonstream.com/alerts</code>' +
            '<p style="opacity:0.7;font-size:1.5rem;margin-top:1.5rem;">Your settings source (600\u00d7600) stays the same.</p>' +
            '</div>';
        document.body.appendChild(notice);
    },

    // ── Cross-instance sync (OBS dual browser-source) ──────────────

    /**
     * Initialize cross-instance sync.
     * Queue is always local. SyncBus handles settings sync from other tabs.
     */
    initCrossInstanceSync() {
        // Local queue change callback for settings UI
        Queue.setOnQueueChange((data) => {
            if (window.Settings) {
                Settings.renderQueueList(data);
                Settings.updateQueueControlButtons();
                Settings.renderQueueHistory();
            }
        });

        // Settings sync from other tabs
        SyncBus.subscribe('settings-sync', () => {
            console.log('Cross-sync: settings changed, reloading');
            const newSettings = Storage.load();
            this.updateAllSettings(newSettings);

            if (window.Settings) {
                Settings.settings = newSettings;
                Settings.renderAll();
            }

            const transparent = newSettings.globalSettings.transparentBackground;
            const color = transparent ? 'transparent' : newSettings.globalSettings.chromaKeyColor;
            document.body.style.backgroundColor = color;
            document.documentElement.style.setProperty('--chroma-key', color);

            if (window.TTS) {
                TTS.setEngine(newSettings.globalSettings?.tts?.engine);
            }
        }, { pollInterval: CONSTANTS.SETTINGS_SYNC_POLL_INTERVAL });
    }
};

// Initialize app when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => App.init());
} else {
    App.init();
}

// Make available globally
window.App = App;
