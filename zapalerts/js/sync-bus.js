/**
 * Unified cross-tab publish/subscribe with nonce dedup + OBS polling fallback.
 * Replaces ad-hoc localStorage key watching across the app.
 */

const SyncBus = {
    PREFIX: 'zap-alerts-sync-',

    publish(channel, data) {
        try {
            localStorage.setItem(this.PREFIX + channel, JSON.stringify({
                data,
                nonce: Date.now() + '-' + Math.random().toString(36).substring(2, 11),
                timestamp: Date.now()
            }));
        } catch (e) { console.warn('SyncBus publish error:', channel, e); }
    },

    subscribe(channel, callback, options = {}) {
        const key = this.PREFIX + channel;
        const pollInterval = options.pollInterval || 250;
        let lastNonce = null;

        // Initialize lastNonce from current value to skip stale data on first poll
        // When includeCurrent is true, skip this so the first poll delivers existing data
        if (!options.includeCurrent) {
            try {
                const current = localStorage.getItem(key);
                if (current) lastNonce = JSON.parse(current).nonce || null;
            } catch (e) { /* no stale data */ }
        }

        const process = (raw) => {
            if (!raw) return;
            try {
                const parsed = JSON.parse(raw);
                if (parsed.nonce === lastNonce) return;
                lastNonce = parsed.nonce;
                callback(parsed.data);
            } catch (e) { console.warn('SyncBus parse error:', channel, e); }
        };

        // Primary: storage event (zero latency, cross-tab)
        const handler = (e) => { if (e.key === key) process(e.newValue); };
        window.addEventListener('storage', handler);

        // Fallback: polling (OBS CEF where storage events don't fire cross-process)
        const intervalId = setInterval(() => process(localStorage.getItem(key)), pollInterval);

        return () => {
            window.removeEventListener('storage', handler);
            clearInterval(intervalId);
        };
    }
};
window.SyncBus = SyncBus;
