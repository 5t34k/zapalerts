/**
 * Widget base - shared initialization and routing for widget pages
 * Receives zap data from the main app via localStorage storage event (single source of truth)
 */

const WidgetRuntime = {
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

            // Takeover widget plays sounds — needs audio activation in browsers
            if (!isOBS && this.widgetType === 'takeover' &&
                AudioEngine.ctx && AudioEngine.ctx.state === 'suspended') {
                this._showAudioActivation();
            }

            // Propagate currency settings to widget pages
            window._widgetCurrencySettings = this.settings.currency || {};
            const displayCurrency = window._widgetCurrencySettings.displayCurrency || 'sats';
            if (displayCurrency !== 'sats') {
                // Read rate from localStorage cache (written by app.html — the sole price source)
                ExchangeRate.loadCachedRate(displayCurrency);
            }
            // Subscribe to currency config from app.html (single source of truth).
            // includeCurrent: true ensures we pick up data even if app.html published
            // before this widget subscribed (OBS race condition).
            SyncBus.subscribe('currency-config', (data) => {
                const changed = window._widgetCurrencySettings.displayCurrency !== data.displayCurrency
                             || !ExchangeRate.rate;
                if (data.rate && data.currency) {
                    ExchangeRate.rate = data.rate;
                    ExchangeRate.currency = data.currency;
                    ExchangeRate.lastFetched = data.lastFetched;
                }
                if (data.displayCurrency) {
                    window._widgetCurrencySettings.displayCurrency = data.displayCurrency;
                }
                // Re-render widget if currency state changed
                if (changed && this.widget && this.widget.render) {
                    this.widget.render();
                }
            }, { includeCurrent: true });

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
     * Apply chroma key background color from settings
     */
    _showAudioActivation() {
        const overlay = document.createElement('div');
        overlay.id = 'audio-activation';
        overlay.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;' +
            'justify-content:center;background:rgba(0,0,0,0.85);z-index:9999;cursor:pointer;';
        overlay.innerHTML = '<div style="text-align:center;color:#e0e0e0;font-family:sans-serif;">' +
            '<div style="font-size:48px;margin-bottom:16px;">&#128264;</div>' +
            '<div style="font-size:18px;font-weight:bold;margin-bottom:8px;">Click to Enable Audio</div>' +
            '<div style="font-size:13px;opacity:0.7;">Required by browser autoplay policy</div></div>';
        overlay.addEventListener('click', () => {
            if (AudioEngine.ctx && AudioEngine.ctx.state === 'suspended') {
                AudioEngine.ctx.resume();
            }
            overlay.remove();
        });
        document.body.appendChild(overlay);
    },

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
            // Resolve media keys (async, fire-and-forget for initial paint)
            MediaStore.resolve(bgImage).then(url => {
                if (url) {
                    boxEl.style.backgroundImage = `url(${url})`;
                    boxEl.style.backgroundSize = 'cover';
                    boxEl.style.backgroundPosition = 'center';
                    boxEl.style.backgroundRepeat = 'no-repeat';
                }
            });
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
     * Two channels:
     * 1. postMessage - works with file:// protocol (when opened via App)
     * 2. SyncBus - storage event + OBS polling fallback (handles nonce dedup internally)
     */
    listenForZaps() {
        let lastEventId = null;

        const processZap = (zapData) => {
            // Dedup by event ID (covers postMessage + SyncBus delivering the same zap)
            if (zapData.eventId && zapData.eventId === lastEventId) return;
            lastEventId = zapData.eventId || null;
            this.handleZap(zapData);
        };

        // postMessage (works with file:// when opened via main app)
        window.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'zap-alerts-zap' && e.data.data) {
                processZap(e.data.data);
            }
        });

        // SyncBus (replaces storage event + polling)
        SyncBus.subscribe('zap', (zapData) => {
            processZap(zapData);
        });

        console.log('Widget listening for zaps from main app');
    },

    /**
     * Listen for settings changes via localStorage storage event
     * (fires when another tab modifies localStorage)
     */
    listenForSettingsChanges() {
        const applySettings = () => {
            this.settings = Storage.load();
            const prevCurrency = window._widgetCurrencySettings.displayCurrency || 'sats';
            window._widgetCurrencySettings = this.settings.currency || {};
            this.applyChromaKey();
            this.updateBackgroundBox();

            // Update exchange rate when currency changes
            const newCurrency = window._widgetCurrencySettings.displayCurrency || 'sats';
            if (newCurrency !== 'sats') {
                ExchangeRate.loadCachedRate(newCurrency);
            }

            if (this.widget && this.widget.onSettingsChanged) {
                this.widget.onSettingsChanged(this.settings);
            }

            // Re-render when currency mode changed
            if (newCurrency !== prevCurrency && this.widget && this.widget.render) {
                this.widget.render();
            }
        };

        // Storage event (cross-tab, instant)
        window.addEventListener('storage', (e) => {
            if (e.key === Storage.STORAGE_KEY) applySettings();
        });

        // SyncBus polling fallback (OBS cross-process where storage events don't fire)
        SyncBus.subscribe('settings-sync', applySettings);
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
            const normalized = ZapEvent.fromBroadcast(zapData);
            this.widget.onZap(normalized, options);
        }
    }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => WidgetRuntime.init());
} else {
    WidgetRuntime.init();
}

// Make available globally
window.WidgetRuntime = WidgetRuntime;
