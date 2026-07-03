/**
 * Utility functions for Nostr Zap Alerts
 */

const Utils = {
    /**
     * Decode bech32 npub to hex pubkey
     */
    npubToHex(npub) {
        try {
            if (!npub.startsWith('npub1')) {
                throw new Error('Invalid npub format');
            }
            // Use nostr-tools nip19 decode
            const decoded = NostrTools.nip19.decode(npub);
            if (decoded.type !== 'npub') {
                throw new Error('Not an npub');
            }
            return decoded.data;
        } catch (error) {
            console.error('Failed to decode npub:', error);
            return null;
        }
    },

    /**
     * Encode hex pubkey to npub
     */
    hexToNpub(hex) {
        try {
            return NostrTools.nip19.npubEncode(hex);
        } catch (error) {
            console.error('Failed to encode npub:', error);
            return null;
        }
    },

    /**
     * Decode bech32 nevent to get event data
     */
    neventToData(nevent) {
        try {
            if (!nevent.startsWith('nevent1') && !nevent.startsWith('note1') && !nevent.startsWith('naddr1')) {
                throw new Error('Invalid nevent/note/naddr format');
            }
            const decoded = NostrTools.nip19.decode(nevent);
            if (decoded.type === 'nevent') {
                return {
                    type: 'nevent',
                    id: decoded.data.id,
                    relays: decoded.data.relays || [],
                    author: decoded.data.author || null
                };
            } else if (decoded.type === 'note') {
                return {
                    type: 'note',
                    id: decoded.data,
                    relays: [],
                    author: null
                };
            } else if (decoded.type === 'naddr') {
                return {
                    type: 'naddr',
                    kind: decoded.data.kind,
                    pubkey: decoded.data.pubkey,
                    dTag: decoded.data.identifier,
                    relays: decoded.data.relays || [],
                    aTag: `${decoded.data.kind}:${decoded.data.pubkey}:${decoded.data.identifier}`
                };
            }
            throw new Error('Not a nevent, note, or naddr');
        } catch (error) {
            console.error('Failed to decode nevent:', error);
            return null;
        }
    },

    /**
     * Encode event ID to nevent
     */
    eventIdToNevent(eventId, relays = [], author = null) {
        try {
            return NostrTools.nip19.neventEncode({
                id: eventId,
                relays,
                author
            });
        } catch (error) {
            console.error('Failed to encode nevent:', error);
            return null;
        }
    },

    /**
     * Truncate npub for display
     */
    truncateNpub(npub, chars = 8) {
        if (!npub || npub.length < chars * 2 + 3) return npub;
        return `${npub.slice(0, chars)}...${npub.slice(-chars)}`;
    },

    /**
     * Truncate hex pubkey for display
     */
    truncateHex(hex, chars = 8) {
        if (!hex || hex.length < chars * 2 + 3) return hex;
        return `${hex.slice(0, chars)}...${hex.slice(-chars)}`;
    },

    /**
     * Format sats amount with commas
     */
    formatSats(sats) {
        return new Intl.NumberFormat().format(sats);
    },

    /**
     * Format a fiat amount with currency symbol via Intl.NumberFormat.
     * Rounds to whole units for amounts >= 1, 2 decimal places for < 1.
     */
    formatFiat(amount, currency) {
        const decimals = Math.abs(amount) >= 1 ? 0 : 2;
        return new Intl.NumberFormat(undefined, {
            style: 'currency',
            currency: currency,
            currencyDisplay: 'narrowSymbol',
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        }).format(amount);
    },

    /**
     * Universal amount formatter. Returns a complete display string with unit.
     * - Sats mode (currency null or 'sats'): "1,500 sats"
     * - Fiat mode with fiatAmount provided: "$10" / "€5.50"
     * - Fiat mode without fiatAmount: converts sats on-the-fly
     */
    formatAmount(amountSats, fiatAmount, fiatCurrency) {
        if (!fiatCurrency || fiatCurrency === 'sats') {
            return this.formatSats(amountSats) + ' sats';
        }
        if (fiatAmount != null) {
            return this.formatFiat(fiatAmount, fiatCurrency);
        }
        // Convert on-the-fly from sats
        if (typeof ExchangeRate !== 'undefined' && ExchangeRate.rate) {
            const converted = ExchangeRate.satsToFiat(amountSats);
            return this.formatFiat(converted, fiatCurrency);
        }
        // Fallback: no rate available, show sats
        return this.formatSats(amountSats) + ' sats';
    },

    /**
     * Convert millisats to sats
     */
    millisatsToSats(millisats) {
        return Math.floor(millisats / 1000);
    },

    /**
     * Check if a number is a palindrome
     */
    isPalindrome(num) {
        const str = num.toString();
        return str === str.split('').reverse().join('');
    },

    /**
     * Decode BOLT11 invoice to extract amount
     * Returns amount in millisats
     */
    decodeBolt11Amount(bolt11) {
        try {
            // Simple BOLT11 amount extraction
            // Format: lnbc[amount][multiplier]...
            const match = bolt11.toLowerCase().match(/^ln(?:bc|tb)(\d+)([munp])?/);
            if (!match) return null;

            let amount = parseInt(match[1], 10);
            const multiplier = match[2];

            // Convert to millisats based on multiplier
            switch (multiplier) {
                case 'm': // milli-bitcoin = 100,000,000 millisats
                    amount = amount * 100000000;
                    break;
                case 'u': // micro-bitcoin = 100,000 millisats
                    amount = amount * 100000;
                    break;
                case 'n': // nano-bitcoin = 100 millisats
                    amount = amount * 100;
                    break;
                case 'p': // pico-bitcoin = 0.1 millisats (round up)
                    amount = Math.ceil(amount / 10);
                    break;
                default: // No multiplier = BTC = 100,000,000,000 millisats
                    amount = amount * 100000000000;
            }

            return amount;
        } catch (error) {
            console.error('Failed to decode bolt11:', error);
            return null;
        }
    },

    /**
     * Generate a unique ID
     */
    generateId() {
        return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    },

    /**
     * Debounce function
     */
    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },

    /**
     * Deep clone an object
     * Handles Infinity values which JSON.stringify converts to null
     */
    deepClone(obj) {
        return JSON.parse(
            JSON.stringify(obj, (key, value) => {
                if (value === Infinity) return 'Infinity';
                if (value === -Infinity) return '-Infinity';
                return value;
            }),
            (key, value) => {
                if (value === 'Infinity') return Infinity;
                if (value === '-Infinity') return -Infinity;
                return value;
            }
        );
    },

    /**
     * Merge objects deeply
     * Arrays are replaced entirely (not merged element by element)
     * Source values take priority over target values
     */
    deepMerge(target, source) {
        const result = { ...target };
        for (const key in source) {
            const sourceValue = source[key];
            const targetValue = target[key];

            // Arrays should be replaced entirely, not merged
            if (Array.isArray(sourceValue)) {
                result[key] = sourceValue;
            }
            // Objects should be merged recursively (but not arrays or null)
            else if (
                sourceValue !== null &&
                typeof sourceValue === 'object' &&
                targetValue !== null &&
                typeof targetValue === 'object' &&
                !Array.isArray(targetValue)
            ) {
                result[key] = this.deepMerge(targetValue, sourceValue);
            }
            // Primitives and null should be replaced
            else {
                result[key] = sourceValue;
            }
        }
        return result;
    },

    /**
     * Escape HTML to prevent XSS
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    },

    /**
     * Parse zap request from zap receipt description tag
     */
    parseZapRequest(descriptionJson) {
        try {
            const zapRequest = JSON.parse(descriptionJson);
            const fiatTag = (zapRequest.tags || []).find(t => t[0] === 'fiat');
            return {
                senderPubkey: zapRequest.pubkey,
                message: zapRequest.content || '',
                createdAt: zapRequest.created_at,
                fiatCurrency: fiatTag ? fiatTag[1] : null,
                fiatAmount: fiatTag ? parseFloat(fiatTag[2]) : null,
            };
        } catch (error) {
            console.error('Failed to parse zap request:', error);
            return null;
        }
    },

    /**
     * Extract zap data from a kind 9735 event
     */
    parseZapReceipt(event) {
        try {
            // Get recipient pubkey from 'p' tag
            const pTag = event.tags.find(t => t[0] === 'p');
            const recipientPubkey = pTag ? pTag[1] : null;

            // Get bolt11 invoice
            const bolt11Tag = event.tags.find(t => t[0] === 'bolt11');
            const bolt11 = bolt11Tag ? bolt11Tag[1] : null;

            // Get zap request from description tag
            const descriptionTag = event.tags.find(t => t[0] === 'description');
            const zapRequest = descriptionTag ? this.parseZapRequest(descriptionTag[1]) : null;

            // Get amount from bolt11
            const amountMillisats = bolt11 ? this.decodeBolt11Amount(bolt11) : null;
            const amountSats = amountMillisats ? this.millisatsToSats(amountMillisats) : 0;

            return {
                eventId: event.id,
                timestamp: event.created_at,
                recipientPubkey,
                senderPubkey: zapRequest?.senderPubkey || null,
                message: zapRequest?.message || '',
                amountSats,
                amountMillisats,
                bolt11,
                fiatCurrency: zapRequest?.fiatCurrency || null,
                fiatAmount: zapRequest?.fiatAmount || null,
            };
        } catch (error) {
            console.error('Failed to parse zap receipt:', error);
            return null;
        }
    }
};

// Make available globally
window.Utils = Utils;
