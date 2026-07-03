/**
 * Shared tier-matching utility.
 * Extracted from Alerts.findMatchingTier() so both app.js and widget.html
 * can resolve tiers without depending on the full Alerts module.
 */

const TierMatcher = {
    findMatchingTier(amountSats, tiers) {
        if (!tiers || tiers.length === 0) return null;
        const sorted = [...tiers].filter(t => t.enabled).sort((a, b) => b.minSats - a.minSats);
        for (const tier of sorted) {
            const max = tier.maxSats === 'Infinity' ? Infinity : tier.maxSats;
            if (amountSats >= tier.minSats && amountSats <= max) return tier;
        }
        return null;
    },
    getTierConfig(tierName, tiers) {
        if (!tierName || !tiers) return null;
        return tiers.find(t => t.id === tierName || t.name === tierName) || null;
    }
};
window.TierMatcher = TierMatcher;
