/**
 * Leaderboard Widget - Ranked list of top zappers by cumulative sats
 */

const LeaderboardWidget = {
    container: null,
    settings: null,
    streamStartTime: null,
    zapperTotals: new Map(), // pubkey → { name, picture, totalSats }
    headerEl: null,
    listEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.leaderboard || {};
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
    },

    /**
     * Load historical data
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
        } catch (error) {
            console.error('Failed to load historical data:', error);
        }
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

        this.render();
    },

    /**
     * Get sorted leaderboard entries
     */
    getLeaderboard() {
        const positions = this.settings.positions || 5;
        return [...this.zapperTotals.values()]
            .sort((a, b) => b.totalSats - a.totalSats)
            .slice(0, positions);
    },

    /**
     * Render the leaderboard
     */
    render() {
        const entries = this.getLeaderboard();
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
                html += `<span style="color:${amountColor};font-weight:bold;white-space:nowrap">${Utils.formatSats(entry.totalSats)} sats</span>`;
            }

            html += '</div>';
        });

        this.listEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'class', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
};

// Register with widget base
if (window.WidgetBase) {
    WidgetBase.registerWidget(LeaderboardWidget);
}

window.LeaderboardWidget = LeaderboardWidget;
