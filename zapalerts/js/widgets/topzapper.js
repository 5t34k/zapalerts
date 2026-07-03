/**
 * Top Zapper Widget - Shows the user who has sent the most cumulative sats this stream
 */

class TopZapperWidget extends WidgetBase {
    constructor() {
        super('topZapper');
        this.initZapperTotals();
        this.topZapper = null;
        this.contentEl = null;
    }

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
    }

    processHistoricalData(zaps) {
        this.zapperTotals.clear();
        for (const zap of zaps) {
            this.updateZapperTotal(zap);
        }
        this.updateTopZapper();
    }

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
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;
        if (!zapData.senderPubkey) return;

        this.updateZapperTotal(zapData);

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
    }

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
        const template = this.settings.textTemplate || 'Top Zapper: {sender} - {amount}';
        const sender = `<span style="color:${senderColor}">${Utils.escapeHtml(this.topZapper.name)}</span>`;
        const amount = `<span style="color:${amountColor}">${this.formatDisplayAmount(this.topZapper.totalSats, this.topZapper.totalFiat)}</span>`;
        const text = template.replace('{sender}', sender).replace('{amount}', amount);

        html += `<div style="font-family:${style.fontFamily || 'Arial, sans-serif'};font-size:${style.fontSize || 32}px;font-weight:${style.fontWeight || 'bold'};color:${style.fontColor || '#FFFFFF'};${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">${text}</div>`;

        this.contentEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['span', 'img', 'div'],
            ALLOWED_ATTR: ['style', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new TopZapperWidget());
}

window.TopZapperWidget = TopZapperWidget;
