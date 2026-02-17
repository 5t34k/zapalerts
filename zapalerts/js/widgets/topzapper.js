/**
 * Top Zapper Widget - Shows the user who has sent the most cumulative sats this stream
 */

const TopZapperWidget = {
    container: null,
    settings: null,
    streamStartTime: null,
    zapperTotals: new Map(), // pubkey → { name, picture, totalSats }
    topZapper: null, // { pubkey, name, picture, totalSats }
    contentEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.topZapper || {};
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
        this.contentEl.className = 'topzapper-content';
        this.contentEl.style.display = 'flex';
        this.contentEl.style.alignItems = 'center';
        this.contentEl.style.gap = '16px';
        this.contentEl.style.transition = 'opacity 0.3s ease';
        this.container.appendChild(this.contentEl);
    },

    /**
     * Load historical data and compute top zapper
     */
    async loadHistoricalData() {
        try {
            const since = this.streamStartTime || 0;
            const recentZaps = await History.getRecentZaps(10000);
            const filtered = since > 0
                ? recentZaps.filter(z => z.timestamp >= since)
                : recentZaps;

            this.zapperTotals.clear();
            for (const zap of filtered) {
                if (!zap.senderPubkey) continue;
                const existing = this.zapperTotals.get(zap.senderPubkey);
                if (existing) {
                    existing.totalSats += zap.amountSats || 0;
                    // Update name/picture if we have better data
                    if (zap.senderName) existing.name = zap.senderName;
                    if (zap.senderPicture) existing.picture = zap.senderPicture;
                } else {
                    this.zapperTotals.set(zap.senderPubkey, {
                        name: zap.senderName || 'Anonymous',
                        picture: zap.senderPicture || null,
                        totalSats: zap.amountSats || 0
                    });
                }
            }

            this.updateTopZapper();
        } catch (error) {
            console.error('Failed to load historical data:', error);
        }
    },

    /**
     * Update who the top zapper is
     */
    updateTopZapper() {
        const minSats = this.settings.minSats || 0;
        let top = null;
        let topPubkey = null;

        for (const [pubkey, data] of this.zapperTotals) {
            if (data.totalSats < minSats) continue;
            if (!top || data.totalSats > top.totalSats) {
                top = data;
                topPubkey = pubkey;
            }
        }

        this.topZapper = top ? { pubkey: topPubkey, ...top } : null;
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData) {
        if (this.streamStartTime && zapData.timestamp < this.streamStartTime) return;
        if (!zapData.senderPubkey) return;

        const existing = this.zapperTotals.get(zapData.senderPubkey);
        if (existing) {
            existing.totalSats += zapData.amountSats || 0;
            if (zapData.senderName) existing.name = zapData.senderName;
            if (zapData.senderProfile?.picture) existing.picture = zapData.senderProfile.picture;
        } else {
            this.zapperTotals.set(zapData.senderPubkey, {
                name: zapData.senderName || 'Anonymous',
                picture: zapData.senderProfile?.picture || null,
                totalSats: zapData.amountSats || 0
            });
        }

        const prevTop = this.topZapper?.pubkey;
        this.updateTopZapper();

        // Animate if top zapper changed
        if (this.topZapper && this.topZapper.pubkey !== prevTop) {
            this.contentEl.style.opacity = '0';
            setTimeout(() => {
                this.render();
                this.contentEl.style.opacity = '1';
            }, 300);
        } else {
            this.render();
        }
    },

    /**
     * Render the display
     */
    render() {
        if (!this.topZapper) {
            this.contentEl.innerHTML = '';
            return;
        }

        const style = this.settings.style || {};
        const senderColor = style.senderColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';

        let html = '';

        // Profile picture
        if (this.settings.showProfilePicture && this.topZapper.picture) {
            const size = this.settings.pictureSize || 48;
            html += `<img src="${Utils.escapeHtml(this.topZapper.picture)}" alt=""
                style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover"
                onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
        }

        // Text
        const template = this.settings.textTemplate || 'Top Zapper: {sender} - {amount} sats';
        const sender = `<span style="color:${senderColor}">${Utils.escapeHtml(this.topZapper.name)}</span>`;
        const amount = `<span style="color:${amountColor}">${Utils.formatSats(this.topZapper.totalSats)}</span>`;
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
    WidgetBase.registerWidget(TopZapperWidget);
}

window.TopZapperWidget = TopZapperWidget;
