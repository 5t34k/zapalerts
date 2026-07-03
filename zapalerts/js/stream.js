/**
 * Stream session management
 * Tracks a start time and sessionId for session-based widgets and stats.
 * Always active - use reset() to clear stats and start fresh.
 */

const Stream = {
    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.STREAM,

    /**
     * Get current stream state from localStorage.
     * Auto-initializes if no state exists (including sessionId).
     */
    getState() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (stored) {
                const state = JSON.parse(stored);
                if (state.active && state.startTime) {
                    // Ensure sessionId exists (migration for pre-existing state)
                    if (!state.sessionId) {
                        state.sessionId = this._generateSessionId();
                        this.saveState(state);
                    }
                    return state;
                }
            }
        } catch (error) {
            console.error('Failed to read stream state:', error);
        }
        // Auto-initialize: always active
        const state = {
            active: true,
            startTime: Math.floor(Date.now() / 1000),
            sessionId: this._generateSessionId()
        };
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
     * Get the current session ID
     */
    get sessionId() {
        return this.getState().sessionId;
    },

    /**
     * Reset stats - ends current session and starts a new one.
     */
    reset() {
        // Emit session-end BEFORE clearing
        const oldState = this.getState();
        this._emitSessionEnd(oldState);

        const state = {
            active: true,
            startTime: Math.floor(Date.now() / 1000),
            sessionId: this._generateSessionId()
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
    },

    /**
     * Emit session-end event with session summary
     */
    _emitSessionEnd(state) {
        const endTime = Math.floor(Date.now() / 1000);
        document.dispatchEvent(new CustomEvent('session-end', {
            detail: {
                sessionId: state.sessionId,
                startTime: state.startTime,
                endTime,
                duration: endTime - state.startTime
            }
        }));
    },

    /**
     * Generate a unique session ID
     */
    _generateSessionId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        // Fallback UUID v4
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = Math.random() * 16 | 0;
            return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
        });
    }
};

// Make available globally
window.Stream = Stream;
