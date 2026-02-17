/**
 * Main application logic
 */

const App = {
    settings: null,
    obsMode: false,
    inactivityTimeout: null,
    inactivityDelay: 3000, // 3 seconds of inactivity before hiding
    widgetWindows: [],
    streamCumulativeSats: 0,
    MILESTONES_STORAGE_KEY: 'zap-alerts-milestones-triggered',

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

        // Detect OBS mode (600x600 Browser Source viewport)
        this.obsMode = (window.innerWidth === 600 && window.innerHeight === 600);
        if (this.obsMode) console.log('OBS mode detected (600x600 viewport)');

        // Detect any OBS browser source (via user agent)
        this.isOBS = this.obsMode || /OBS/i.test(navigator.userAgent);

        // Initialize modules
        AudioEngine.init(this.isOBS);
        Filter.init(this.settings);
        Queue.init(this.settings);
        TTS.init(this.settings.globalSettings?.tts?.engine);
        Alerts.init(this.settings);
        Settings.init(this.settings);
        if (this.obsMode) Settings.applyObsMode();

        // Initialize OBS compatibility (custom dropdowns + hex color inputs)
        if (typeof ObsCompat !== 'undefined') ObsCompat.init();

        // Initialize keyboard shortcuts
        Keyboard.init();

        // Initialize and show welcome modal if needed
        if (!this.isOBS) Welcome.init();

        // Initialize milestone tracking
        this.initMilestoneTracking();

        // Initialize Nostr connection
        await Nostr.init(this.settings);

        // Set up zap handler
        Nostr.setZapCallback((zapData) => this.handleZap(zapData));

        // Start listening
        Nostr.subscribe();

        // Cross-instance sync (OBS dual browser-source)
        this.initCrossInstanceSync();

        console.log('Zap Alerts ready!');

        // Apply background color
        const transparent = this.settings.globalSettings.transparentBackground;
        const color = transparent ? 'transparent' : this.settings.globalSettings.chromaKeyColor;
        document.body.style.backgroundColor = color;
        document.documentElement.style.setProperty('--chroma-key', color);

        // Set up auto-hide for settings toggle
        this.setupSettingsAutoHide();
    },

    /**
     * Set up auto-hide behavior for settings and donation toggles
     */
    setupSettingsAutoHide() {
        if (this.obsMode) return; // No auto-hide in OBS mode

        const settingsToggle = document.getElementById('settings-toggle');
        const donationToggle = document.getElementById('donation-toggle');

        // Activity events that should show the toggles
        const activityEvents = ['mousemove', 'mousedown', 'touchstart', 'scroll'];

        const handleActivity = () => {
            // Show the toggles
            settingsToggle.classList.remove('auto-hidden');
            donationToggle.classList.remove('auto-hidden');

            // Clear existing timeout
            if (this.inactivityTimeout) {
                clearTimeout(this.inactivityTimeout);
            }

            // Set new timeout to hide after inactivity
            // Don't hide if settings panel or donation modal is open
            this.inactivityTimeout = setTimeout(() => {
                const donationModal = document.getElementById('donation-modal');
                const isDonationModalOpen = donationModal && !donationModal.classList.contains('hidden');

                if (!Settings.isOpen && !isDonationModalOpen) {
                    settingsToggle.classList.add('auto-hidden');
                    donationToggle.classList.add('auto-hidden');
                }
            }, this.inactivityDelay);
        };

        // Bind activity events
        activityEvents.forEach(event => {
            document.addEventListener(event, handleActivity, { passive: true });
        });

        // Start the initial timeout
        handleActivity();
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
        // Broadcast enriched zap data to widget pages via localStorage
        this.broadcastZap({
            eventId: zapData.eventId,
            amountSats: zapData.amountSats,
            senderPubkey: bannedProfileResult.banned ? null : zapData.senderPubkey,
            senderProfile: senderProfile ? {
                name: senderProfile.name,
                displayName: senderProfile.displayName,
                picture: senderProfile.picture,
                nip05: senderProfile.nip05
            } : null,
            senderName,
            message: displayMessage,
            timestamp: zapData.timestamp
        });

        // Log to history (unless in test mode and logging disabled)
        const isTestMode = this.settings.testMode.listenToAllZaps;
        const logTestZaps = this.settings.testMode.logTestZaps;

        if (!isTestMode || logTestZaps) {
            try {
                const tier = Alerts.findMatchingTier(zapData.amountSats);
                await History.logZap(zapData, tier?.id, senderProfile);
            } catch (error) {
                console.error('Failed to log zap:', error);
            }
        }

        // Determine filtered sender name for alert display
        const alertFilteredSenderName = bannedProfileResult.banned
            ? bannedProfileResult.replacementName
            : senderFilterResult.filteredName;

        // Check for poll vote interception
        let isPollVote = false;
        if (Poll.isRunning && displayMessage) {
            const matchedOption = Poll.matchKeyword(displayMessage);
            if (matchedOption >= 0) {
                const maxVoters = this.settings.widgets?.poll?.maxVotersPerOption || 50;
                Poll.addVote(matchedOption, {
                    eventId: zapData.eventId,
                    amountSats: zapData.amountSats,
                    senderPubkey: zapData.senderPubkey,
                    senderName: senderName,
                    senderProfile: senderProfile ? { picture: senderProfile.picture } : null
                }, maxVoters);
                isPollVote = true;
                console.log(`Poll vote: option ${matchedOption}, ${zapData.amountSats} sats`);
            }
        }

        // Create alert data
        const alertData = {
            eventId: zapData.eventId,
            amountSats: zapData.amountSats,
            senderProfile,
            filteredSenderName: alertFilteredSenderName,
            message: zapData.message,
            filteredMessage: displayMessage,
            hasProfanity: hasProfanity || bannedProfileResult.banned,
            recipientPubkey: zapData.recipientPubkey,
            timestamp: zapData.timestamp
        };

        // Update cumulative sats and check milestones before displaying the zap
        // so milestone alerts play first, then the original zap
        this.streamCumulativeSats += zapData.amountSats;
        let milestoneAlerts = [];
        if (!isPollVote) {
            milestoneAlerts = this.checkMilestones();
        }

        // Add to queue (skip alert display for poll votes)
        if (!isPollVote) {
            // Queue milestone alerts first so they play before the zap
            for (const milestoneAlert of milestoneAlerts) {
                if (Queue.isEnabled) {
                    Queue.add(milestoneAlert);
                    console.log(`Milestone alert queued: ${Utils.formatSats(milestoneAlert.milestoneAmount)} sats`);
                } else {
                    await Alerts.display(milestoneAlert);
                }
            }

            if (Queue.isEnabled) {
                Queue.add(alertData);
                console.log(`Alert queued. Queue length: ${Queue.length}`);
            } else {
                // Display immediately (may overlap with existing alerts)
                Alerts.display(alertData);
            }
        }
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
     * Broadcast zap data to widget pages.
     * Uses postMessage (works with file:// and cross-origin) as primary,
     * with localStorage as fallback (works on same-origin/localhost).
     */
    broadcastZap(zapData) {
        // Primary: postMessage to tracked widget windows
        this.widgetWindows = this.widgetWindows.filter(w => !w.closed);
        for (const win of this.widgetWindows) {
            try {
                win.postMessage({ type: 'zap-alerts-zap', data: zapData }, '*');
            } catch (e) {
                // Window may be closed or inaccessible
            }
        }

        // Fallback: localStorage (works when pages share the same origin)
        try {
            localStorage.setItem('zap-alerts-zap', JSON.stringify({
                nonce: Date.now() + '-' + Math.random().toString(36).substr(2, 9),
                data: zapData
            }));
        } catch (error) {
            console.error('Failed to broadcast zap to widgets:', error);
        }

        // Accumulate session zaps so late-opening widgets can catch up
        try {
            const list = JSON.parse(localStorage.getItem('zap-alerts-session-zaps') || '[]');
            list.push(zapData);
            localStorage.setItem('zap-alerts-session-zaps', JSON.stringify(list));
        } catch (e) {}
    },

    /**
     * Initialize milestone tracking
     * Reconstructs cumulative sats from session zaps and listens for stream changes
     */
    initMilestoneTracking() {
        // Reconstruct cumulative sats from session zaps
        const streamState = Stream.getState();
        try {
            const sessionZaps = JSON.parse(localStorage.getItem('zap-alerts-session-zaps') || '[]');
            this.streamCumulativeSats = sessionZaps
                .filter(z => z.timestamp >= streamState.startTime)
                .reduce((sum, z) => sum + (z.amountSats || 0), 0);
            console.log(`Milestone tracking: reconstructed ${this.streamCumulativeSats} cumulative sats`);
        } catch (e) {
            console.error('Failed to reconstruct cumulative sats:', e);
        }

        // Listen for stats reset to clear milestones and in-memory state
        document.addEventListener('stream-change', (e) => {
            const state = e.detail;
            this.streamCumulativeSats = 0;
            this.resetTriggeredMilestones(state.startTime);

            // Clear recent alerts history
            Alerts.recentAlerts = [];

            // Reset top zap tracker
            Alerts.resetTopZap();

            // Clear hype meter state
            try {
                localStorage.removeItem('zap-alerts-hype-meter');
            } catch (e) {}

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
    checkMilestones() {
        const milestoneConfig = this.settings?.specialConditions?.milestones;
        if (!milestoneConfig?.enabled) return [];

        const amounts = milestoneConfig.amounts || [];
        if (amounts.length === 0) return [];

        const triggered = this.getTriggeredMilestones();
        const milestoneAlerts = [];

        for (const amount of amounts) {
            if (this.streamCumulativeSats >= amount && !triggered.includes(amount)) {
                // Milestone crossed - persist and create alert
                this.addTriggeredMilestone(amount);

                milestoneAlerts.push({
                    eventId: 'milestone-' + amount + '-' + Date.now(),
                    amountSats: amount,
                    isMilestone: true,
                    milestoneAmount: amount,
                    senderProfile: null,
                    filteredSenderName: '',
                    message: '',
                    filteredMessage: '',
                    hasProfanity: false,
                    timestamp: Math.floor(Date.now() / 1000)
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

    // ── Cross-instance sync (OBS dual browser-source) ──────────────

    _syncIntervals: [],
    _lastSyncNonces: {},

    /**
     * Initialize cross-instance sync between obsMode (settings) and main display.
     * Uses storage events (primary) + localStorage polling (fallback for OBS CEF).
     */
    initCrossInstanceSync() {
        if (this.obsMode) {
            // obsMode instance: listen for queue state from the display
            this._listenForQueueState();
        } else {
            // Main display: listen for settings sync, queue commands, test alerts
            this._listenForSettingsSync();
            this._listenForQueueCommands();
            this._listenForTestAlerts();
            this._broadcastQueueState();
        }
    },

    /**
     * Create a dual listener: storage event + polling fallback.
     * Calls handler(value) when the key changes. Deduplicates via nonce tracking.
     */
    _listenForKey(key, pollMs, handler) {
        let lastValue = localStorage.getItem(key);

        // Primary: storage event (fires cross-tab, zero overhead)
        window.addEventListener('storage', (e) => {
            if (e.key === key && e.newValue && e.newValue !== lastValue) {
                lastValue = e.newValue;
                handler(e.newValue);
            }
        });

        // Fallback: polling (for OBS CEF where storage events don't fire cross-process)
        const interval = setInterval(() => {
            const current = localStorage.getItem(key);
            if (current && current !== lastValue) {
                lastValue = current;
                handler(current);
            }
        }, pollMs);

        this._syncIntervals.push(interval);
    },

    // ── Main display listeners ──────────────────────────────────────

    /**
     * Listen for settings sync signal from obsMode (2s poll).
     * Reloads settings and propagates to all modules.
     */
    _listenForSettingsSync() {
        this._listenForKey(Storage.SYNC_KEY, 2000, () => {
            console.log('Cross-sync: settings changed, reloading');
            const newSettings = Storage.load();
            this.updateAllSettings(newSettings);

            // Re-render settings UI if open
            if (window.Settings) {
                Settings.settings = newSettings;
                Settings.renderAll();
            }

            // Re-apply background color
            const transparent = newSettings.globalSettings.transparentBackground;
            const color = transparent ? 'transparent' : newSettings.globalSettings.chromaKeyColor;
            document.body.style.backgroundColor = color;
            document.documentElement.style.setProperty('--chroma-key', color);

            // Re-init TTS engine in case it changed
            if (window.TTS) {
                TTS.init(newSettings.globalSettings?.tts?.engine);
            }
        });
    },

    /**
     * Listen for queue commands from obsMode (250ms poll).
     */
    _listenForQueueCommands() {
        this._listenForKey('zap-alerts-queue-command', 250, (value) => {
            try {
                const { command, nonce } = JSON.parse(value);
                if (this._lastSyncNonces['queue-cmd'] === nonce) return;
                this._lastSyncNonces['queue-cmd'] = nonce;

                console.log('Cross-sync: queue command:', command);
                switch (command) {
                    case 'pause': Queue.pause(); break;
                    case 'resume': Queue.resume(); break;
                    case 'next': Queue.processOne(); break;
                    case 'clear': Queue.clear(); break;
                }
            } catch (e) {}
        });
    },

    /**
     * Listen for test alerts from obsMode (250ms poll).
     */
    _listenForTestAlerts() {
        this._listenForKey('zap-alerts-test-alert', 250, (value) => {
            try {
                const parsed = JSON.parse(value);
                const { data: alertData, milestones, nonce } = parsed;
                if (this._lastSyncNonces['test-alert'] === nonce) return;
                this._lastSyncNonces['test-alert'] = nonce;

                console.log('Cross-sync: test alert received', alertData.amountSats, 'sats');

                // Queue milestone alerts first so they display before the zap
                if (milestones && milestones.length > 0) {
                    for (const ma of milestones) {
                        if (Queue.isEnabled) {
                            Queue.add(ma);
                        } else {
                            Alerts.display(ma);
                        }
                    }
                }

                if (Queue.isEnabled) {
                    Queue.add(alertData);
                } else {
                    Alerts.display(alertData);
                }
            } catch (e) {}
        });
    },

    /**
     * Broadcast queue state to obsMode whenever the queue changes.
     */
    _broadcastQueueState() {
        Queue.setOnQueueChange((data) => {
            // Update local settings UI
            if (window.Settings) {
                Settings.renderQueueList(data);
                Settings.updateQueueControlButtons();
                Settings.renderQueueHistory();
            }

            // Broadcast to obsMode instance
            try {
                localStorage.setItem('zap-alerts-queue-state', JSON.stringify({
                    isPaused: data.isPaused,
                    isProcessing: data.isProcessing,
                    length: data.length,
                    items: data.items,
                    recentAlerts: (Alerts.recentAlerts || []).slice(0, 50),
                    nonce: Date.now() + '-' + Math.random().toString(36).substr(2, 9)
                }));
            } catch (e) {}
        });
    },

    // ── obsMode listener ────────────────────────────────────────────

    /**
     * Listen for queue state from the main display (250ms poll).
     */
    _listenForQueueState() {
        this._listenForKey('zap-alerts-queue-state', 250, (value) => {
            try {
                const state = JSON.parse(value);
                if (this._lastSyncNonces['queue-state'] === state.nonce) return;
                this._lastSyncNonces['queue-state'] = state.nonce;

                if (window.Settings) {
                    Settings.applyRemoteQueueState(state);
                }
            } catch (e) {}
        });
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
