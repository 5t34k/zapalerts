/**
 * Auction Widget - Timed zap competition with live leaderboard
 * Three states: idle (waiting), running (countdown + leaderboard), ended (winner)
 */

const AuctionWidget = {
    container: null,
    settings: null,
    auctionState: null,
    zapperTotals: new Map(),   // pubkey → { name, picture, totalSats }
    biggestZap: null,          // { pubkey, name, picture, amountSats }
    countdownInterval: null,
    headerEl: null,
    timerEl: null,
    leaderboardEl: null,
    winnerEl: null,
    idleEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings }) {
        this.container = container;
        this.settings = settings.widgets?.auction || {};
        this.auctionState = Auction.getState();

        this.buildUI();
        this.render();

        // If auction is running, start countdown
        if (this.auctionState.status === 'running') {
            this.startCountdown();
        }

        // Listen for auction state changes from other tabs (via localStorage)
        window.addEventListener('storage', (e) => {
            if (e.key === Auction.STORAGE_KEY) {
                this.onAuctionStateChanged(Auction.getState());
            }
        });

        // Listen for auction state changes from same tab
        document.addEventListener('auction-change', (e) => {
            this.onAuctionStateChanged(e.detail);
        });

        // Poll for auction state changes (OBS compatibility, like zap polling)
        this._lastAuctionJson = localStorage.getItem(Auction.STORAGE_KEY);
        setInterval(() => {
            const raw = localStorage.getItem(Auction.STORAGE_KEY);
            if (raw !== this._lastAuctionJson) {
                this._lastAuctionJson = raw;
                this.onAuctionStateChanged(Auction.getState());
            }
        }, 250);
    },

    /**
     * Build the widget DOM structure
     */
    buildUI() {
        const style = this.settings.style || {};

        // Container layout for auction content
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';

        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        // Header
        this.headerEl = document.createElement('div');
        this.headerEl.className = 'auction-header';
        this.container.appendChild(this.headerEl);

        // Timer
        this.timerEl = document.createElement('div');
        this.timerEl.className = 'auction-timer';
        this.container.appendChild(this.timerEl);

        // Leaderboard
        this.leaderboardEl = document.createElement('div');
        this.leaderboardEl.className = 'auction-leaderboard';
        this.leaderboardEl.style.width = '100%';
        this.leaderboardEl.style.maxWidth = '600px';
        this.leaderboardEl.style.marginTop = '16px';
        this.container.appendChild(this.leaderboardEl);

        // Winner display
        this.winnerEl = document.createElement('div');
        this.winnerEl.className = 'auction-winner';
        this.container.appendChild(this.winnerEl);

        // Idle message
        this.idleEl = document.createElement('div');
        this.idleEl.className = 'auction-idle';
        this.container.appendChild(this.idleEl);
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData) {
        // Re-read auction state from localStorage as a safety check
        // (in case storage event or polling missed a state change)
        if (this.auctionState.status !== 'running') {
            this.auctionState = Auction.getState();
            if (this.auctionState.status !== 'running') return;
        }

        // Verify auction hasn't expired locally
        const now = Math.floor(Date.now() / 1000);
        if (now > this.auctionState.endTime) return;

        // Filter out zaps from clearly before the auction started.
        // Use generous 30s buffer because zap receipt created_at is set by the
        // remote zapper service which may have clock skew vs local machine.
        const ts = zapData.timestamp;
        if (ts && ts < this.auctionState.startTime - 30) return;

        const sats = zapData.amountSats || 0;

        // Use senderPubkey or fallback key for anonymous zaps
        const pubkey = zapData.senderPubkey || ('anon-' + zapData.eventId);

        // Cumulative mode: track total per sender
        const existing = this.zapperTotals.get(pubkey);
        if (existing) {
            existing.totalSats += sats;
            if (zapData.senderName) existing.name = zapData.senderName;
            if (zapData.senderProfile?.picture) existing.picture = zapData.senderProfile.picture;
        } else {
            this.zapperTotals.set(pubkey, {
                name: zapData.senderName || 'Anonymous',
                picture: zapData.senderProfile?.picture || null,
                totalSats: sats
            });
        }

        // Single mode: track biggest individual zap
        if (!this.biggestZap || sats > this.biggestZap.amountSats) {
            this.biggestZap = {
                pubkey: pubkey,
                name: zapData.senderName || 'Anonymous',
                picture: zapData.senderProfile?.picture || null,
                amountSats: sats
            };
        }

        this.render();
    },

    /**
     * Handle settings changes from main app
     */
    onSettingsChanged(settings) {
        this.settings = settings.widgets?.auction || {};
        this.container.innerHTML = '';
        this.buildUI();
        this.render();
    },

    /**
     * Handle auction state changes from settings panel
     */
    onAuctionStateChanged(state) {
        const prevStatus = this.auctionState.status;
        this.auctionState = state;

        if (state.status === 'running' && prevStatus !== 'running') {
            // Auction just started - clear data and start countdown
            this.zapperTotals.clear();
            this.biggestZap = null;
            this.startCountdown();
        } else if (state.status === 'ended' && prevStatus === 'running') {
            // Auction just ended
            this.stopCountdown();
            this.endAuction();
        } else if (state.status === 'idle') {
            // Reset
            this.stopCountdown();
            this.zapperTotals.clear();
            this.biggestZap = null;
        }

        this.render();
    },

    /**
     * Start the countdown timer
     */
    startCountdown() {
        this.stopCountdown();
        this.countdownInterval = setInterval(() => {
            const now = Math.floor(Date.now() / 1000);
            const remaining = this.auctionState.endTime - now;

            if (remaining <= 0) {
                this.stopCountdown();
                // Timer expired - end the auction
                Auction.end();
                return;
            }

            this.renderTimer(remaining);
        }, 200);
    },

    /**
     * Stop the countdown timer
     */
    stopCountdown() {
        if (this.countdownInterval) {
            clearInterval(this.countdownInterval);
            this.countdownInterval = null;
        }
    },

    /**
     * Determine winner and prepare end display
     */
    endAuction() {
        // Winner is determined by mode
        // Rendering happens in render() based on state
    },

    /**
     * Get the winner based on auction mode
     */
    getWinner() {
        const mode = this.auctionState.mode || 'cumulative';

        if (mode === 'single') {
            return this.biggestZap ? {
                name: this.biggestZap.name,
                picture: this.biggestZap.picture,
                amount: this.biggestZap.amountSats
            } : null;
        }

        // Cumulative mode - highest total
        let winner = null;
        for (const [, data] of this.zapperTotals) {
            if (!winner || data.totalSats > winner.amount) {
                winner = {
                    name: data.name,
                    picture: data.picture,
                    amount: data.totalSats
                };
            }
        }
        return winner;
    },

    /**
     * Get sorted leaderboard entries
     */
    getLeaderboard() {
        const positions = this.settings.leaderboardPositions || 5;
        const mode = this.auctionState.mode || 'cumulative';

        if (mode === 'single') {
            // For single mode, still show cumulative totals as a leaderboard
            // but winner is determined by single biggest zap
        }

        return [...this.zapperTotals.values()]
            .sort((a, b) => b.totalSats - a.totalSats)
            .slice(0, positions);
    },

    /**
     * Main render - delegates to state-specific renderers
     */
    render() {
        const status = this.auctionState.status;

        // Hide all sections
        this.headerEl.style.display = 'none';
        this.timerEl.style.display = 'none';
        this.leaderboardEl.style.display = 'none';
        this.winnerEl.style.display = 'none';
        this.idleEl.style.display = 'none';

        if (status === 'running') {
            this.renderRunning();
        } else if (status === 'ended') {
            this.renderEnded();
        } else {
            this.renderIdle();
        }
    },

    /**
     * Render idle state
     */
    renderIdle() {
        const style = this.settings.style || {};
        this.idleEl.style.display = 'block';
        this.idleEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.idleEl.style.fontSize = `${style.fontSize || 24}px`;
        this.idleEl.style.color = style.fontColor || '#FFFFFF';
        this.idleEl.style.textAlign = 'center';
        if (style.textShadow) {
            this.idleEl.style.textShadow = style.textShadow;
        }
        this.idleEl.textContent = '';
    },

    /**
     * Render running state (header + timer + leaderboard)
     */
    renderRunning() {
        const style = this.settings.style || {};

        // Header
        const headerText = this.settings.headerText || 'Zap Auction';
        if (headerText) {
            this.headerEl.style.display = 'block';
            this.headerEl.textContent = headerText;
            this.headerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.headerEl.style.fontSize = `${style.headerFontSize || 28}px`;
            this.headerEl.style.fontWeight = 'bold';
            this.headerEl.style.color = style.headerColor || '#FFFFFF';
            this.headerEl.style.marginBottom = '8px';
            this.headerEl.style.textAlign = 'center';
            if (style.textShadow) {
                this.headerEl.style.textShadow = style.textShadow;
            }
        }

        // Timer
        this.timerEl.style.display = 'block';
        const now = Math.floor(Date.now() / 1000);
        const remaining = Math.max(0, this.auctionState.endTime - now);
        this.renderTimer(remaining);

        // Leaderboard
        this.leaderboardEl.style.display = 'block';
        this.renderLeaderboard();
    },

    /**
     * Render the countdown timer
     */
    renderTimer(secondsLeft) {
        const style = this.settings.style || {};
        const mins = Math.floor(secondsLeft / 60);
        const secs = secondsLeft % 60;
        const display = `${mins}:${String(secs).padStart(2, '0')}`;

        this.timerEl.textContent = display;
        this.timerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.timerEl.style.fontSize = `${(style.fontSize || 24) * 2}px`;
        this.timerEl.style.fontWeight = 'bold';
        this.timerEl.style.color = style.timerColor || '#FF4444';
        this.timerEl.style.textAlign = 'center';
        this.timerEl.style.marginBottom = '12px';
        if (style.textShadow) {
            this.timerEl.style.textShadow = style.textShadow;
        }
    },

    /**
     * Render the leaderboard list
     */
    renderLeaderboard() {
        const entries = this.getLeaderboard();
        const style = this.settings.style || {};
        const showAmounts = this.settings.showAmounts !== false;
        const rowBg = style.rowBackground || 'rgba(0,0,0,0.3)';
        const rowSpacing = style.rowSpacing || 4;
        const nameColor = style.nameColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';

        if (entries.length === 0) {
            this.leaderboardEl.innerHTML = '';
            return;
        }

        let html = '';
        entries.forEach((entry, index) => {
            html += `<div style="display:flex;align-items:center;gap:12px;padding:8px 12px;margin-bottom:${rowSpacing}px;background:${rowBg};border-radius:6px;font-family:${style.fontFamily || 'Arial, sans-serif'};font-size:${style.fontSize || 24}px;${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">`;

            // Rank
            html += `<span style="color:${style.fontColor || '#FFFFFF'};font-weight:bold;min-width:30px">#${index + 1}</span>`;

            // Profile picture
            if (entry.picture) {
                html += `<img src="${Utils.escapeHtml(entry.picture)}" alt=""
                    style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0"
                    onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
            } else {
                html += `<div style="width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,0.1);flex-shrink:0"></div>`;
            }

            // Name
            html += `<span style="color:${nameColor};flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Utils.escapeHtml(entry.name)}</span>`;

            // Amount
            if (showAmounts) {
                html += `<span style="color:${amountColor};font-weight:bold;white-space:nowrap">${Utils.formatAmount(entry.totalSats, null, (window._widgetCurrencySettings || {}).displayCurrency || 'sats')}</span>`;
            }

            html += '</div>';
        });

        this.leaderboardEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'class', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    },

    /**
     * Render ended state (winner display)
     */
    renderEnded() {
        const style = this.settings.style || {};
        const winner = this.getWinner();

        this.winnerEl.style.display = 'flex';
        this.winnerEl.style.flexDirection = 'column';
        this.winnerEl.style.alignItems = 'center';
        this.winnerEl.style.textAlign = 'center';
        this.winnerEl.style.gap = '16px';

        if (!winner) {
            this.winnerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.winnerEl.style.fontSize = `${style.fontSize || 24}px`;
            this.winnerEl.style.color = style.fontColor || '#FFFFFF';
            if (style.textShadow) {
                this.winnerEl.style.textShadow = style.textShadow;
            }
            this.winnerEl.textContent = 'No zaps received!';
            return;
        }

        const template = this.settings.winnerTemplate || '{winner} wins with {amount}!';
        const winnerName = Utils.escapeHtml(winner.name);
        const currency = (window._widgetCurrencySettings || {}).displayCurrency || 'sats';
        const amountFormatted = Utils.formatAmount(winner.amount, null, currency);
        const nameColor = style.nameColor || '#00BFFF';
        const amountColor = style.amountColor || '#FFD700';

        const message = template
            .replace('{winner}', `<span style="color:${nameColor}">${winnerName}</span>`)
            .replace('{amount}', `<span style="color:${amountColor}">${amountFormatted}</span>`);

        let html = '';

        // Winner profile picture
        if (winner.picture) {
            html += `<img src="${Utils.escapeHtml(winner.picture)}" alt=""
                style="width:80px;height:80px;border-radius:50%;object-fit:cover"
                onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
        }

        // Winner message
        html += `<div style="font-family:${style.fontFamily || 'Arial, sans-serif'};font-size:${style.headerFontSize || 28}px;font-weight:bold;color:${style.fontColor || '#FFFFFF'};${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">${message}</div>`;

        this.winnerEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'class', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
};

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(AuctionWidget);
}

window.AuctionWidget = AuctionWidget;
