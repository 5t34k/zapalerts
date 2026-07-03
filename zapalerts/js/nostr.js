/**
 * Nostr connection and event handling
 */

const Nostr = {
    pool: null,
    settings: null,
    subscription: null,
    subscriptionStartTime: null,
    connectionStatus: new Map(),
    onZapReceived: null,
    seenEvents: new Set(),

    /**
     * Initialize Nostr connection
     */
    async init(settings) {
        this.settings = settings;
        this.pool = new NostrTools.SimplePool();
        this.seenEvents = new Set();

        // Connect to relays
        await this.connectToRelays();
    },

    /**
     * Update settings and reconnect if needed
     */
    async updateSettings(settings) {
        const oldRelays = this.settings?.relays || [];
        this.settings = settings;

        // Check if relays changed
        const newRelays = settings.relays || [];
        const relaysChanged = JSON.stringify(oldRelays) !== JSON.stringify(newRelays);

        if (relaysChanged) {
            await this.connectToRelays();
        }

        // Resubscribe with new settings
        this.subscribe();
    },

    /**
     * Connect to configured relays
     */
    async connectToRelays() {
        const relays = this.settings?.relays || [];
        const enabledRelays = relays.filter(r => r.enabled).map(r => r.url);

        // Update connection status
        for (const relay of enabledRelays) {
            this.connectionStatus.set(relay, 'connecting');
            this.emitConnectionStatus();
        }

        // nostr-tools SimplePool handles connections automatically
        // We'll check connection status when we subscribe
        for (const relay of enabledRelays) {
            try {
                // Attempt to get relay to trigger connection
                const r = await this.pool.ensureRelay(relay);
                this.connectionStatus.set(relay, 'connected');
            } catch (error) {
                console.error(`Failed to connect to ${relay}:`, error);
                this.connectionStatus.set(relay, 'disconnected');
            }
        }

        this.emitConnectionStatus();
    },

    /**
     * Subscribe to zap events
     */
    subscribe() {
        // Close existing subscription
        if (this.subscription) {
            this.subscription.close();
        }

        const relays = (this.settings?.relays || [])
            .filter(r => r.enabled)
            .map(r => r.url);

        if (relays.length === 0) {
            console.warn('No relays configured');
            return;
        }

        // Build filter - only get events from now onwards (no historical zaps)
        // Add 1 second buffer to ensure we don't get events from the past due to timing issues
        const now = Math.floor(Date.now() / 1000);
        const since = now + 1;
        this.subscriptionStartTime = since;
        const baseFilter = {
            kinds: [9735],
            since: since
        };

        const testMode = this.settings?.testMode?.listenToAllZaps;
        const monitoringMode = this.settings?.monitoringMode || 'accounts';
        const monitoredPubkeys = this.settings?.monitoredPubkeys || [];
        const monitoredEvents = this.settings?.monitoredEvents || [];

        // Build filters array — multiple filter objects are OR'd by relays
        let filters = [];

        if (testMode) {
            // Listen to all zaps (for testing) - still only new ones
            // WARNING: This receives ALL zaps on the network which can be very high volume
            console.warn('TEST MODE ENABLED: Listening to ALL zaps on the network. This may flood the queue.');
            filters.push(baseFilter);
        } else if (monitoringMode === 'accounts' && monitoredPubkeys.length > 0) {
            // Filter by monitored pubkeys (zaps TO these accounts)
            filters.push({ ...baseFilter, '#p': monitoredPubkeys.map(p => p.hex) });
        } else if (monitoringMode === 'events' && monitoredEvents.length > 0) {
            // Split into separate filters for #e and #a (within a single filter they'd be AND'd)
            const eIds = monitoredEvents.filter(e => e.type !== 'naddr' && e.id).map(e => e.id);
            const aTags = monitoredEvents.filter(e => e.type === 'naddr' && e.aTag).map(e => e.aTag);

            if (eIds.length > 0) filters.push({ ...baseFilter, '#e': eIds });
            if (aTags.length > 0) filters.push({ ...baseFilter, '#a': aTags });
        } else {
            // Nothing configured to monitor
            const modeText = monitoringMode === 'accounts' ? 'pubkeys' : 'events';
            console.warn(`No ${modeText} configured to monitor`);
            return;
        }

        if (filters.length === 0) {
            console.warn('No valid filters constructed');
            return;
        }

        console.log('Subscribing with filters:', filters);

        this.subscription = this.pool.subscribeMany(
            relays,
            filters,
            {
                onevent: (event) => this.handleEvent(event),
                oneose: () => console.log('End of stored events')
            }
        );
    },

    /**
     * Handle incoming events
     */
    async handleEvent(event) {
        // Skip events older than when we started subscribing
        // This catches events that relays send despite the 'since' filter
        if (this.subscriptionStartTime && event.created_at < this.subscriptionStartTime) {
            console.log(`Ignoring old event (${event.created_at} < ${this.subscriptionStartTime})`);
            return;
        }

        // Skip if we've already seen this event
        if (this.seenEvents.has(event.id)) {
            return;
        }
        this.seenEvents.add(event.id);

        // Limit seen events set size
        if (this.seenEvents.size > CONSTANTS.MAX_SEEN_EVENTS) {
            const iterator = this.seenEvents.values();
            for (let i = 0; i < CONSTANTS.SEEN_EVENTS_EVICTION_COUNT; i++) {
                this.seenEvents.delete(iterator.next().value);
            }
        }

        // Parse zap receipt
        const zapData = Utils.parseZapReceipt(event);
        if (!zapData) {
            console.warn('Failed to parse zap receipt:', event);
            return;
        }

        console.log('Received zap:', zapData);

        // Check minimum threshold
        const minSats = this.settings?.globalSettings?.minimumZapSats || 0;
        if (zapData.amountSats < minSats) {
            console.log(`Zap below minimum threshold (${zapData.amountSats} < ${minSats})`);
            return;
        }

        // Tag global zaps so they can be distinguished from targeted zaps
        if (this.settings?.testMode?.listenToAllZaps) {
            zapData.isGlobal = true;
        }

        // Trigger callback
        if (this.onZapReceived) {
            this.onZapReceived(zapData);
        }
    },

    /**
     * Set the callback for when a zap is received
     */
    setZapCallback(callback) {
        this.onZapReceived = callback;
    },

    /**
     * Emit connection status update
     */
    emitConnectionStatus() {
        const event = new CustomEvent('nostr-connection-status', {
            detail: Object.fromEntries(this.connectionStatus)
        });
        document.dispatchEvent(event);
    },

    /**
     * Get connection status for a relay
     */
    getConnectionStatus(relayUrl) {
        return this.connectionStatus.get(relayUrl) || 'disconnected';
    },

    /**
     * Disconnect from all relays
     */
    disconnect() {
        if (this.subscription) {
            this.subscription.close();
            this.subscription = null;
        }
        this.pool.close(Array.from(this.connectionStatus.keys()));
        this.connectionStatus.clear();
    },

    /**
     * Get the relay pool for profile fetching
     */
    getPool() {
        return this.pool;
    },

    /**
     * Get list of enabled relay URLs
     */
    getEnabledRelays() {
        return (this.settings?.relays || [])
            .filter(r => r.enabled)
            .map(r => r.url);
    }
};

// Make available globally
window.Nostr = Nostr;
