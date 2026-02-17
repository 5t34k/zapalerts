/**
 * Alert display and animation logic
 */

const Alerts = {
    container: null,
    settings: null,
    currentAlert: null,
    // audioContext removed — now handled by AudioEngine
    recentAlerts: [],
    MAX_RECENT: 100000,
    currentTopZap: 0, // Track highest individual zap this session

    /**
     * Initialize alerts system
     */
    init(settings) {
        this.settings = settings;
        this.container = document.getElementById('alert-container');
    },

    /**
     * Update settings reference
     */
    updateSettings(settings) {
        this.settings = settings;
    },

    /**
     * Find the matching tier for a zap amount
     */
    findMatchingTier(amountSats) {
        const tiers = this.settings?.alertTiers || [];

        // Sort tiers by minSats descending to match highest tier first
        const sortedTiers = [...tiers]
            .filter(t => t.enabled)
            .sort((a, b) => b.minSats - a.minSats);

        for (const tier of sortedTiers) {
            const max = tier.maxSats === 'Infinity' ? Infinity : tier.maxSats;
            if (amountSats >= tier.minSats && amountSats <= max) {
                return tier;
            }
        }

        // No matching tier found
        return null;
    },

    /**
     * Check for special conditions
     */
    checkSpecialConditions(amountSats) {
        const special = this.settings?.specialConditions || {};
        const conditions = [];

        // Check palindrome
        if (special.palindrome?.enabled &&
            amountSats >= (special.palindrome.minSats || 0) &&
            Utils.isPalindrome(amountSats)) {
            conditions.push({
                type: 'palindrome',
                config: special.palindrome
            });
        }

        // Check new top zap
        if (special.newTopZap?.enabled &&
            amountSats > this.currentTopZap &&
            amountSats >= (special.newTopZap.minSats || 0)) {
            conditions.push({
                type: 'newTopZap',
                config: special.newTopZap
            });
            // Update the top zap tracker
            this.currentTopZap = amountSats;
        }

        return conditions;
    },

    /**
     * Reset the top zap tracker (called on stream reset)
     */
    resetTopZap() {
        this.currentTopZap = 0;
    },

    /**
     * Display an alert
     */
    async display(alertData) {
        // Track last displayed alert for replay
        if (window.Keyboard) {
            Keyboard.setLastAlert(alertData);
        }

        // Track in recent alerts list (in-memory, always works)
        const senderName = alertData.isMilestone ? 'Milestone Alert'
            : (alertData.filteredSenderName
                || (alertData.senderProfile ? Profiles.getDisplayName(alertData.senderProfile) : 'Anonymous'));
        this.recentAlerts.unshift({
            amountSats: alertData.amountSats,
            senderName,
            senderPubkey: alertData.senderProfile?.pubkey || null,
            message: alertData.filteredMessage || alertData.message || '',
            timestamp: alertData.timestamp || Math.floor(Date.now() / 1000)
        });
        if (this.recentAlerts.length > this.MAX_RECENT) {
            this.recentAlerts.length = this.MAX_RECENT;
        }

        const { amountSats, senderProfile, message, filteredMessage } = alertData;

        // OBS Settings Mode: never play sounds or TTS (the main display source handles audio)
        const muteAudio = App.obsMode;

        // Handle milestone alerts - use milestones config directly
        if (alertData.isMilestone) {
            const milestoneConfig = this.settings?.specialConditions?.milestones;
            if (milestoneConfig) {
                const alertEl = this.buildAlertElement(alertData, milestoneConfig, false, false);
                this.container.innerHTML = '';
                this.container.appendChild(alertEl);
                this.currentAlert = alertEl;

                const hasSound = !muteAudio && !!(milestoneConfig.media?.sound || milestoneConfig.media?.soundUrl);
                const shouldSpeak = !muteAudio && this.shouldSpeakTTS(alertData, milestoneConfig);

                let prepared = null;
                if (shouldSpeak) {
                    prepared = await TTS.prepareAlertAudio(alertData, milestoneConfig.tts, this.settings.globalSettings?.tts);
                }

                if (hasSound && prepared) {
                    const soundPromise = this.playSound(milestoneConfig.media);
                    await this.animate(alertEl, milestoneConfig.animation.entrance, milestoneConfig.animation.entranceDuration);
                    await soundPromise;
                    TTS.playPreparedAlert(prepared);
                } else if (hasSound) {
                    const soundPromise = this.playSound(milestoneConfig.media);
                    await this.animate(alertEl, milestoneConfig.animation.entrance, milestoneConfig.animation.entranceDuration);
                    await soundPromise;
                } else if (prepared) {
                    TTS.playPreparedAlert(prepared);
                    await this.animate(alertEl, milestoneConfig.animation.entrance, milestoneConfig.animation.entranceDuration);
                } else {
                    await this.animate(alertEl, milestoneConfig.animation.entrance, milestoneConfig.animation.entranceDuration);
                }

                await this.sleep(milestoneConfig.timing.displayDuration);
                const exitAnim = milestoneConfig.animation.exit;
                const exitAnimType = exitAnim.endsWith('Out') ? exitAnim : exitAnim + 'Out';
                await this.animate(alertEl, exitAnimType, milestoneConfig.animation.exitDuration);
                this.container.innerHTML = '';
                this.currentAlert = null;
                return;
            }
        }

        // Find matching tier
        const tier = this.findMatchingTier(amountSats);

        // Check special conditions
        const specialConditions = this.checkSpecialConditions(amountSats);
        const hasSpecial = specialConditions.length > 0;

        // Determine which config to use
        let config = tier;

        if (hasSpecial) {
            config = specialConditions[0].config;
        }

        // No matching tier and no special condition - skip this alert
        if (!config) {
            console.log(`No matching tier for ${amountSats} sats, skipping alert`);
            return;
        }

        // Build the alert element
        const alertEl = this.buildAlertElement(alertData, config);

        // Clear any existing alert
        this.container.innerHTML = '';
        this.container.appendChild(alertEl);
        this.currentAlert = alertEl;

        const hasSound = !muteAudio && !!(config.media?.sound || config.media?.soundUrl);
        const shouldSpeakTTS = !muteAudio && this.shouldSpeakTTS(alertData, config);

        // Prepare TTS audio ahead of time (Piper inference runs here, before alert appears)
        let prepared = null;
        if (shouldSpeakTTS) {
            prepared = await TTS.prepareAlertAudio(alertData, config.tts, this.settings.globalSettings?.tts);
        }

        if (hasSound && prepared) {
            // Case 1: Sound + TTS — alert+sound simultaneously, then TTS after sound
            const soundPromise = this.playSound(config.media);
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
            await soundPromise;
            TTS.playPreparedAlert(prepared);  // fire-and-forget
        } else if (hasSound) {
            // Case 2: Sound only, no TTS — alert+sound simultaneously
            const soundPromise = this.playSound(config.media);
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
            await soundPromise;
        } else if (prepared) {
            // Case 3: TTS only, no sound — alert+TTS simultaneously
            TTS.playPreparedAlert(prepared);  // fire-and-forget
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
        } else {
            // Case 4: No sound, no TTS — just show the alert
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
        }

        // Wait for display duration
        await this.sleep(config.timing.displayDuration);

        // Run exit animation
        const exitAnim = config.animation.exit;
        // Don't add "Out" if the animation already ends with "Out"
        const exitAnimType = exitAnim.endsWith('Out') ? exitAnim : exitAnim + 'Out';
        await this.animate(alertEl, exitAnimType, config.animation.exitDuration);

        // Remove alert
        this.container.innerHTML = '';
        this.currentAlert = null;
    },

    /**
     * Build the alert DOM element
     */
    buildAlertElement(alertData, config) {
        const { amountSats, senderProfile, message, filteredMessage } = alertData;
        const style = config.style || {};
        const senderConfig = config.sender || {};
        const imagePosition = config.media?.imagePosition || 'above';
        const hasImage = !!(config.media?.image || config.media?.imageUrl);

        const alertEl = document.createElement('div');
        alertEl.className = `alert position-${style.position || 'top-left'}`;

        // Set custom position if specified
        if (style.position === 'custom' && style.customPosition) {
            alertEl.style.left = `${style.customPosition.x}%`;
            alertEl.style.top = `${style.customPosition.y}%`;
            alertEl.style.transform = 'translate(-50%, -50%)';
        }

        // Set animation CSS variables
        alertEl.style.setProperty('--animation-duration', `${config.animation?.entranceDuration || 500}ms`);
        alertEl.style.setProperty('--animation-easing', config.animation?.easing || 'ease-out');

        const contentEl = document.createElement('div');
        contentEl.className = 'alert-content';

        // Add image position class to content element for layout styling
        if (hasImage) {
            contentEl.classList.add(`image-${imagePosition}`);
        }

        // Create alert image element if configured
        let mediaImg = null;
        if (hasImage) {
            mediaImg = document.createElement('img');
            mediaImg.className = `alert-image position-${imagePosition}`;
            mediaImg.src = config.media.image || config.media.imageUrl;
            mediaImg.alt = '';
            mediaImg.onerror = () => mediaImg.style.display = 'none';
        }

        // Create text wrapper for layouts
        const textWrapper = document.createElement('div');
        textWrapper.className = 'alert-text-wrapper';

        // Get profile picture position setting
        const picturePosition = senderConfig.picturePosition || 'above';
        const isHorizontalPicture = picturePosition === 'left' || picturePosition === 'right';

        // Create profile picture element if enabled (with URL validation for security)
        let profilePicEl = null;
        if (senderConfig.showProfilePicture && senderProfile?.picture) {
            // Allow local test asset or validate external URLs
            const isLocalTestAsset = senderProfile.picture === this.DEFAULT_TEST_PICTURE;
            const safeImageUrl = isLocalTestAsset ? senderProfile.picture : Sanitize.imageUrl(senderProfile.picture);
            if (safeImageUrl) {
                profilePicEl = document.createElement('img');
                profilePicEl.className = `alert-profile-picture position-${picturePosition}`;
                profilePicEl.src = safeImageUrl;
                profilePicEl.alt = 'Profile';
                profilePicEl.style.width = `${senderConfig.pictureSize || 52}px`;
                profilePicEl.style.height = `${senderConfig.pictureSize || 52}px`;
                profilePicEl.referrerPolicy = 'no-referrer';  // Prevent tracking
                profilePicEl.onerror = () => profilePicEl.style.display = 'none';
            }
        }

        // Add profile picture for 'above' position (before everything)
        if (profilePicEl && picturePosition === 'above') {
            textWrapper.appendChild(profilePicEl);
        }

        // Build text from template - use filtered name if profanity was detected
        const senderName = alertData.filteredSenderName !== null && alertData.filteredSenderName !== undefined
            ? alertData.filteredSenderName
            : (senderProfile ? Profiles.getDisplayName(senderProfile) : 'Anonymous');

        // Security: Sanitize template to remove any HTML tags (defense against template injection)
        const safeTemplate = Sanitize.template(style.textTemplate || '{sender} zapped {amount} sats!');

        // Security: Validate color values (defense against CSS injection)
        const safeSenderColor = Sanitize.color(style.senderColor, '#00BFFF');
        const safeAmountColor = Sanitize.color(style.amountColor, '#FFD700');

        // Security: Double-sanitize sender name (defense-in-depth for external Nostr data)
        const safeSenderName = Sanitize.text(senderName);

        const text = safeTemplate
            .replace('{sender}', `<span class="alert-sender" style="color:${safeSenderColor}">${safeSenderName}</span>`)
            .replace('{amount}', `<span class="alert-amount" style="color:${safeAmountColor}">${Utils.formatSats(amountSats)}</span>`);

        const textEl = document.createElement('div');
        textEl.className = 'alert-text';
        // Security: Final DOMPurify pass on assembled HTML
        textEl.innerHTML = DOMPurify.sanitize(text, {
            ALLOWED_TAGS: ['span'],
            ALLOWED_ATTR: ['class', 'style']
        });
        textEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        textEl.style.fontSize = `${style.fontSize || 38}px`;
        textEl.style.fontWeight = style.fontWeight || 'bold';
        textEl.style.color = style.fontColor || '#ffffff';
        if (style.textShadow) {
            textEl.style.textShadow = style.textShadow;
        }

        // For left/right picture positions, create a header row containing picture + main text
        if (profilePicEl && isHorizontalPicture) {
            const headerRow = document.createElement('div');
            headerRow.className = 'alert-header-row';

            if (picturePosition === 'left') {
                headerRow.appendChild(profilePicEl);
                headerRow.appendChild(textEl);
            } else {
                headerRow.appendChild(textEl);
                headerRow.appendChild(profilePicEl);
            }
            textWrapper.appendChild(headerRow);
        } else {
            // For 'above' position or no picture, just add text directly
            textWrapper.appendChild(textEl);
        }

        // Add message if present (always below the main text)
        const displayMessage = filteredMessage !== undefined ? filteredMessage : message;
        if (displayMessage && style.messageTemplate) {
            // Security: Sanitize message template
            const safeMsgTemplate = Sanitize.template(style.messageTemplate || '"{message}"');
            // Security: Double-sanitize message (defense-in-depth for external Nostr data)
            const safeMessage = Sanitize.text(displayMessage);
            const msgText = safeMsgTemplate.replace('{message}', safeMessage);

            const msgEl = document.createElement('div');
            msgEl.className = 'alert-message';
            // textContent is already safe, but we use sanitized input for defense-in-depth
            msgEl.textContent = msgText;
            msgEl.style.color = Sanitize.color(style.messageColor, '#ffffff');
            msgEl.style.fontSize = `${style.messageFontSize || 20}px`;
            textWrapper.appendChild(msgEl);
        }

        // Assemble content based on image position
        if (mediaImg && imagePosition === 'background') {
            // Background image goes first, then text content
            contentEl.appendChild(mediaImg);
            contentEl.appendChild(textWrapper);
        } else if (mediaImg && imagePosition === 'above') {
            contentEl.appendChild(mediaImg);
            contentEl.appendChild(textWrapper);
        } else if (mediaImg && imagePosition === 'below') {
            contentEl.appendChild(textWrapper);
            contentEl.appendChild(mediaImg);
        } else if (mediaImg && imagePosition === 'left') {
            contentEl.appendChild(mediaImg);
            contentEl.appendChild(textWrapper);
        } else if (mediaImg && imagePosition === 'right') {
            contentEl.appendChild(textWrapper);
            contentEl.appendChild(mediaImg);
        } else {
            // No media image - just add the text wrapper
            contentEl.appendChild(textWrapper);
        }

        alertEl.appendChild(contentEl);
        return alertEl;
    },

    /**
     * Animate an element
     */
    async animate(element, animationType, duration) {
        // Map animation types to CSS classes
        const animationMap = {
            fadeIn: 'fadeIn',
            fadeOut: 'fadeOut',
            fadeOutOut: 'fadeOut',
            slideUp: 'slideUp',
            slideUpOut: 'slideUpOut',
            slideDown: 'slideDown',
            slideDownOut: 'slideDownOut',
            slideLeft: 'slideLeft',
            slideLeftOut: 'slideLeftOut',
            slideRight: 'slideRight',
            slideRightOut: 'slideRightOut',
            zoomIn: 'zoomIn',
            zoomOut: 'zoomOut',
            zoomOutOut: 'zoomOut',
            bounceIn: 'bounceIn',
            bounceOut: 'bounceOut',
            bounceOutOut: 'bounceOut',
            flipIn: 'flipIn',
            flipOut: 'flipOut',
            flipOutOut: 'flipOut',
            rotateIn: 'rotateIn',
            rotateOut: 'rotateOut',
            rotateOutOut: 'rotateOut'
        };

        const cssClass = animationMap[animationType] || 'fadeIn';
        element.style.setProperty('--animation-duration', `${duration}ms`);
        element.classList.add(`animate-${cssClass}`);

        await this.sleep(duration);
    },

    /**
     * Determine if TTS should be spoken for this alert
     */
    shouldSpeakTTS(alertData, config) {
        // Check if TTS is enabled for this tier/condition
        if (!config.tts?.enabled) {
            return false;
        }

        // Check if profanity was detected and TTS should be muted
        const filterSettings = this.settings?.filter || {};
        if (filterSettings.enabled && filterSettings.muteTTSOnProfanity) {
            // Check if the message was filtered (contains profanity)
            if (alertData.hasProfanity) {
                console.log('TTS muted due to profanity in message');
                return false;
            }
        }

        return true;
    },

    /**
     * Play alert sound and wait for it to finish
     */
    async playSound(media) {
        const soundSrc = media?.sound || media?.soundUrl;
        if (!soundSrc) return;

        const volume = (media.soundVolume || 80) / 100;
        await AudioEngine.play(soundSrc, volume);
    },

    // Default profile picture for test alerts (local asset)
    DEFAULT_TEST_PICTURE: 'assets/profile.png',

    /**
     * Send a test alert
     * @param {number} amountSats - Amount in satoshis
     * @param {string} senderName - Display name for sender
     * @param {string} message - Zap message
     */
    async sendTestAlert(amountSats, senderName, message) {
        const testProfile = {
            pubkey: 'test',
            name: senderName,
            displayName: senderName,
            picture: this.DEFAULT_TEST_PICTURE,
            isTestProfile: true,  // Flag to bypass URL validation
            isFallback: true
        };

        const filterResult = Filter.isEnabled ? Filter.filterMessage(message) : { filtered: false, message, blocked: false };

        // Don't show alert if message is blocked entirely
        if (filterResult.blocked) {
            console.log('Test alert blocked due to profane message');
            return;
        }

        const senderFilterResult = Filter.checkSenderName(testProfile);

        // Don't show alert if blocked due to sender name
        if (senderFilterResult.blocked) {
            console.log('Test alert blocked due to profane sender name');
            return;
        }

        const hasProfanity = filterResult.filtered || senderFilterResult.hasProfanity;

        const alertData = {
            eventId: 'test-' + Date.now(),
            amountSats,
            senderProfile: testProfile,
            filteredSenderName: senderFilterResult.filteredName,
            message,
            filteredMessage: filterResult.message,
            hasProfanity
        };

        // Broadcast to widgets so test alerts reach widget pages
        const broadcastName = senderFilterResult.filteredName || senderName;
        const broadcastMessage = filterResult.message;
        App.broadcastZap({
            eventId: alertData.eventId,
            amountSats: alertData.amountSats,
            senderPubkey: 'test',
            senderProfile: { name: senderName, displayName: senderName, picture: this.DEFAULT_TEST_PICTURE, nip05: null },
            senderName: broadcastName,
            message: broadcastMessage,
            timestamp: Math.floor(Date.now() / 1000)
        });

        // Check for poll vote interception
        let isPollVote = false;
        if (Poll.isRunning && broadcastMessage) {
            const matchedOption = Poll.matchKeyword(broadcastMessage);
            if (matchedOption >= 0) {
                const maxVoters = App.settings?.widgets?.poll?.maxVotersPerOption || 50;
                Poll.addVote(matchedOption, {
                    eventId: alertData.eventId,
                    amountSats: amountSats,
                    senderPubkey: 'test',
                    senderName: broadcastName,
                    senderProfile: { picture: this.DEFAULT_TEST_PICTURE }
                }, maxVoters);
                isPollVote = true;
                console.log(`Poll vote (test): option ${matchedOption}, ${amountSats} sats`);
            }
        }

        // Update cumulative sats and check milestones before displaying
        // so milestone alerts play first, then the original zap
        App.streamCumulativeSats += amountSats;
        let milestoneAlerts = [];
        if (!isPollVote) {
            milestoneAlerts = App.checkMilestones();
        }

        // Broadcast test alert (+ any milestone alerts) to other instances (obsMode → display)
        try {
            localStorage.setItem('zap-alerts-test-alert', JSON.stringify({
                data: alertData,
                milestones: milestoneAlerts,
                nonce: Date.now() + '-' + Math.random().toString(36).substr(2, 9)
            }));
        } catch (e) {}

        // Queue/display milestone alerts first, then the zap (skip for poll votes)
        if (!isPollVote) {
            for (const milestoneAlert of milestoneAlerts) {
                if (Queue.isEnabled) {
                    Queue.add(milestoneAlert);
                } else {
                    await this.display(milestoneAlert);
                }
            }

            if (Queue.isEnabled) {
                Queue.add(alertData);
            } else {
                await this.display(alertData);
            }
        }
    },

    /**
     * Display an alert without animation or sound (quick replay mode)
     */
    async displayQuick(alertData) {
        const { amountSats } = alertData;

        // Handle milestone alerts
        if (alertData.isMilestone) {
            const milestoneConfig = this.settings?.specialConditions?.milestones;
            if (!milestoneConfig) return;
            const alertEl = this.buildAlertElement(alertData, milestoneConfig, false, false);
            this.container.innerHTML = '';
            this.container.appendChild(alertEl);
            this.currentAlert = alertEl;
            await this.sleep(milestoneConfig.timing.displayDuration);
            this.container.innerHTML = '';
            this.currentAlert = null;
            return;
        }

        const tier = this.findMatchingTier(amountSats);
        const specialConditions = this.checkSpecialConditions(amountSats);
        const hasSpecial = specialConditions.length > 0;

        let config = tier;

        if (hasSpecial) {
            config = specialConditions[0].config;
        }

        if (!config) return;

        const alertEl = this.buildAlertElement(alertData, config);

        this.container.innerHTML = '';
        this.container.appendChild(alertEl);
        this.currentAlert = alertEl;

        // Show for display duration then remove (no animation, no sound)
        await this.sleep(config.timing.displayDuration);

        this.container.innerHTML = '';
        this.currentAlert = null;
    },

    /**
     * Sleep helper
     */
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};

// Make available globally
window.Alerts = Alerts;
