/**
 * Counter Widget - Running total of sats received this stream
 */

const CounterWidget = {
    container: null,
    settings: null,
    streamStartTime: null,
    totalSats: 0,
    zapCount: 0,
    displayedSats: 0,
    animationFrame: null,

    /**
     * Initialize the counter widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.counter || {};
        this.streamStartTime = streamStartTime;

        this.buildUI();

        // Load historical data from IndexedDB
        await this.loadHistoricalData();
        this.render();
    },

    /**
     * Build the widget DOM
     */
    buildUI() {
        const style = this.settings.style || {};

        // Note: container positioning is handled by widget-base.js background box wrapper
        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        this.textEl = document.createElement('div');
        this.textEl.className = 'counter-text';
        this.textEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.textEl.style.fontSize = `${style.fontSize || 48}px`;
        this.textEl.style.fontWeight = style.fontWeight || 'bold';
        this.textEl.style.color = style.fontColor || '#FFFFFF';
        if (style.textShadow) {
            this.textEl.style.textShadow = style.textShadow;
        }
        this.textEl.style.whiteSpace = 'nowrap';

        this.container.appendChild(this.textEl);
    },

    /**
     * Load historical totals from IndexedDB
     */
    async loadHistoricalData() {
        try {
            const since = this.streamStartTime || 0;
            const recentZaps = await History.getRecentZaps(10000);
            const filtered = since > 0
                ? recentZaps.filter(z => z.timestamp >= since)
                : recentZaps;

            this.totalSats = 0;
            this.zapCount = 0;
            for (const zap of filtered) {
                this.totalSats += zap.amountSats || 0;
                this.zapCount++;
            }
            this.displayedSats = this.totalSats;
        } catch (error) {
            console.error('Failed to load historical data:', error);
        }
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData) {
        // Only count zaps from after stream start
        if (this.streamStartTime && zapData.timestamp < this.streamStartTime) {
            return;
        }

        this.totalSats += zapData.amountSats || 0;
        this.zapCount++;

        if (this.settings.countAnimation) {
            this.animateCount();
        } else {
            this.displayedSats = this.totalSats;
            this.render();
        }
    },

    /**
     * Animate the counter counting up to the new total
     */
    animateCount() {
        if (this.animationFrame) {
            cancelAnimationFrame(this.animationFrame);
        }

        const start = this.displayedSats;
        const end = this.totalSats;
        const duration = this.settings.animationDuration || 1000;
        const startTime = performance.now();

        const step = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            // Ease out cubic
            const eased = 1 - Math.pow(1 - progress, 3);

            this.displayedSats = Math.round(start + (end - start) * eased);
            this.render();

            if (progress < 1) {
                this.animationFrame = requestAnimationFrame(step);
            } else {
                this.displayedSats = end;
                this.render();
                this.animationFrame = null;
            }
        };

        this.animationFrame = requestAnimationFrame(step);
    },

    /**
     * Render the counter display
     */
    render() {
        const style = this.settings.style || {};
        const amountColor = style.amountColor || '#FFD700';
        const formattedAmount = `<span style="color:${amountColor}">${Utils.formatSats(this.displayedSats)}</span>`;

        let template;
        if (this.settings.showZapCount) {
            template = this.settings.countTemplate || '{amount} sats ({count} zaps)';
        } else {
            template = this.settings.textTemplate || 'Total: {amount} sats';
        }

        const text = template
            .replace('{amount}', formattedAmount)
            .replace('{count}', this.zapCount);

        this.textEl.innerHTML = DOMPurify.sanitize(text, {
            ALLOWED_TAGS: ['span'],
            ALLOWED_ATTR: ['style']
        });
    }
};

// Register with widget base
if (window.WidgetBase) {
    WidgetBase.registerWidget(CounterWidget);
}

window.CounterWidget = CounterWidget;
