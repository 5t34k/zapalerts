/**
 * Stream session management
 * Tracks a start time for session-based widgets and stats.
 * Always active - use reset() to clear stats and start fresh.
 */

const Stream = {
    STORAGE_KEY: 'zap-alerts-stream',

    /**
     * Get current stream state from localStorage.
     * Auto-initializes if no state exists.
     */
    getState() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (stored) {
                const state = JSON.parse(stored);
                if (state.active && state.startTime) {
                    return state;
                }
            }
        } catch (error) {
            console.error('Failed to read stream state:', error);
        }
        // Auto-initialize: always active
        const state = { active: true, startTime: Math.floor(Date.now() / 1000) };
        this.saveState(state);
        return state;
    },

    /**
     * Save stream state to localStorage
     */
    saveState(state) {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(state));
        } catch (error) {
            console.error('Failed to save stream state:', error);
        }
    },

    /**
     * Always active
     */
    get isActive() {
        return true;
    },

    /**
     * Get the start time of the current session (unix timestamp in seconds)
     */
    get startTime() {
        return this.getState().startTime;
    },

    /**
     * Reset stats - clears session zaps and sets a new start time.
     */
    reset() {
        // Clear session zaps
        try {
            localStorage.removeItem('zap-alerts-session-zaps');
        } catch (e) { console.warn('Failed to remove session zaps:', e); }

        const state = {
            active: true,
            startTime: Math.floor(Date.now() / 1000)
        };
        this.saveState(state);
        this.emitChange(state);
        return true;
    },

    /**
     * Emit a stream state change event
     */
    emitChange(state) {
        document.dispatchEvent(new CustomEvent('stream-change', {
            detail: state
        }));
    }
};

// Make available globally
window.Stream = Stream;
