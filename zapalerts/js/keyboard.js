/**
 * Keyboard shortcut handling
 * Only active on the main overlay when settings panel is closed
 */

const Keyboard = {
    lastDisplayedAlert: null,

    /**
     * Initialize keyboard shortcuts
     */
    init() {
        document.addEventListener('keydown', (e) => this.handleKeyDown(e));
    },

    /**
     * Store the last displayed alert for replay
     */
    setLastAlert(alertData) {
        this.lastDisplayedAlert = alertData;
    },

    /**
     * Handle keydown events
     */
    handleKeyDown(e) {
        // Disabled when settings panel is open
        if (SettingsPanel.isOpen) {
            // Escape closes settings
            if (e.key === 'Escape') {
                e.preventDefault();
                SettingsPanel.close();
            }
            return;
        }

        switch (e.key) {
            case 'Enter':
                e.preventDefault();
                this.triggerTestZap();
                break;

            case ' ':
                e.preventDefault();
                this.togglePauseResume();
                break;

            case 'ArrowRight':
                e.preventDefault();
                this.nextZap();
                break;

            case 'ArrowLeft':
                e.preventDefault();
                this.replayLastZap();
                break;

            case 'Escape':
                // Nothing to close
                break;
        }
    },

    /**
     * Trigger a test zap using current test settings
     */
    triggerTestZap() {
        const amount = parseInt(document.getElementById('test-amount')?.value) || 21000;
        const sender = document.getElementById('test-sender')?.value || 'Satoshi';
        const message = document.getElementById('test-message')?.value || 'I love using zap alerts!';
        Alerts.sendTestAlert(amount, sender, message);
    },

    /**
     * Toggle queue pause/resume
     */
    togglePauseResume() {
        if (Queue.isPaused) {
            Queue.resume();
        } else {
            Queue.pause();
        }
    },

    /**
     * Process next zap in queue
     */
    nextZap() {
        if (Queue.isPaused && Queue.length > 0) {
            Queue.processOne();
        }
    },

    /**
     * Replay the last displayed alert
     */
    async replayLastZap() {
        if (!this.lastDisplayedAlert) return;

        const settings = Storage.load();
        const replayMode = settings.globalSettings?.replayMode || 'full';

        if (replayMode === 'full') {
            await Alerts.display(this.lastDisplayedAlert);
        } else {
            // Quick display - show without animation or sound
            await Alerts.displayQuick(this.lastDisplayedAlert);
        }
    }
};

// Make available globally
window.Keyboard = Keyboard;
