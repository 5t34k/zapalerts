/**
 * Poll state management
 * Cross-tab poll state backed by localStorage (same pattern as auction-state.js)
 */

const Poll = {
    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.POLL,

    /**
     * Get current poll state from localStorage
     */
    getState() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (stored) {
                return JSON.parse(stored);
            }
        } catch (error) {
            console.error('Failed to read poll state:', error);
        }
        return { status: 'idle', title: '', options: [], startTime: null, endTime: null };
    },

    /**
     * Save poll state to localStorage
     */
    saveState(state) {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            console.error('Failed to save poll state:', error);
        }
    },

    /**
     * Check if poll is currently running
     */
    get isRunning() {
        return this.getState().status === 'running';
    },

    /**
     * Check if poll has ended
     */
    get isEnded() {
        return this.getState().status === 'ended';
    },

    /**
     * Start a new poll
     * @param {Object} config - { title, options: [{name, keyword}], duration }
     */
    start(config) {
        const now = Math.floor(Date.now() / 1000);
        const state = {
            status: 'running',
            title: config.title || 'Poll',
            options: (config.options || []).map(opt => ({
                name: opt.name,
                keyword: opt.keyword.toLowerCase(),
                votes: 0,
                voters: []
            })),
            startTime: now,
            endTime: config.duration ? now + config.duration : null
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * End the poll (manual or timer expiry)
     */
    end() {
        const current = this.getState();
        const state = {
            ...current,
            status: 'ended',
            endTime: Math.floor(Date.now() / 1000)
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * Reset poll back to idle
     */
    reset() {
        const state = {
            status: 'idle',
            title: '',
            options: [],
            startTime: null,
            endTime: null
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * Add a vote to an option
     * @param {number} optionIndex - Index of the option being voted for
     * @param {Object} zapData - { amountSats, senderPubkey, senderName, senderProfile }
     * @param {number} maxVoters - Maximum voters to track per option
     */
    addVote(optionIndex, zapData, maxVoters) {
        const state = this.getState();
        if (state.status !== 'running') return;
        if (optionIndex < 0 || optionIndex >= state.options.length) return;

        // Deduplicate by eventId to prevent multi-instance double-counting
        const eventId = zapData.eventId;
        if (eventId) {
            if (!state._seenIds) state._seenIds = {};
            if (state._seenIds[eventId]) return;
            state._seenIds[eventId] = 1;
        }

        const option = state.options[optionIndex];
        option.votes += zapData.amountSats || 0;

        // Track voter info (capped to avoid localStorage bloat)
        const max = maxVoters || CONSTANTS.MAX_VOTERS_PER_POLL_OPTION;
        if (option.voters.length < max) {
            option.voters.push({
                pubkey: zapData.senderPubkey || null,
                name: zapData.senderName || 'Anonymous',
                picture: zapData.senderProfile?.picture || null,
                amount: zapData.amountSats || 0
            });
        }

        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * Match a message against poll keywords. Returns the index of the first matching option, or -1.
     * @param {string} message - The zap message to check
     * @returns {number} Index of matching option, or -1
     */
    matchKeyword(message) {
        if (!message) return -1;
        const state = this.getState();
        if (state.status !== 'running') return -1;

        const msgLower = message.toLowerCase();
        for (let i = 0; i < state.options.length; i++) {
            const keyword = state.options[i].keyword;
            if (keyword && msgLower.includes(keyword)) {
                return i;
            }
        }
        return -1;
    },

    /**
     * Emit a poll state change event (for same-tab listeners)
     */
    emitChange(state) {
        document.dispatchEvent(new CustomEvent('poll-change', {
            detail: state
        }));
    }
};

// Make available globally
window.Poll = Poll;
