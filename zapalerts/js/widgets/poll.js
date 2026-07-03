/**
 * Poll Widget - Vote with your sats! Real-time bar chart with optional timer.
 * Three states: idle (waiting), running (bars + timer), ended (winner announcement)
 */

const PollWidget = {
    container: null,
    settings: null,
    pollState: null,
    countdownInterval: null,
    headerEl: null,
    instructionsEl: null,
    timerEl: null,
    barsEl: null,
    winnerEl: null,
    idleEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings }) {
        this.container = container;
        this.settings = settings.widgets?.poll || {};
        this.pollState = Poll.getState();

        this.buildUI();
        this.render();

        // If poll is running with a timer, start countdown
        if (this.pollState.status === 'running' && this.pollState.endTime) {
            this.startCountdown();
        }

        // Listen for poll state changes from other tabs (via localStorage)
        window.addEventListener('storage', (e) => {
            if (e.key === Poll.STORAGE_KEY) {
                this.onPollStateChanged(Poll.getState());
            }
        });

        // Listen for poll state changes from same tab
        document.addEventListener('poll-change', (e) => {
            this.onPollStateChanged(e.detail);
        });

        // Poll for state changes (OBS compatibility)
        this._lastPollJson = localStorage.getItem(Poll.STORAGE_KEY);
        setInterval(() => {
            const raw = localStorage.getItem(Poll.STORAGE_KEY);
            if (raw !== this._lastPollJson) {
                this._lastPollJson = raw;
                this.onPollStateChanged(Poll.getState());
            }
        }, 250);
    },

    /**
     * Build the widget DOM structure
     */
    buildUI() {
        const style = this.settings.style || {};

        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';
        this.container.style.width = '500px';
        this.container.style.maxWidth = '100%';

        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        // Header / Title
        this.headerEl = document.createElement('div');
        this.headerEl.className = 'poll-header';
        this.container.appendChild(this.headerEl);

        // Instructions
        this.instructionsEl = document.createElement('div');
        this.instructionsEl.className = 'poll-instructions';
        this.container.appendChild(this.instructionsEl);

        // Timer
        this.timerEl = document.createElement('div');
        this.timerEl.className = 'poll-timer';
        this.container.appendChild(this.timerEl);

        // Bar chart area
        this.barsEl = document.createElement('div');
        this.barsEl.className = 'poll-bars';
        this.barsEl.style.width = '100%';
        this.barsEl.style.maxWidth = '600px';
        this.barsEl.style.marginTop = '12px';
        this.container.appendChild(this.barsEl);

        // Winner display
        this.winnerEl = document.createElement('div');
        this.winnerEl.className = 'poll-winner';
        this.container.appendChild(this.winnerEl);

        // Idle message
        this.idleEl = document.createElement('div');
        this.idleEl.className = 'poll-idle';
        this.container.appendChild(this.idleEl);
    },

    /**
     * Handle incoming zap - re-read poll state (votes written by app.js)
     */
    onZap(zapData) {
        // Re-read state since app.js writes votes via Poll.addVote()
        this.pollState = Poll.getState();
        this.render();
    },

    /**
     * Handle settings changes from main app
     */
    onSettingsChanged(settings) {
        this.settings = settings.widgets?.poll || {};
        this.container.innerHTML = '';
        this.buildUI();
        this.render();
    },

    /**
     * Handle poll state changes
     */
    onPollStateChanged(state) {
        const prevStatus = this.pollState.status;
        this.pollState = state;

        if (state.status === 'running' && prevStatus !== 'running') {
            // Poll just started
            if (state.endTime) {
                this.startCountdown();
            }
        } else if (state.status === 'ended' && prevStatus === 'running') {
            // Poll just ended
            this.stopCountdown();
        } else if (state.status === 'idle') {
            // Reset
            this.stopCountdown();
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
            const remaining = this.pollState.endTime - now;

            if (remaining <= 0) {
                this.stopCountdown();
                Poll.end();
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
     * Get the default bar colors palette
     */
    getBarColors() {
        return this.settings.barColors || [
            '#4FC3F7', '#FF7043', '#66BB6A', '#AB47BC',
            '#FFD54F', '#EF5350', '#26C6DA', '#EC407A'
        ];
    },

    /**
     * Get the winning option index (highest votes)
     */
    getWinnerIndex() {
        const options = this.pollState.options || [];
        if (options.length === 0) return -1;

        let maxVotes = -1;
        let winnerIdx = -1;
        for (let i = 0; i < options.length; i++) {
            if (options[i].votes > maxVotes) {
                maxVotes = options[i].votes;
                winnerIdx = i;
            }
        }
        return maxVotes > 0 ? winnerIdx : -1;
    },

    /**
     * Main render - delegates to state-specific renderers
     */
    render() {
        const status = this.pollState.status;

        // Hide all sections
        this.headerEl.style.display = 'none';
        this.instructionsEl.style.display = 'none';
        this.timerEl.style.display = 'none';
        this.barsEl.style.display = 'none';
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
     * Render running state (header + timer + bars)
     */
    renderRunning() {
        const style = this.settings.style || {};

        // Header / Title
        const title = this.pollState.title;
        if (title) {
            this.headerEl.style.display = 'block';
            this.headerEl.textContent = title;
            this.headerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.headerEl.style.fontSize = `${style.headerFontSize || 32}px`;
            this.headerEl.style.fontWeight = 'bold';
            this.headerEl.style.color = style.headerColor || '#FFFFFF';
            this.headerEl.style.marginBottom = '8px';
            this.headerEl.style.textAlign = 'center';
            if (style.textShadow) {
                this.headerEl.style.textShadow = style.textShadow;
            }
        }

        // Instructions
        this.renderInstructions();

        // Timer
        if (this.pollState.endTime) {
            this.timerEl.style.display = 'block';
            const now = Math.floor(Date.now() / 1000);
            const remaining = Math.max(0, this.pollState.endTime - now);
            this.renderTimer(remaining);
        }

        // Bars
        this.barsEl.style.display = 'block';
        this.renderBars();
    },

    /**
     * Render instructions text below the header
     */
    renderInstructions() {
        const text = this.settings.instructionsText;
        if (!text) return;

        const style = this.settings.style || {};
        this.instructionsEl.style.display = 'block';
        this.instructionsEl.textContent = text;
        this.instructionsEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.instructionsEl.style.fontSize = `${Math.max(12, (style.fontSize || 20) - 4)}px`;
        this.instructionsEl.style.color = style.fontColor || '#FFFFFF';
        this.instructionsEl.style.opacity = '0.8';
        this.instructionsEl.style.textAlign = 'center';
        this.instructionsEl.style.marginBottom = '8px';
        if (style.textShadow) {
            this.instructionsEl.style.textShadow = style.textShadow;
        }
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
        this.timerEl.style.fontSize = `${(style.fontSize || 24) * 1.5}px`;
        this.timerEl.style.fontWeight = 'bold';
        this.timerEl.style.color = style.timerColor || '#FF4444';
        this.timerEl.style.textAlign = 'center';
        this.timerEl.style.marginBottom = '8px';
        if (style.textShadow) {
            this.timerEl.style.textShadow = style.textShadow;
        }
    },

    /**
     * Render the bar chart
     */
    renderBars(highlightWinner) {
        const options = this.pollState.options || [];
        const style = this.settings.style || {};
        const colors = this.getBarColors();
        const barHeight = this.settings.barHeight || 40;
        const barStyle = this.settings.barStyle || 'rounded';
        const showVoters = this.settings.showVoters || false;
        const showVoterNames = this.settings.showVoterNames !== false;
        const showVoterPictures = this.settings.showVoterPictures !== false;
        const maxVotersDisplay = this.settings.maxVotersPerOption || 10;
        const borderRadius = barStyle === 'rounded' ? `${barHeight / 2}px` : '4px';
        const winnerIdx = highlightWinner !== undefined ? highlightWinner : -1;

        // Find max votes for proportional sizing
        let maxVotes = 0;
        for (const opt of options) {
            if (opt.votes > maxVotes) maxVotes = opt.votes;
        }

        if (options.length === 0) {
            this.barsEl.innerHTML = '';
            return;
        }

        // Calculate max keyword length for uniform alignment
        let maxKeywordLen = 0;
        for (const opt of options) {
            if (opt.keyword && opt.keyword.length > maxKeywordLen) {
                maxKeywordLen = opt.keyword.length;
            }
        }
        // Estimate keyword column width: ch units + padding
        const keywordColWidth = maxKeywordLen > 0 ? `${maxKeywordLen + 1}ch` : '0';

        let html = '';
        options.forEach((option, index) => {
            const color = colors[index % colors.length];
            const pct = maxVotes > 0 ? (option.votes / maxVotes) * 100 : 0;
            const isWinner = index === winnerIdx;
            const optNameColor = style.optionNameColor || '#FFFFFF';
            const voteColor = style.voteColor || '#FFFFFF';
            const fontSize = style.fontSize || 20;

            html += `<div style="margin-bottom:${showVoters ? '4px' : '12px'}">`;

            // Keyword + Option label + vote count
            html += `<div style="display:flex;align-items:center;margin-bottom:4px;gap:10px;font-family:${style.fontFamily || 'Arial, sans-serif'};${style.textShadow ? 'text-shadow:' + style.textShadow : ''}">`;
            // Keyword (fixed-width column, colored to match bar)
            html += `<span style="color:${color};font-size:${fontSize}px;font-weight:bold;min-width:${keywordColWidth};text-align:left;flex-shrink:0">${Utils.escapeHtml(option.keyword || '')}</span>`;
            // Option name
            html += `<span style="color:${optNameColor};font-size:${fontSize}px;font-weight:${style.fontWeight || 'bold'};flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${Utils.escapeHtml(option.name)}${isWinner ? ' <span style="color:#FFD700;font-size:' + (fontSize + 4) + 'px">WINNER!</span>' : ''}</span>`;
            // Vote count
            html += `<span style="color:${voteColor};font-size:${fontSize - 2}px;flex-shrink:0;white-space:nowrap">${Utils.formatAmount(option.votes, null, (window._widgetCurrencySettings || {}).displayCurrency || 'sats')}</span>`;
            html += `</div>`;

            // Bar track + fill
            html += `<div style="width:100%;height:${barHeight}px;background:rgba(255,255,255,0.1);border-radius:${borderRadius};overflow:hidden;${isWinner ? 'box-shadow:0 0 12px ' + color : ''}">`;
            html += `<div style="width:${pct}%;height:100%;background:${color};border-radius:${borderRadius};transition:width 0.5s ease;min-width:${option.votes > 0 ? '2px' : '0'}"></div>`;
            html += `</div>`;

            // Voter display
            if (showVoters && option.voters && option.voters.length > 0) {
                const displayVoters = option.voters.slice(-maxVotersDisplay);
                html += `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;margin-bottom:8px">`;
                for (const voter of displayVoters) {
                    html += `<div style="display:flex;align-items:center;gap:3px">`;
                    if (showVoterPictures && voter.picture) {
                        html += `<img src="${Utils.escapeHtml(voter.picture)}" alt="" style="width:20px;height:20px;border-radius:50%;object-fit:cover" onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
                    }
                    if (showVoterNames) {
                        html += `<span style="font-size:12px;color:rgba(255,255,255,0.7);font-family:${style.fontFamily || 'Arial, sans-serif'}">${Utils.escapeHtml(voter.name)}</span>`;
                    }
                    html += `</div>`;
                }
                html += `</div>`;
            }

            html += `</div>`;
        });

        this.barsEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'class', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    },

    /**
     * Render ended state (winner highlight)
     */
    renderEnded() {
        const style = this.settings.style || {};
        const winnerIdx = this.getWinnerIndex();
        const options = this.pollState.options || [];

        // Show header
        const title = this.pollState.title;
        if (title) {
            this.headerEl.style.display = 'block';
            this.headerEl.textContent = title;
            this.headerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.headerEl.style.fontSize = `${style.headerFontSize || 32}px`;
            this.headerEl.style.fontWeight = 'bold';
            this.headerEl.style.color = style.headerColor || '#FFFFFF';
            this.headerEl.style.marginBottom = '8px';
            this.headerEl.style.textAlign = 'center';
            if (style.textShadow) {
                this.headerEl.style.textShadow = style.textShadow;
            }
        }

        // Show bars with winner highlighted
        this.barsEl.style.display = 'block';
        this.renderBars(winnerIdx);

        // Winner announcement
        if (winnerIdx >= 0) {
            const winner = options[winnerIdx];
            const template = this.settings.winnerTemplate || '{option} wins with {votes}!';
            const currency = (window._widgetCurrencySettings || {}).displayCurrency || 'sats';
            const winnerText = template
                .replace('{option}', winner.name)
                .replace('{votes}', Utils.formatAmount(winner.votes, null, currency));

            this.winnerEl.style.display = 'block';
            this.winnerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.winnerEl.style.fontSize = `${style.headerFontSize || 32}px`;
            this.winnerEl.style.fontWeight = 'bold';
            this.winnerEl.style.color = '#FFD700';
            this.winnerEl.style.textAlign = 'center';
            this.winnerEl.style.marginTop = '16px';
            if (style.textShadow) {
                this.winnerEl.style.textShadow = style.textShadow;
            }
            this.winnerEl.textContent = winnerText;
        } else {
            this.winnerEl.style.display = 'block';
            this.winnerEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
            this.winnerEl.style.fontSize = `${style.fontSize || 24}px`;
            this.winnerEl.style.color = style.fontColor || '#FFFFFF';
            this.winnerEl.style.textAlign = 'center';
            this.winnerEl.style.marginTop = '16px';
            if (style.textShadow) {
                this.winnerEl.style.textShadow = style.textShadow;
            }
            this.winnerEl.textContent = 'No votes received!';
        }
    }
};

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(PollWidget);
}

window.PollWidget = PollWidget;
