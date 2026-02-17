/**
 * Widget base - shared initialization and routing for widget pages
 * Receives zap data from the main app via localStorage storage event (single source of truth)
 */

const WidgetBase = {
    settings: null,
    widgetType: null,
    widget: null,
    /**
     * Valid widget types and their script paths
     */
    WIDGET_TYPES: {
        topzap: 'js/widgets/topzap.js',
        topzapper: 'js/widgets/topzapper.js',
        leaderboard: 'js/widgets/leaderboard.js',
        allzappers: 'js/widgets/allzappers.js',
        counter: 'js/widgets/counter.js',
        ticker: 'js/widgets/ticker.js',
        target: 'js/widgets/target.js',
        auction: 'js/widgets/auction.js',
        poll: 'js/widgets/poll.js',
        takeover: 'js/widgets/takeover.js',
        hypemeter: 'js/widgets/hypemeter.js'
    },

    WIDGET_DISPLAY_NAMES: {
        topzap: 'Top Zap',
        topzapper: 'Top Zapper',
        leaderboard: 'Leaderboard',
        allzappers: 'All Zappers',
        counter: 'Counter',
        ticker: 'Ticker',
        target: 'Target',
        auction: 'Auction',
        poll: 'Poll',
        takeover: 'Takeover',
        hypemeter: 'Hype Meter'
    },

    /**
     * Initialize the widget page
     */
    async init() {
        try {
            // Parse widget type from URL
            const params = new URLSearchParams(window.location.search);
            this.widgetType = params.get('type');

            if (!this.widgetType || !this.WIDGET_TYPES[this.widgetType]) {
                document.getElementById('widget-error').classList.remove('hidden');
                document.title = 'ZA - Unknown Widget';
                return;
            }

            document.title = `ZA - ${this.WIDGET_DISPLAY_NAMES[this.widgetType] || this.widgetType}`;

            // Load settings
            this.settings = Storage.load();

            // Initialize AudioEngine for OBS browser source audio capture
            const isOBS = (window.innerWidth === 600 && window.innerHeight === 600) ||
                          /OBS/i.test(navigator.userAgent);
            AudioEngine.init(isOBS);

            // Apply chroma key color from settings
            this.applyChromaKey();

            // Initialize IndexedDB for history (used by widgets to load historical data)
            try {
                await History.init();
            } catch (error) {
                console.error('Failed to initialize history database:', error);
            }

            // Load the widget script and initialize it (shows historical data immediately)
            await this.loadWidgetScript(this.WIDGET_TYPES[this.widgetType]);

            // Get the container and potentially wrap it for background box
            const container = document.getElementById('widget-container');
            const contentContainer = this.setupBackgroundBox(container);

            if (this.widget && this.widget.init) {
                await this.widget.init({
                    container: contentContainer,
                    settings: this.settings,
                    streamStartTime: Stream.startTime
                });
            }

            // Replay session zaps not already in IndexedDB (catches test zaps
            // and any zaps received before this widget was opened)
            await this.replaySessionZaps();

            // Listen for new zaps from the main app
            this.listenForZaps();

            // Listen for settings changes from the main app
            this.listenForSettingsChanges();

            // Listen for stats reset (reload page to clear all in-memory state)
            this.listenForReset();

        } catch (error) {
            console.error('Widget initialization failed:', error);
        }
    },

    /**
     * Replay session zaps that aren't already loaded from IndexedDB.
     * This ensures widgets opened mid-session see all prior zaps,
     * including test zaps which are never written to IndexedDB.
     */
    async replaySessionZaps() {
        try {
            const raw = localStorage.getItem('zap-alerts-session-zaps');
            if (!raw) return;
            const sessionZaps = JSON.parse(raw);
            if (!Array.isArray(sessionZaps) || sessionZaps.length === 0) return;

            // Get eventIds already loaded from IndexedDB to avoid double-counting
            const knownIds = new Set();
            try {
                const dbZaps = await History.getRecentZaps(10000);
                for (const z of dbZaps) {
                    if (z.eventId) knownIds.add(z.eventId);
                }
            } catch (e) {}

            let replayed = 0;
            for (const zap of sessionZaps) {
                if (!zap.eventId || !knownIds.has(zap.eventId)) {
                    this.handleZap(zap, { replay: true });
                    replayed++;
                }
            }
            if (replayed > 0) {
                console.log(`Replayed ${replayed} session zaps not in IndexedDB`);
            }
        } catch (error) {
            console.error('Failed to replay session zaps:', error);
        }
    },

    /**
     * Apply chroma key background color from settings
     */
    applyChromaKey() {
        const transparent = this.settings.globalSettings?.transparentBackground;
        const chromaColor = transparent ? 'transparent' : (this.settings.globalSettings?.chromaKeyColor || '#00FF00');
        document.body.style.backgroundColor = chromaColor;
        document.documentElement.style.setProperty('--chroma-key', chromaColor);
    },

    /**
     * Setup background box wrapper (always creates structure for later toggling)
     * @param {HTMLElement} container - The widget container element
     * @returns {HTMLElement} The container for widget content
     */
    setupBackgroundBox(container) {
        // Map widget type to settings key
        const settingsKeyMap = {
            topzap: 'topZap',
            topzapper: 'topZapper',
            leaderboard: 'leaderboard',
            allzappers: 'allZappers',
            counter: 'counter',
            ticker: 'ticker',
            target: 'target',
            auction: 'auction',
            poll: 'poll',
            takeover: 'takeover',
            hypemeter: 'hypemeter'
        };

        const settingsKey = settingsKeyMap[this.widgetType];
        const bgBox = this.settings.widgets?.[settingsKey]?.backgroundBox;
        const enabled = bgBox && bgBox.enabled;

        // Create the background box wrapper (always create for future toggling)
        const boxWrapper = document.createElement('div');
        boxWrapper.className = 'widget-bgbox';
        boxWrapper.id = 'widget-bgbox';

        // Create inner content container
        const contentContainer = document.createElement('div');
        contentContainer.className = 'widget-bgbox-content';
        contentContainer.id = 'widget-bgbox-content';

        // Append content container to box wrapper
        boxWrapper.appendChild(contentContainer);

        // Append box wrapper to original container (CSS handles centering)
        container.appendChild(boxWrapper);

        // Apply initial styles or hide if disabled
        if (enabled) {
            this.applyBackgroundBoxStyles(boxWrapper, bgBox);
        } else {
            // When disabled, make the box invisible but still structurally present
            boxWrapper.style.background = 'none';
            boxWrapper.style.border = 'none';
            boxWrapper.style.padding = '0';
            boxWrapper.style.display = 'inline-block';
        }

        return contentContainer;
    },

    /**
     * Apply background box styles
     */
    applyBackgroundBoxStyles(boxEl, bgBox) {
        if (!boxEl || !bgBox) return;

        // Size mode
        if (bgBox.sizeMode === 'fixed') {
            boxEl.style.width = `${bgBox.fixedWidth || 400}px`;
            boxEl.style.height = `${bgBox.fixedHeight || 200}px`;
            boxEl.style.overflow = 'hidden';
        } else {
            // Auto mode - use inline-block to shrink-wrap content
            boxEl.style.display = 'inline-block';
            boxEl.style.width = 'auto';
            boxEl.style.height = 'auto';
        }

        // Padding
        const padding = bgBox.padding ?? 20;
        boxEl.style.padding = `${padding}px`;

        // Background color
        const bgColor = bgBox.backgroundColor || 'transparent';
        boxEl.style.backgroundColor = bgColor;

        // Background image
        const bgImage = bgBox.backgroundImage || bgBox.backgroundImageUrl;
        if (bgImage) {
            boxEl.style.backgroundImage = `url(${bgImage})`;
            boxEl.style.backgroundSize = 'cover';
            boxEl.style.backgroundPosition = 'center';
            boxEl.style.backgroundRepeat = 'no-repeat';
        } else {
            boxEl.style.backgroundImage = 'none';
        }

        // Border
        if (bgBox.borderEnabled) {
            const borderWidth = bgBox.borderWidth || 2;
            const borderStyle = bgBox.borderStyle || 'solid';
            const borderColor = bgBox.borderColor || 'transparent';
            boxEl.style.border = `${borderWidth}px ${borderStyle} ${borderColor}`;
        } else {
            boxEl.style.border = 'none';
        }

        // Border radius
        const borderRadius = bgBox.borderRadius ?? 8;
        boxEl.style.borderRadius = `${borderRadius}px`;

        // Box sizing
        boxEl.style.boxSizing = 'border-box';
    },

    /**
     * Update background box when settings change
     */
    updateBackgroundBox() {
        const boxEl = document.getElementById('widget-bgbox');
        if (!boxEl) return;

        const settingsKeyMap = {
            topzap: 'topZap',
            topzapper: 'topZapper',
            leaderboard: 'leaderboard',
            allzappers: 'allZappers',
            counter: 'counter',
            ticker: 'ticker',
            target: 'target',
            auction: 'auction',
            poll: 'poll',
            takeover: 'takeover',
            hypemeter: 'hypemeter'
        };

        const settingsKey = settingsKeyMap[this.widgetType];
        const bgBox = this.settings.widgets?.[settingsKey]?.backgroundBox;

        if (bgBox && bgBox.enabled) {
            this.applyBackgroundBoxStyles(boxEl, bgBox);
        } else {
            // When disabled, make the box invisible but keep structure
            boxEl.style.background = 'none';
            boxEl.style.backgroundImage = 'none';
            boxEl.style.border = 'none';
            boxEl.style.padding = '0';
            boxEl.style.borderRadius = '0';
            boxEl.style.display = 'inline-block';
            boxEl.style.width = 'auto';
            boxEl.style.height = 'auto';
        }
    },

    /**
     * Listen for zap data broadcast from the main app.
     * Three methods for maximum compatibility:
     * 1. postMessage - works with file:// protocol (primary, when opened via App)
     * 2. storage event - works on same-origin (localhost, regular browser tabs)
     * 3. localStorage polling - works in OBS (separate CEF processes, shared storage on disk)
     */
    listenForZaps() {
        // Dedup: track last processed event ID + nonce to prevent double-processing
        let lastEventId = null;
        let lastNonce = null;

        // Initialize last nonce from current localStorage to skip stale data on load
        const current = localStorage.getItem('zap-alerts-zap');
        if (current) {
            try { lastNonce = JSON.parse(current).nonce || null; } catch (e) {}
        }

        const processZap = (zapData, nonce) => {
            // Dedup by event ID (covers postMessage + localStorage delivering the same zap)
            if (zapData.eventId && zapData.eventId === lastEventId) return;
            // Dedup by nonce (covers storage event + polling delivering the same zap)
            if (nonce && nonce === lastNonce) return;

            lastEventId = zapData.eventId || null;
            if (nonce) lastNonce = nonce;
            this.handleZap(zapData);
        };

        // Method 1: postMessage (works with file:// when opened via main app)
        window.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'zap-alerts-zap' && e.data.data) {
                processZap(e.data.data, null);
            }
        });

        // Method 2: storage event (fires in other tabs on the same origin)
        window.addEventListener('storage', (e) => {
            if (e.key === 'zap-alerts-zap' && e.newValue) {
                try {
                    const parsed = JSON.parse(e.newValue);
                    if (parsed && parsed.data) {
                        processZap(parsed.data, parsed.nonce);
                    }
                } catch (error) {
                    console.error('Failed to parse zap broadcast:', error);
                }
            }
        });

        // Method 3: localStorage polling (works in OBS where storage events don't fire cross-process)
        setInterval(() => {
            const raw = localStorage.getItem('zap-alerts-zap');
            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    if (parsed && parsed.data) {
                        processZap(parsed.data, parsed.nonce);
                    }
                } catch (e) {}
            }
        }, 250);

        console.log('Widget listening for zaps from main app');
    },

    /**
     * Listen for settings changes via localStorage storage event
     * (fires when another tab modifies localStorage)
     */
    listenForSettingsChanges() {
        window.addEventListener('storage', (e) => {
            if (e.key === Storage.STORAGE_KEY) {
                this.settings = Storage.load();
                this.applyChromaKey();
                this.updateBackgroundBox();

                if (this.widget && this.widget.onSettingsChanged) {
                    this.widget.onSettingsChanged(this.settings);
                }
            }
        });
    },

    /**
     * Listen for stats reset and reload the page when detected.
     * Uses storage event (cross-tab) + polling (OBS compatibility).
     */
    listenForReset() {
        let lastStartTime = Stream.startTime;

        const checkReset = () => {
            const currentStartTime = Stream.startTime;
            if (currentStartTime !== lastStartTime) {
                console.log('Stats reset detected, reloading widget');
                location.reload();
            }
        };

        // Storage event fires in other tabs when localStorage changes
        window.addEventListener('storage', (e) => {
            if (e.key === Stream.STORAGE_KEY) {
                checkReset();
            }
        });

        // Polling for OBS where storage events don't fire cross-process
        setInterval(checkReset, 1000);
    },

    /**
     * Load a widget script dynamically
     */
    loadWidgetScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = resolve;
            script.onerror = () => {
                console.error(`Failed to load widget script: ${src}`);
                resolve(); // Don't reject - show error gracefully
            };
            document.body.appendChild(script);
        });
    },

    /**
     * Register a widget (called by individual widget scripts)
     */
    registerWidget(widget) {
        this.widget = widget;
    },

    /**
     * Handle incoming zap data from the main app
     * Data is already enriched with profile info and filtered
     */
    handleZap(zapData, options) {
        if (this.widget && this.widget.onZap) {
            this.widget.onZap(zapData, options);
        }
    }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => WidgetBase.init());
} else {
    WidgetBase.init();
}

// Make available globally
window.WidgetBase = WidgetBase;
