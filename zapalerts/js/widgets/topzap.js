/**
 * Top Zap Widget - Shows the single biggest individual zap this stream
 */

class TopZapWidget extends WidgetBase {
    constructor() {
        super('topZap');
        this.topZap = null;
        this.contentEl = null;
    }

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
    }

    processHistoricalData(zaps) {
        const minSats = this.settings.minSats || 0;
        let top = null;
        for (const zap of zaps) {
            if (zap.amountSats < minSats) continue;
            if (!top || zap.amountSats > top.amountSats) {
                top = {
                    amountSats: zap.amountSats,
                    senderName: zap.senderName || 'Anonymous',
                    senderPicture: zap.senderPicture || null,
                    fiatAmount: zap.fiatAmount ?? null,
                };
            }
        }
        this.topZap = top;
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;

        const minSats = this.settings.minSats || 0;
        if (zapData.amountSats < minSats) return;

        if (!this.topZap || zapData.amountSats > this.topZap.amountSats) {
            // Fade out, update, fade in
            this.contentEl.style.opacity = '0';
            setTimeout(() => {
                this.topZap = {
                    amountSats: zapData.amountSats,
                    senderName: zapData.senderName || 'Anonymous',
                    senderPicture: zapData.senderProfile?.picture || null,
                    fiatAmount: zapData.fiatAmount ?? null,
                };
                this.render();
                this.contentEl.style.opacity = '1';
            }, 300);
        }
    }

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
        const template = this.settings.textTemplate || 'Top Zap: {sender} - {amount}';
        const sender = `<span style="color:${senderColor}">${Utils.escapeHtml(this.topZap.senderName)}</span>`;
        const amount = `<span style="color:${amountColor}">${this.formatDisplayAmount(this.topZap.amountSats, this.topZap.fiatAmount)}</span>`;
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
    WidgetRuntime.registerWidget(new TopZapWidget());
}

window.TopZapWidget = TopZapWidget;
