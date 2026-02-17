/**
 * Content filtering for zap messages
 */

const Filter = {
    settings: null,

    /**
     * Initialize filter with settings
     */
    init(settings) {
        this.settings = settings;
    },

    /**
     * Update settings reference
     */
    updateSettings(settings) {
        this.settings = settings;
    },

    /**
     * Check if filter is enabled
     */
    get isEnabled() {
        return this.settings?.filter?.enabled === true;
    },

    /**
     * Get banned words list
     */
    get bannedWords() {
        return this.settings?.filter?.bannedWords || [];
    },

    /**
     * Get filter action
     */
    get action() {
        return this.settings?.filter?.action || 'asterisks';
    },

    /**
     * Check if text contains banned words
     */
    containsBannedWords(text) {
        if (!text || !this.isEnabled || this.bannedWords.length === 0) {
            return false;
        }

        const lowerText = text.toLowerCase();
        return this.bannedWords.some(word =>
            lowerText.includes(word.toLowerCase())
        );
    },

    /**
     * Check if sender name contains banned words
     */
    checkSenderName(senderProfile) {
        if (!senderProfile || !this.isEnabled) {
            return { hasProfanity: false, filteredName: null };
        }

        const name = senderProfile.displayName || senderProfile.name || '';
        if (!name) {
            return { hasProfanity: false, filteredName: null };
        }

        const hasProfanity = this.containsBannedWords(name);

        if (!hasProfanity) {
            return { hasProfanity: false, filteredName: null };
        }

        // Return filtered name based on action
        switch (this.action) {
            case 'block':
                return { hasProfanity: true, filteredName: '', blocked: true };
            case 'hide':
                return { hasProfanity: true, filteredName: 'Anonymous' };
            case 'asterisks':
            default:
                return { hasProfanity: true, filteredName: this.replaceWithAsterisks(name) };
        }
    },

    /**
     * Filter a message based on settings
     * Returns: { filtered: boolean, message: string, blocked: boolean }
     */
    filterMessage(message) {
        if (!message) {
            return { filtered: false, message: '', blocked: false };
        }

        if (!this.isEnabled || this.bannedWords.length === 0) {
            return { filtered: false, message, blocked: false };
        }

        const hasBannedWords = this.containsBannedWords(message);

        if (!hasBannedWords) {
            return { filtered: false, message, blocked: false };
        }

        switch (this.action) {
            case 'block':
                return { filtered: true, message: '', blocked: true };

            case 'hide':
                return { filtered: true, message: '', blocked: false };

            case 'asterisks':
            default:
                return {
                    filtered: true,
                    message: this.replaceWithAsterisks(message),
                    blocked: false
                };
        }
    },

    /**
     * Replace banned words with asterisks
     */
    replaceWithAsterisks(message) {
        let filtered = message;

        for (const word of this.bannedWords) {
            const regex = new RegExp(this.escapeRegex(word), 'gi');
            filtered = filtered.replace(regex, '*'.repeat(word.length));
        }

        return filtered;
    },

    /**
     * Escape special regex characters
     */
    escapeRegex(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    /**
     * Add a banned word
     */
    addBannedWord(word) {
        if (!word || typeof word !== 'string') return false;

        const trimmed = word.trim().toLowerCase();
        if (trimmed.length === 0) return false;

        if (!this.settings.filter.bannedWords.includes(trimmed)) {
            this.settings.filter.bannedWords.push(trimmed);
            return true;
        }
        return false;
    },

    /**
     * Remove a banned word
     */
    removeBannedWord(word) {
        const index = this.settings.filter.bannedWords.indexOf(word.toLowerCase());
        if (index > -1) {
            this.settings.filter.bannedWords.splice(index, 1);
            return true;
        }
        return false;
    },

    /**
     * Get banned profiles list
     */
    get bannedProfiles() {
        return this.settings?.filter?.bannedProfiles || [];
    },

    /**
     * Get banned profile action
     */
    get bannedProfileAction() {
        return this.settings?.filter?.bannedProfileAction || 'block';
    },

    /**
     * Get banned profile replacement name
     */
    get bannedProfileReplacementName() {
        return this.settings?.filter?.bannedProfileReplacementName || 'Blocked';
    },

    /**
     * Check if a pubkey is banned
     * Returns: { banned: boolean, action: string, replacementName: string }
     */
    checkBannedProfile(pubkey) {
        if (!pubkey || this.bannedProfiles.length === 0) {
            return { banned: false };
        }

        // Normalize pubkey to hex (in case it's an npub)
        const hexPubkey = this.normalizeToHex(pubkey);
        if (!hexPubkey) {
            return { banned: false };
        }

        const isBanned = this.bannedProfiles.some(p =>
            this.normalizeToHex(p) === hexPubkey
        );

        if (!isBanned) {
            return { banned: false };
        }

        return {
            banned: true,
            action: this.bannedProfileAction,
            replacementName: this.bannedProfileReplacementName
        };
    },

    /**
     * Normalize a pubkey to hex format
     * Handles both npub and hex formats
     */
    normalizeToHex(pubkey) {
        if (!pubkey || typeof pubkey !== 'string') return null;

        // If it's already hex (64 chars), return as-is
        if (/^[0-9a-f]{64}$/i.test(pubkey)) {
            return pubkey.toLowerCase();
        }

        // If it starts with npub, try to decode
        if (pubkey.startsWith('npub')) {
            try {
                // Use nostr-tools decode if available
                if (window.NostrTools && window.NostrTools.nip19) {
                    const decoded = window.NostrTools.nip19.decode(pubkey);
                    if (decoded.type === 'npub') {
                        return decoded.data.toLowerCase();
                    }
                }
            } catch (e) {
                console.warn('Failed to decode npub:', e);
            }
        }

        return null;
    },

    /**
     * Add a banned profile
     */
    addBannedProfile(pubkey) {
        if (!pubkey || typeof pubkey !== 'string') return false;

        const trimmed = pubkey.trim();
        if (trimmed.length === 0) return false;

        // Normalize to hex for storage
        const hexPubkey = this.normalizeToHex(trimmed);
        if (!hexPubkey) {
            // If we can't normalize, store as-is (user may have entered partial)
            if (!this.settings.filter.bannedProfiles.includes(trimmed)) {
                this.settings.filter.bannedProfiles.push(trimmed);
                return true;
            }
            return false;
        }

        if (!this.settings.filter.bannedProfiles.includes(hexPubkey)) {
            this.settings.filter.bannedProfiles.push(hexPubkey);
            return true;
        }
        return false;
    },

    /**
     * Remove a banned profile
     */
    removeBannedProfile(pubkey) {
        const index = this.settings.filter.bannedProfiles.indexOf(pubkey);
        if (index > -1) {
            this.settings.filter.bannedProfiles.splice(index, 1);
            return true;
        }
        return false;
    }
};

// Make available globally
window.Filter = Filter;
