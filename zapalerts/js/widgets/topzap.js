/**
 * Top Zap Widget - Shows the single biggest individual zap this stream
 */

const TopZapWidget = {
    container: null,
    settings: null,
    streamStartTime: null,
    topZap: null, // { amountSats, senderName, senderPicture }
    contentEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.topZap || {};
        this.streamStartTime = streamStartTime;

        this.buildUI();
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

        this.contentEl = document.createElement('div');
        this.contentEl.className = 'topzap-content';
        this.contentEl.style.display = 'flex';
        this.contentEl.style.alignItems = 'center';
        this.contentEl.style.gap = '16px';
        this.contentEl.style.transition = 'opacity 0.3s ease';
        this.container.appendChild(this.contentEl);
    },

    /**
     * Load historical top zap from IndexedDB
     */
    async loadHistoricalData() {
        try {
            const since = this.streamStartTime || 0;
            const recentZaps = await History.getRecentZaps(10000);
            const filtered = since > 0
                ? recentZaps.filter(z => z.timestamp >= since)
                : recentZaps;

            const minSats = this.settings.minSats || 0;
            let top = null;
            for (const zap of filtered) {
                if (zap.amountSats < minSats) continue;
                if (!top || zap.amountSats > top.amountSats) {
                    top = {
                        amountSats: zap.amountSats,
                        senderName: zap.senderName || 'Anonymous',
                        senderPicture: zap.senderPicture || null
                    };
                }
            }
            this.topZap = top;
        } catch (error) {
            console.error('Failed to load historical data:', error);
        }
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData) {
        if (this.streamStartTime && zapData.timestamp < this.streamStartTime) return;

        const minSats = this.settings.minSats || 0;
        if (zapData.amountSats < minSats) return;

        if (!this.topZap || zapData.amountSats > this.topZap.amountSats) {
            // Fade out, update, fade in
            this.contentEl.style.opacity = '0';
            setTimeout(() => {
                this.topZap = {
                    amountSats: zapData.amountSats,
                    senderName: zapData.senderName || 'Anonymous',
                    senderPicture: zapData.senderProfile?.picture || null
                };
                this.render();
                this.contentEl.style.opacity = '1';
            }, 300);
        }
    },

    /**
     * Render the display
     */
    render() {
        if (!this.topZap) {
            this.contentEl.innerHTML = '';
            return;
        }

        const style = this.settings.style || {};
        const senderColor = style.senderColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';

        let html = '';

        // Profile picture
        if (this.settings.showProfilePicture && this.topZap.senderPicture) {
            const safeUrl = this.topZap.senderPicture;
            const size = this.settings.pictureSize || 48;
            html += `<img src="${Utils.escapeHtml(safeUrl)}" alt=""
                style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover"
                onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
        }

        // Text
        const template = this.settings.textTemplate || 'Top Zap: {sender} - {amount} sats';
        const sender = `<span style="color:${senderColor}">${Utils.escapeHtml(this.topZap.senderName)}</span>`;
        const amount = `<span style="color:${amountColor}">${Utils.formatSats(this.topZap.amountSats)}</span>`;
        const text = template.replace('{sender}', sender).replace('{amount}', amount);

        html += `<div style="font-family:${style.fontFamily || 'Arial, sans-serif'};font-size:${style.fontSize || 32}px;font-weight:${style.fontWeight || 'bold'};color:${style.fontColor || '#FFFFFF'};${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">${text}</div>`;

        this.contentEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['span', 'img', 'div'],
            ALLOWED_ATTR: ['style', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
};

// Register with widget base
if (window.WidgetBase) {
    WidgetBase.registerWidget(TopZapWidget);
}

window.TopZapWidget = TopZapWidget;
