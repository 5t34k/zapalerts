/**
 * Leaderboard Widget - Ranked list of top zappers by cumulative sats
 */

class LeaderboardWidget extends WidgetBase {
    constructor() {
        super('leaderboard');
        this.initZapperTotals();
        this.headerEl = null;
        this.listEl = null;
    }

    buildUI() {
        const style = this.settings.style || {};

        // Container layout for leaderboard content
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';

        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        // Header
        const headerText = this.settings.headerText || 'Zap Leaderboard';
        if (headerText) {
            this.headerEl = document.createElement('div');
            this.headerEl.className = 'leaderboard-header';
            this.headerEl.textContent = headerText;
            this.headerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.headerEl.style.fontSize = `${style.headerFontSize || 28}px`;
            this.headerEl.style.fontWeight = 'bold';
            this.headerEl.style.color = style.headerColor || '#FFFFFF';
            this.headerEl.style.marginBottom = '16px';
            if (style.textShadow) {
                this.headerEl.style.textShadow = style.textShadow;
            }
            this.container.appendChild(this.headerEl);
        }

        // List container
        this.listEl = document.createElement('div');
        this.listEl.className = 'leaderboard-list';
        this.listEl.style.width = '100%';
        this.listEl.style.maxWidth = '600px';
        this.container.appendChild(this.listEl);
    }

    processHistoricalData(zaps) {
        this.zapperTotals.clear();
        for (const zap of zaps) {
            this.updateZapperTotal(zap);
        }
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;
        if (!zapData.senderPubkey) return;

        this.updateZapperTotal(zapData);
        this.render();
    }

    render() {
        const positions = this.settings.positions || 5;
        const entries = this.getSortedZappers(positions);
        const style = this.settings.style || {};
        const showPictures = this.settings.showProfilePictures !== false;
        const showAmounts = this.settings.showAmounts !== false;
        const showRanks = this.settings.showRankNumbers !== false;
        const pictureSize = style.pictureSize || 36;
        const rowBg = style.rowBackground || 'rgba(0,0,0,0.3)';
        const rowSpacing = style.rowSpacing || 4;
        const nameColor = style.nameColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';
        const rankColor = style.rankColor || '#AAAAAA';

        if (entries.length === 0) {
            this.listEl.innerHTML = '';
            return;
        }

        let html = '';
        entries.forEach((entry, index) => {
            html += `<div class="leaderboard-row" style="display:flex;align-items:center;gap:12px;padding:8px 12px;margin-bottom:${rowSpacing}px;background:${rowBg};border-radius:6px;font-family:${style.fontFamily || 'Arial, sans-serif'};font-size:${style.fontSize || 20}px;${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">`;

            // Rank
            if (showRanks) {
                html += `<span style="color:${rankColor};font-weight:bold;min-width:30px">#${index + 1}</span>`;
            }

            // Profile picture
            if (showPictures && entry.picture) {
                html += `<img src="${Utils.escapeHtml(entry.picture)}" alt=""
                    style="width:${pictureSize}px;height:${pictureSize}px;border-radius:50%;object-fit:cover;flex-shrink:0"
                    onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
            } else if (showPictures) {
                html += `<div style="width:${pictureSize}px;height:${pictureSize}px;border-radius:50%;background:rgba(255,255,255,0.1);flex-shrink:0"></div>`;
            }

            // Name
            html += `<span style="color:${nameColor};flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Utils.escapeHtml(entry.name)}</span>`;

            // Amount
            if (showAmounts) {
                html += `<span style="color:${amountColor};font-weight:bold;white-space:nowrap">${this.formatDisplayAmount(entry.totalSats, entry.totalFiat)}</span>`;
            }

            html += '</div>';
        });

        this.listEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'class', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new LeaderboardWidget());
}

window.LeaderboardWidget = LeaderboardWidget;
