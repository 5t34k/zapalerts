/**
 * Ticker Widget - Scrolling horizontal ticker of recent zaps
 */

class TickerWidget extends WidgetBase {
    constructor() {
        super('ticker');
        this.entries = [];
        this.trackEl = null;
        this.wrapperEl = null;
        this.animationFrame = null;
        this.scrollPos = 0;
        this.contentWidth = 0;
        this.isPaused = false;
    }

    // Custom init: adds startScroll() after standard lifecycle
    async init(options) {
        await super.init(options);
        this.startScroll();
    }

    buildUI() {
        const style = this.settings.style || {};
        const fontSize = style.fontSize || 24;

        // Create a wrapper for the ticker that has proper dimensions
        this.wrapperEl = document.createElement('div');
        this.wrapperEl.className = 'ticker-wrapper';
        this.wrapperEl.style.position = 'relative';
        this.wrapperEl.style.overflow = 'hidden';
        this.wrapperEl.style.width = '100vw';
        this.wrapperEl.style.height = `${fontSize * 1.5}px`;

        if (style.background && style.background !== 'transparent') {
            this.wrapperEl.style.background = style.background;
        }

        this.trackEl = document.createElement('div');
        this.trackEl.className = 'ticker-track';
        this.trackEl.style.position = 'absolute';
        this.trackEl.style.whiteSpace = 'nowrap';
        this.trackEl.style.top = '50%';
        this.trackEl.style.transform = 'translateY(-50%)';
        this.trackEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.trackEl.style.fontSize = `${fontSize}px`;
        this.trackEl.style.fontWeight = style.fontWeight || 'normal';
        this.trackEl.style.color = style.fontColor || '#FFFFFF';
        if (style.textShadow) {
            this.trackEl.style.textShadow = style.textShadow;
        }

        this.wrapperEl.appendChild(this.trackEl);
        this.container.appendChild(this.wrapperEl);
    }

    // Override: ticker fetches fewer records than the default 10000
    async getFilteredHistory() {
        const maxEntries = this.settings.maxEntries || 20;
        return super.getFilteredHistory(maxEntries * 2);
    }

    processHistoricalData(zaps) {
        const maxEntries = this.settings.maxEntries || 20;
        const minSats = this.settings.minSats || 0;

        this.entries = zaps
            .filter(z => z.amountSats >= minSats)
            .slice(0, maxEntries)
            .map(z => ({
                senderName: z.senderName || 'Anonymous',
                amountSats: z.amountSats,
                fiatAmount: z.fiatAmount ?? null,
            }));
    }

    onZap(zapData) {
        const minSats = this.settings.minSats || 0;
        if (zapData.amountSats < minSats) return;

        if (!this.isInStreamWindow(zapData)) return;

        const maxEntries = this.settings.maxEntries || 20;

        this.entries.unshift({
            senderName: zapData.senderName || 'Anonymous',
            amountSats: zapData.amountSats,
            fiatAmount: zapData.fiatAmount ?? null,
        });

        if (this.entries.length > maxEntries) {
            this.entries.length = maxEntries;
        }

        this.renderTrack();
    }

    // render() delegates to renderTrack() so base class init lifecycle works
    render() {
        this.renderTrack();
    }

    renderTrack() {
        if (this.entries.length === 0) {
            this.trackEl.innerHTML = '';
            return;
        }

        const style = this.settings.style || {};
        const template = this.settings.entryTemplate || '{sender} zapped {amount}';
        const separator = this.settings.separator || ' \u26A1 ';
        const senderColor = style.senderColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';

        const items = this.entries.map(entry => {
            const sender = `<span style="color:${senderColor}">${Utils.escapeHtml(entry.senderName)}</span>`;
            const amount = `<span style="color:${amountColor}">${this.formatDisplayAmount(entry.amountSats, entry.fiatAmount)}</span>`;
            return template
                .replace('{sender}', sender)
                .replace('{amount}', amount);
        });

        const separatorHtml = `<span class="ticker-separator">${Utils.escapeHtml(separator)}</span>`;
        const singleContent = items.join(separatorHtml);
        const singleSegment = singleContent + separatorHtml;

        // Start with 2 copies (same as before) to measure segment width
        this.trackEl.innerHTML = DOMPurify.sanitize(
            singleSegment + singleSegment,
            { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['style', 'class'] }
        );
        const segmentWidth = this.trackEl.scrollWidth / 2;

        // If content is shorter than viewport, add more copies for seamless looping
        const viewportWidth = this.wrapperEl.offsetWidth || window.innerWidth;
        const copies = Math.max(2, Math.ceil(viewportWidth / segmentWidth) + 1);

        if (copies > 2) {
            this.trackEl.innerHTML = DOMPurify.sanitize(
                Array(copies).fill(singleSegment).join(''),
                { ALLOWED_TAGS: ['span'], ALLOWED_ATTR: ['style', 'class'] }
            );
        }

        this.contentWidth = segmentWidth;
    }

    startScroll() {
        const speed = this.settings.scrollSpeed || 50; // pixels per second
        const direction = this.settings.scrollDirection || 'right-to-left';
        const rtl = direction === 'right-to-left';

        // Start position
        if (rtl) {
            this.scrollPos = 0;
        } else {
            this.scrollPos = -this.contentWidth;
        }

        let lastTime = performance.now();

        const step = (now) => {
            if (!this.isPaused && this.contentWidth > 0) {
                const delta = (now - lastTime) / 1000;

                if (rtl) {
                    this.scrollPos -= speed * delta;
                    if (this.scrollPos <= -this.contentWidth) {
                        this.scrollPos += this.contentWidth;
                    }
                } else {
                    this.scrollPos += speed * delta;
                    if (this.scrollPos >= 0) {
                        this.scrollPos -= this.contentWidth;
                    }
                }

                this.trackEl.style.transform = `translateX(${this.scrollPos}px) translateY(-50%)`;
            }

            lastTime = now;
            this.animationFrame = requestAnimationFrame(step);
        };

        this.animationFrame = requestAnimationFrame(step);
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new TickerWidget());
}

window.TickerWidget = TickerWidget;
