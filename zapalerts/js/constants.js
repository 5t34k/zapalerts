/**
 * Application-wide constants
 * Extracted from magic numbers and string literals across the codebase.
 */

const CONSTANTS = {
    // ─── TIMEOUTS (ms) ───────────────────────────────
    STORAGE_SYNC_DEBOUNCE: 300,
    PROFILE_FETCH_TIMEOUT: 8000,
    PROFILE_EOSE_GRACE_PERIOD: 2000,
    DONATION_RELAY_TIMEOUT: 8000,

    // ─── CACHE TTLs (ms) ────────────────────────────
    PROFILE_CACHE_DURATION: 30 * 60 * 1000,
    PROFILE_FALLBACK_CACHE_DURATION: 2 * 60 * 1000,

    // ─── COLLECTION LIMITS ──────────────────────────
    MAX_RECENT_ALERTS: 1000,
    MAX_QUEUE_SIZE: 50,
    MAX_SEEN_EVENTS: 1000,
    SEEN_EVENTS_EVICTION_COUNT: 200,
    MAX_VOTERS_PER_POLL_OPTION: 50,
    MAX_TTS_PREPARED: 5,
    HISTORY_QUERY_LIMIT: 10000,

    // ─── POLLING INTERVALS (ms) ─────────────────────
    SETTINGS_SYNC_POLL_INTERVAL: 2000,
    EXCHANGE_RATE_REFRESH_INTERVAL: 15 * 60 * 1000,

    // ─── FIAT ────────────────────────────────────────
    FIAT_TOLERANCE_PERCENT: 5,

    // ─── ANIMATION DEFAULTS (ms) ───────────────────
    DEFAULT_QUEUE_DELAY: 500,

    // ─── OBS DETECTION ─────────────────────────────
    OBS_SETTINGS_WIDTH: 600,
    OBS_SETTINGS_HEIGHT: 600,

    // ─── ASSETS ───────────────────────────────────
    DEFAULT_TEST_PICTURE: 'assets/profile.png',

    // ─── SANITIZATION ──────────────────────────────
    HEX_PUBKEY_LENGTH: 64,
    MAX_IMAGE_URL_LENGTH: 2048,

    // ─── STORAGE KEYS ─────────────────────────────
    STORAGE_KEYS: {
        SETTINGS: 'zap-alerts-profile-default',
        STREAM: 'zap-alerts-stream',
        AUCTION: 'zap-alerts-auction',
        POLL: 'zap-alerts-poll',
        MILESTONES: 'zap-alerts-milestones-triggered',
        WELCOME: 'zap-alerts-seen-version',
        HYPE_METER: 'zap-alerts-hype-meter',
        TAKEOVER_TEST: 'zap-alerts-takeover-test',
        DONOR_IDENTITY: 'zap-alerts-donor-identity',
        EXCHANGE_RATE: 'zap-alerts-exchange-rate',
    },

    // ─── INDEXEDDB ─────────────────────────────────
    DB_NAME: 'zap-alerts-history',
    DB_VERSION: 3,
    DB_STORE_ZAPS: 'zaps',
    DB_STORE_PROFILES: 'profiles',
    DB_STORE_MEDIA: 'media',
};

window.CONSTANTS = CONSTANTS;
