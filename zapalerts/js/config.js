/**
 * Application Configuration
 *
 * This file contains configuration values that may need to be updated.
 * The author's npub is defined here and used throughout the application.
 */

const Config = {
    /**
     * Application Version
     *
     * Update this when releasing new versions. The welcome modal will
     * be shown to users who haven't seen this version yet.
     * Format: 'major.minor.patch' (e.g., '1.0.0', '1.1.0', '2.0.0')
     */
    APP_VERSION: '1.2.0',
    /**
     * Author/Developer Configuration
     */
    AUTHOR_NPUB: 'npub1x5t34kxd79m657qcuwp4zrypy9t8t4e6yks5zapjvau29t0xvgaqakh2p2',

    /**
     * Get author's hex pubkey from npub
     * @returns {string|null} Hex pubkey or null if conversion fails
     */
    getAuthorHexPubkey() {
        try {
            const decoded = NostrTools.nip19.decode(this.AUTHOR_NPUB);
            if (decoded.type === 'npub') {
                return decoded.data;
            }
            return null;
        } catch (error) {
            console.error('Failed to decode author npub:', error);
            return null;
        }
    },

    /**
     * Default relays to use for fetching author profile
     * These are used when the app's relay pool is not yet available
     */
    DEFAULT_PROFILE_RELAYS: [
        'wss://relay.primal.net',
        'wss://relay.damus.io',
        'wss://nos.lol'
    ]
};

// Make available globally
window.Config = Config;
