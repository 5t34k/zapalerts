/**
 * Sanitize - Security utilities for HTML sanitization and input validation
 */
const Sanitize = {
    /**
     * Sanitize HTML string using DOMPurify
     * Use for content that will be rendered via innerHTML
     * @param {string} dirty - Untrusted HTML string
     * @param {object} config - Optional DOMPurify configuration
     * @returns {string} Sanitized HTML
     */
    html(dirty, config = {}) {
        if (typeof dirty !== 'string') return '';
        const defaultConfig = {
            ALLOWED_TAGS: ['span', 'strong', 'em', 'br'],
            ALLOWED_ATTR: ['class', 'style'],
            ALLOW_DATA_ATTR: false
        };
        return DOMPurify.sanitize(dirty, { ...defaultConfig, ...config });
    },

    /**
     * Escape HTML entities - converts < > & " ' to HTML entities
     * Use for text content that should never contain HTML
     * @param {string} text - Text to escape
     * @returns {string} Escaped text safe for innerHTML
     */
    escape(text) {
        if (typeof text !== 'string') return '';
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    },

    /**
     * Double-sanitize text for defense-in-depth
     * Escapes HTML entities, then runs through DOMPurify
     * Use for untrusted external data (e.g., Nostr sender names, messages)
     * @param {string} text - Untrusted text
     * @returns {string} Double-sanitized text
     */
    text(text) {
        if (typeof text !== 'string') return '';
        // First escape HTML entities
        const escaped = this.escape(text);
        // Then run through DOMPurify with no allowed tags
        return DOMPurify.sanitize(escaped, {
            ALLOWED_TAGS: [],
            ALLOWED_ATTR: []
        });
    },

    /**
     * Validate and sanitize CSS color value
     * Returns sanitized color or default if invalid
     * @param {string} value - Color value to validate
     * @param {string} defaultColor - Fallback color if invalid
     * @returns {string} Valid CSS color
     */
    color(value, defaultColor = '#ffffff') {
        if (typeof value !== 'string') return defaultColor;

        // Trim whitespace
        value = value.trim();

        // Check for dangerous characters that could break out of style context
        if (/[;"'()<>]/.test(value)) {
            return defaultColor;
        }

        // Test if browser accepts it as valid color
        const test = document.createElement('div');
        test.style.color = '';
        test.style.color = value;

        if (test.style.color === '') {
            return defaultColor;
        }

        return value;
    },

    /**
     * Validate URL for image src (external Nostr profile pictures)
     * Only allows http/https protocols, blocks javascript:, data:, etc.
     * @param {string} url - URL to validate
     * @returns {string} Valid URL or empty string if invalid
     */
    imageUrl(url) {
        if (typeof url !== 'string' || url.length === 0) return '';
        if (url.length > CONSTANTS.MAX_IMAGE_URL_LENGTH) return '';

        try {
            const parsed = new URL(url);

            // Only allow http and https protocols
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                console.warn('Blocked non-http(s) image URL:', url.substring(0, 50));
                return '';
            }

            return url;
        } catch (e) {
            // Invalid URL
            console.warn('Invalid image URL:', url.substring(0, 50));
            return '';
        }
    },

    /**
     * Sanitize template string by removing HTML tags
     * Keeps only {placeholders} and plain text
     * @param {string} template - Template string to sanitize
     * @returns {string} Template with HTML tags stripped
     */
    template(template) {
        if (typeof template !== 'string') return '';
        // Strip all HTML tags from template
        return template.replace(/<[^>]*>/g, '');
    },

    /**
     * Validate hex string (for pubkeys, event IDs)
     * @param {string} hex - Hex string to validate
     * @param {number} expectedLength - Expected length (64 for pubkeys/events)
     * @returns {boolean} True if valid hex of expected length
     */
    isValidHex(hex, expectedLength = CONSTANTS.HEX_PUBKEY_LENGTH) {
        if (typeof hex !== 'string') return false;
        const regex = new RegExp(`^[0-9a-f]{${expectedLength}}$`, 'i');
        return regex.test(hex);
    },

    /**
     * Truncate and escape a string for safe display
     * @param {string} str - String to process
     * @param {number} maxLength - Maximum length
     * @returns {string} Truncated and escaped string
     */
    truncateAndEscape(str, maxLength = 100) {
        if (typeof str !== 'string') return '';
        const truncated = str.length > maxLength ? str.substring(0, maxLength) + '...' : str;
        return this.escape(truncated);
    }
};
