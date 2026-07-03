/**
 * WidgetBase — shared base class for widget pages.
 * Provides standard lifecycle, historical data loading, stream time
 * filtering, and opt-in zapper-totals tracking.
 *
 * Widgets extend this class and override:
 *   buildUI()                — create DOM elements
 *   processHistoricalData()  — handle filtered history array
 *   render()                 — update the display
 *   onZap()                  — handle a live zap
 *   onSettingsChanged()      — react to settings updates
 */

class WidgetBase {
    constructor(settingsKey) {
        this.settingsKey = settingsKey;
        this.container = null;
        this.settings = null;
        this.streamStartTime = null;
    }

    /**
     * Standard lifecycle: store refs → read settings → build DOM →
     * load history → render.  Widgets with custom init needs can
     * override but should call super.init() or replicate the sequence.
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.streamStartTime = streamStartTime;
        this.settings = settings.widgets?.[this.settingsKey] || {};
        this.buildUI();
        await this.loadHistoricalData();
        this.render();
    }

    /**
     * Fetch history from IndexedDB, filter by stream window, and
     * delegate to processHistoricalData().
     */
    async loadHistoricalData() {
        try {
            const zaps = await this.getFilteredHistory();
            this.processHistoricalData(zaps);
        } catch (error) {
            console.error(`${this.settingsKey}: Failed to load historical data:`, error);
        }
    }

    /**
     * Return recent zaps filtered to the current stream window.
     * @param {number} [limit] — max records to fetch (default HISTORY_QUERY_LIMIT)
     */
    async getFilteredHistory(limit) {
        const recentZaps = await History.getRecentZaps(limit || CONSTANTS.HISTORY_QUERY_LIMIT);
        const since = this.streamStartTime || 0;
        return since > 0 ? recentZaps.filter(z => z.timestamp >= since) : recentZaps;
    }

    /**
     * Returns false if the zap falls before the current stream window.
     */
    isInStreamWindow(zapData) {
        return !(this.streamStartTime && zapData.timestamp < this.streamStartTime);
    }

    // ── Opt-in zapper totals tracking ────────────────────────────

    /** Call in your constructor to enable zapper totals. */
    initZapperTotals() {
        this.zapperTotals = new Map();
    }

    /**
     * Accumulate sats for a sender.  No-op if initZapperTotals()
     * was not called or zapData has no senderPubkey.
     */
    updateZapperTotal(zapData) {
        if (!this.zapperTotals || !zapData.senderPubkey) return;
        const fiat = this.getZapFiatAmount(zapData);
        const existing = this.zapperTotals.get(zapData.senderPubkey);
        if (existing) {
            existing.totalSats += zapData.amountSats || 0;
            existing.totalFiat += fiat;
            if (zapData.senderName) existing.name = zapData.senderName;
            if (zapData.senderPicture) existing.picture = zapData.senderPicture;
        } else {
            this.zapperTotals.set(zapData.senderPubkey, {
                name: zapData.senderName || 'Anonymous',
                picture: zapData.senderPicture || null,
                totalSats: zapData.amountSats || 0,
                totalFiat: fiat,
            });
        }
    }

    /**
     * Return the top zappers sorted by totalSats descending.
     * @param {number} [limit] — max entries to return (default: all)
     */
    getSortedZappers(limit) {
        if (!this.zapperTotals) return [];
        const sorted = [...this.zapperTotals.values()]
            .sort((a, b) => b.totalSats - a.totalSats);
        return limit ? sorted.slice(0, limit) : sorted;
    }

    // ── Currency helpers ────────────────────────────────────────

    /**
     * Get the current display currency from widget settings.
     */
    getDisplayCurrency() {
        const cs = window._widgetCurrencySettings;
        return cs?.displayCurrency || 'sats';
    }

    /**
     * Format an amount for display.  For individual zaps with frozen
     * fiat, pass the fiatAmount.  For cumulative totals, pass the
     * accumulated fiatAmount.
     */
    formatDisplayAmount(amountSats, fiatAmount) {
        const currency = this.getDisplayCurrency();
        // If fiat mode but accumulated fiat is 0/null while sats > 0,
        // convert on-the-fly (rate may have arrived after history loaded)
        if (currency !== 'sats' && !fiatAmount && amountSats > 0) {
            return Utils.formatAmount(amountSats, null, currency);
        }
        return Utils.formatAmount(amountSats, fiatAmount, currency);
    }

    /**
     * Get the fiat amount for a zap.  Uses the frozen fiatAmount if
     * present (zap arrived during fiat mode), otherwise converts
     * on-the-fly at the current rate (historical zaps from before
     * fiat mode was enabled).
     */
    getZapFiatAmount(zapData) {
        if (zapData.fiatAmount != null) return zapData.fiatAmount;
        if (typeof ExchangeRate !== 'undefined' && ExchangeRate.rate) {
            return ExchangeRate.satsToFiat(zapData.amountSats || 0);
        }
        return 0;
    }

    // ── Override points (no-ops by default) ──────────────────────

    buildUI() {}
    processHistoricalData(zaps) {}
    render() {}

    onSettingsChanged(settings) {
        this.settings = settings.widgets?.[this.settingsKey] || {};
    }
}

window.WidgetBase = WidgetBase;
