/**
 * Auction state management
 * Cross-tab auction state backed by localStorage (same pattern as stream.js)
 */

const Auction = {
    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.AUCTION,

    /**
     * Get current auction state from localStorage
     */
    getState() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (stored) {
                return JSON.parse(stored);
            }
        } catch (error) {
            console.error('Failed to read auction state:', error);
        }
        return { status: 'idle', startTime: null, endTime: null, mode: 'cumulative' };
    },

    /**
     * Save auction state to localStorage
     */
    saveState(state) {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            console.error('Failed to save auction state:', error);
        }
    },

    /**
     * Check if auction is currently running
     */
    get isRunning() {
        return this.getState().status === 'running';
    },

    /**
     * Check if auction has ended (winner displayed)
     */
    get isEnded() {
        return this.getState().status === 'ended';
    },

    /**
     * Start a new auction
     * @param {number} duration - Duration in seconds
     * @param {string} mode - 'cumulative' or 'single'
     */
    start(duration, mode) {
        const now = Math.floor(Date.now() / 1000);
        const state = {
            status: 'running',
            startTime: now,
            endTime: now + duration,
            mode: mode || 'cumulative'
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * End the auction early (manual end)
     */
    end() {
        const current = this.getState();
        const state = {
            status: 'ended',
            startTime: current.startTime,
            endTime: Math.floor(Date.now() / 1000),
            mode: current.mode
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * Reset auction back to idle
     */
    reset() {
        const state = {
            status: 'idle',
            startTime: null,
            endTime: null,
            mode: 'cumulative'
        };
        this.saveState(state);
        this.emitChange(state);
    },

    /**
     * Emit an auction state change event (for same-tab listeners)
     */
    emitChange(state) {
        document.dispatchEvent(new CustomEvent('auction-change', {
            detail: state
        }));
    }
};

// Make available globally
window.Auction = Auction;
