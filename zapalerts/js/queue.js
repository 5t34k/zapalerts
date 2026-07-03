/**
 * Alert queue management
 */

const Queue = {
    queue: [],
    isProcessing: false,
    isPaused: false,
    settings: null,
    onQueueChange: null,

    /**
     * Initialize the queue with settings
     */
    init(settings) {
        this.settings = settings;
        this.queue = [];
        this.isProcessing = false;
        this.isPaused = false;
    },

    /**
     * Update settings reference
     */
    updateSettings(settings) {
        this.settings = settings;
    },

    /**
     * Add an alert to the queue
     */
    add(alertData) {
        const queueSettings = this.settings?.queue || {};
        const maxSize = queueSettings.maxQueueSize || CONSTANTS.MAX_QUEUE_SIZE;

        // Check if queue is full
        if (this.queue.length >= maxSize) {
            console.warn('Queue full, dropping oldest alert');
            this.queue.shift();
        }

        // Add to queue
        this.queue.push(alertData);

        // Sort queue based on sort mode
        this.sortQueue();

        // Notify listeners of queue change
        this.notifyQueueChange();

        // Pre-warm TTS for upcoming alerts (next 2-3 in queue)
        this._prewarmTTS();

        // Start processing if not already and not paused
        if (!this.isProcessing && !this.isPaused) {
            this.processNext();
        }

        return this.queue.length;
    },

    /**
     * Process the next alert in the queue
     */
    async processNext() {
        // Don't process if paused
        if (this.isPaused) {
            this.isProcessing = false;
            this.notifyQueueChange();
            return;
        }

        if (this.queue.length === 0) {
            this.isProcessing = false;
            this.notifyQueueChange();
            return;
        }

        this.isProcessing = true;
        const alertData = this.queue.shift();

        // Notify listeners of queue change
        this.notifyQueueChange();

        try {
            // Display the alert and wait for it to complete
            await Alerts.display(alertData);

            // Notify after display so Recent Alerts list updates
            this.notifyQueueChange();

            // Wait for delay between alerts
            const delay = this.settings?.queue?.delayBetweenAlerts || CONSTANTS.DEFAULT_QUEUE_DELAY;
            await this.sleep(delay);

        } catch (error) {
            console.error('Error displaying alert:', error);
        }

        // Process next alert
        this.processNext();
    },

    /**
     * Pause queue processing
     * New zaps will still be added to the queue but won't be displayed
     */
    pause() {
        this.isPaused = true;
        console.log('Queue paused');
        this.notifyQueueChange();
    },

    /**
     * Resume queue processing
     * Will start displaying queued alerts
     */
    resume() {
        this.isPaused = false;
        console.log('Queue resumed');
        this.notifyQueueChange();

        // Start processing if there are items in the queue
        if (!this.isProcessing && this.queue.length > 0) {
            this.processNext();
        }
    },

    /**
     * Process a single alert while staying paused
     * Used for "Next Zap" functionality
     */
    async processOne() {
        if (this.queue.length === 0) {
            console.log('No items in queue');
            return;
        }

        if (this.isProcessing) {
            console.log('Already processing an alert');
            return;
        }

        this.isProcessing = true;
        const alertData = this.queue.shift();

        // Notify listeners of queue change
        this.notifyQueueChange();

        try {
            // Display the alert and wait for it to complete
            await Alerts.display(alertData);
        } catch (error) {
            console.error('Error displaying alert:', error);
        }

        this.isProcessing = false;
        this.notifyQueueChange();
    },

    /**
     * Clear the queue
     */
    clear() {
        this.queue = [];
        this.notifyQueueChange();
    },

    /**
     * Sort the queue based on current sort mode setting
     */
    sortQueue() {
        const sortMode = this.settings?.queue?.sortMode || 'fifo';

        if (sortMode === 'value') {
            // Sort by value, highest first
            this.queue.sort((a, b) => b.amountSats - a.amountSats);
        }
        // For 'fifo', no sorting needed - items are already in arrival order
    },

    /**
     * Change sort mode and re-sort the queue
     * @param {string} mode - 'fifo' or 'value'
     */
    setSortMode(mode) {
        if (this.settings?.queue) {
            this.settings.queue.sortMode = mode;
        }

        // Re-sort the queue with new mode
        if (mode === 'fifo') {
            // For FIFO, we need to sort by a timestamp or arrival order
            // Since we don't have explicit timestamps, we'll sort by the event timestamp
            this.queue.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        } else if (mode === 'value') {
            this.queue.sort((a, b) => b.amountSats - a.amountSats);
        }

        this.notifyQueueChange();
    },

    /**
     * Get a copy of the current queue items for display
     */
    getItems() {
        return [...this.queue];
    },

    /**
     * Set callback for queue changes
     */
    setOnQueueChange(callback) {
        this.onQueueChange = callback;
    },

    /**
     * Notify listeners of queue changes
     */
    notifyQueueChange() {
        if (this.onQueueChange) {
            this.onQueueChange({
                items: this.getItems(),
                length: this.queue.length,
                isPaused: this.isPaused,
                isProcessing: this.isProcessing
            });
        }
    },

    /**
     * Get queue length
     */
    get length() {
        return this.queue.length;
    },

    /**
     * Check if queue is enabled (always true)
     */
    get isEnabled() {
        return true;
    },

    /**
     * Pre-warm TTS for the next 2-3 alerts in the queue.
     * Only effective for Piper engine (browser speechSynthesis can't pre-generate).
     */
    _prewarmHook: null,

    _prewarmTTS() {
        // Remote pre-warming (obsMode → alerts.html via SyncBus)
        if (this._prewarmHook) {
            this._prewarmHook(this.queue.slice(0, 3));
            return;
        }

        if (typeof TTS === 'undefined' || TTS.engine !== 'piper') return;

        const globalTts = this.settings?.globalSettings?.tts;
        if (!globalTts) return;

        const upcoming = this.queue.slice(0, 3);
        for (const alertData of upcoming) {
            // Find tier config to get per-tier TTS settings
            const tier = Alerts.findMatchingTier(alertData.amountSats);
            const config = tier || {};
            if (config.tts?.enabled) {
                TTS.prepareAlert(alertData, config.tts, globalTts).catch(() => {});
            }
        }
    },

    /**
     * Sleep helper
     */
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};

// Make available globally
window.Queue = Queue;
