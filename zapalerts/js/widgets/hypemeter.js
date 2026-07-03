/**
 * Hype Meter Widget - Cumulative progress bar that fills with incoming zaps
 * When filled, signals the Screen Takeover widget via localStorage
 */

const HypeMeterWidget = {
    container: null,
    settings: null,
    currentSats: 0,
    currentFiat: 0,
    goalSats: 100000,
    titleEl: null,
    trackEl: null,
    fillEl: null,
    textEl: null,
    _streamStartTime: null,

    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.HYPE_METER,

    /**
     * Initialize the widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.hypemeter || {};
        this.goalSats = this.settings.goalSats || 100000;
        this._streamStartTime = streamStartTime;

        // Restore state from localStorage
        this.loadState();

        this.buildUI();
        this.render();
    },

    /**
     * Build the widget DOM structure
     */
    buildUI() {
        const style = this.settings.style || {};
        const barHeight = this.settings.barHeight || 40;
        const barRadius = this.settings.barRadius ?? 4;

        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';
        this.container.style.width = '100%';

        // Meter container
        const meter = document.createElement('div');
        meter.className = 'hype-meter';
        meter.style.minWidth = '400px';
        meter.style.maxWidth = '800px';

        // Title text (above the bar)
        this.titleEl = document.createElement('div');
        this.titleEl.className = 'hype-meter-title';
        this.titleEl.style.fontFamily = style.titleFontFamily || 'Arial, sans-serif';
        this.titleEl.style.fontSize = `${style.titleFontSize || 24}px`;
        this.titleEl.style.fontWeight = style.titleFontWeight || 'bold';
        this.titleEl.style.color = style.titleColor || '#FFFFFF';
        if (style.titleTextShadow) {
            this.titleEl.style.textShadow = style.titleTextShadow;
        }
        this.titleEl.style.marginBottom = '8px';
        this.titleEl.style.textAlign = 'center';
        const titleText = this.settings.titleText || '';
        if (titleText) {
            this.titleEl.textContent = titleText;
        } else {
            this.titleEl.style.display = 'none';
        }
        meter.appendChild(this.titleEl);

        // Track
        this.trackEl = document.createElement('div');
        this.trackEl.className = 'hype-meter-track';
        this.trackEl.style.height = `${barHeight}px`;
        this.trackEl.style.backgroundColor = this.settings.trackColor || '#333333';
        this.trackEl.style.borderRadius = `${barRadius}px`;
        this.trackEl.style.position = 'relative';
        this.trackEl.style.overflow = 'hidden';

        // Fill
        this.fillEl = document.createElement('div');
        this.fillEl.className = 'hype-meter-fill';
        this.fillEl.style.height = '100%';
        this.fillEl.style.borderRadius = `${barRadius}px`;
        this.fillEl.style.transition = 'width 0.5s ease';
        this.applyFillStyle();

        // Text overlay
        this.textEl = document.createElement('div');
        this.textEl.className = 'hype-meter-text';
        this.textEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.textEl.style.fontSize = `${style.fontSize || 20}px`;
        this.textEl.style.fontWeight = style.fontWeight || 'bold';
        this.textEl.style.color = style.fontColor || '#FFFFFF';
        if (style.textShadow) {
            this.textEl.style.textShadow = style.textShadow;
        }

        this.trackEl.appendChild(this.fillEl);
        this.trackEl.appendChild(this.textEl);
        meter.appendChild(this.trackEl);
        this.container.appendChild(meter);
    },

    /**
     * Apply fill bar gradient/solid style
     */
    applyFillStyle() {
        const fillColor = this.settings.fillColor || '#FFD700';
        const useGradient = this.settings.fillGradient !== false;
        const gradientEnd = this.settings.fillGradientEnd || '#FF6B6B';

        if (useGradient) {
            this.fillEl.style.background = `linear-gradient(90deg, ${fillColor}, ${gradientEnd})`;
        } else {
            this.fillEl.style.background = fillColor;
        }
    },

    /**
     * Load state from localStorage
     */
    loadState() {
        try {
            const raw = localStorage.getItem(this.STORAGE_KEY);
            if (raw) {
                const state = JSON.parse(raw);
                // Only restore if same stream
                if (state.streamStartTime === this._streamStartTime) {
                    this.currentSats = state.currentSats || 0;
                    this.currentFiat = state.currentFiat || 0;
                } else {
                    this.currentSats = 0;
                    this.currentFiat = 0;
                }
            }
        } catch (e) {
            console.error('Failed to load hype meter state:', e);
        }
    },

    /**
     * Save state to localStorage
     */
    saveState() {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                currentSats: this.currentSats,
                currentFiat: this.currentFiat,
                goalSats: this.goalSats,
                filled: false,
                streamStartTime: this._streamStartTime
            }));
        } catch (e) {
            console.error('Failed to save hype meter state:', e);
        }
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData, options) {
        // Skip if hype meter is disabled
        if (this.settings.enabled === false) return;
        // Skip replayed session zaps — state is already persisted in localStorage
        if (options?.replay) return;

        const sats = zapData.amountSats || 0;
        const fiat = zapData.fiatAmount != null ? zapData.fiatAmount
            : (typeof ExchangeRate !== 'undefined' && ExchangeRate.rate ? ExchangeRate.satsToFiat(sats) : 0);
        this.currentSats += sats;
        this.currentFiat += fiat;

        // Check if meter filled
        if (this.currentSats >= this.goalSats) {
            // Auto-reset if enabled (do this before writing filled flag)
            const resetOnFill = this.settings.resetOnFill !== false;
            if (resetOnFill) {
                this.currentSats = 0;
                this.currentFiat = 0;
            }

            // Signal takeover widget — write filled: true LAST
            // Skip saveState() which would overwrite with filled: false
            try {
                localStorage.setItem(this.STORAGE_KEY, JSON.stringify({
                    currentSats: this.currentSats,
                    currentFiat: this.currentFiat,
                    goalSats: this.goalSats,
                    filled: true,
                    streamStartTime: this._streamStartTime
                }));
            } catch (e) { console.warn('Failed to save hype meter state:', e); }

            this.render();
            return;
        }

        this.saveState();
        this.render();
    },

    /**
     * Handle settings changes from main app
     */
    onSettingsChanged(settings) {
        this.settings = settings.widgets?.hypemeter || {};
        this.goalSats = this.settings.goalSats || 100000;
        this.container.innerHTML = '';
        this.buildUI();
        this.render();
    },

    /**
     * Render the meter
     */
    render() {
        const pct = this.goalSats > 0 ? Math.min(100, (this.currentSats / this.goalSats) * 100) : 0;
        this.fillEl.style.width = `${pct}%`;

        // Update text
        const template = this.settings.textTemplate || '{current} / {goal}';
        const currency = (window._widgetCurrencySettings || {}).displayCurrency || 'sats';
        const text = template
            .replace('{current}', Utils.formatAmount(this.currentSats, this.currentFiat, currency))
            .replace('{goal}', Utils.formatAmount(this.goalSats, null, currency))
            .replace('{percent}', `${Math.floor(pct)}%`);
        this.textEl.textContent = text;
    }
};

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(HypeMeterWidget);
}

window.HypeMeterWidget = HypeMeterWidget;
