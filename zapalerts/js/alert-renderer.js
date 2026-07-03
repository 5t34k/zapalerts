/**
 * AlertRenderer — shared alert rendering functions.
 * Extracted from alerts.js so both app.html (local display) and alerts.html
 * (remote display via SyncBus) can render alerts without duplication.
 */

const AlertRenderer = {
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
            const isLocalTestAsset = senderProfile.picture === CONSTANTS.DEFAULT_TEST_PICTURE;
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
            : (senderProfile && typeof Profiles !== 'undefined'
                ? Profiles.getDisplayName(senderProfile) : 'Anonymous');

        // Security: Sanitize template to remove any HTML tags (defense against template injection)
        const safeTemplate = Sanitize.template(style.textTemplate || '{sender} zapped {amount}!');

        // Security: Validate color values (defense against CSS injection)
        const safeSenderColor = Sanitize.color(style.senderColor, '#00BFFF');
        const safeAmountColor = Sanitize.color(style.amountColor, '#FFD700');

        // Security: Double-sanitize sender name (defense-in-depth for external Nostr data)
        const safeSenderName = Sanitize.text(senderName);

        const text = safeTemplate
            .replace('{sender}', `<span class="alert-sender" style="color:${safeSenderColor}">${safeSenderName}</span>`)
            .replace('{amount}', `<span class="alert-amount" style="color:${safeAmountColor}">${Utils.formatAmount(amountSats, alertData.fiatAmount, alertData.fiatCurrency)}</span>`);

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
            contentEl.appendChild(textWrapper);
        }

        alertEl.appendChild(contentEl);
        return alertEl;
    },

    /**
     * Animate an element
     */
    async animate(element, animationType, duration) {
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
     * Play alert sound and wait for it to finish
     */
    async playSound(media) {
        const soundSrc = media?.sound || media?.soundUrl;
        if (!soundSrc) return;

        const volume = (media.soundVolume || 80) / 100;
        await AudioEngine.play(soundSrc, volume);
    },

    /**
     * Resolve media keys in a config to usable URLs (blob or passthrough).
     * Mutates config.media.image / config.media.sound in place.
     * Safe: errors are caught so the alert still renders (just without media).
     */
    async resolveMedia(config) {
        if (!config?.media) return;
        for (const field of ['image', 'sound']) {
            if (config.media[field] && MediaStore.isMediaKey(config.media[field])) {
                try {
                    const resolved = await MediaStore.resolve(config.media[field]);
                    if (resolved) config.media[field] = resolved;
                } catch (e) {
                    console.warn(`resolveMedia failed for ${field}:`, e);
                }
            }
        }
    },

    /**
     * Full display lifecycle: build element, animate, play audio/TTS, wait, exit, clear.
     * @param {HTMLElement} container - DOM container to render into
     * @param {object} alertData - Alert data (amountSats, senderProfile, message, etc.)
     * @param {object} config - Tier/condition/milestone config
     * @param {object} options - { quick, shouldSpeak, prepared, globalTts }
     *   quick: skip animation/sound, just show for duration and clear
     *   shouldSpeak: whether TTS should play
     *   prepared: pre-prepared TTS audio object (cache hit)
     *   globalTts: global TTS settings for inline prepare fallback
     */
    async runDisplay(container, alertData, config, options = {}) {
        await this.resolveMedia(config);
        const alertEl = this.buildAlertElement(alertData, config);
        container.innerHTML = '';
        container.appendChild(alertEl);

        if (options.quick) {
            // Quick mode: show for duration, no animation/sound/TTS
            await this.sleep(config.timing.displayDuration);
            container.innerHTML = '';
            return;
        }

        const hasSound = !!(config.media?.sound || config.media?.soundUrl);
        const prepared = options.prepared || null;

        // 4-way audio coordination: sound+TTS, sound only, TTS only, neither
        if (hasSound && prepared) {
            const soundPromise = this.playSound(config.media);
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
            await soundPromise;
            TTS.playPreparedAlert(prepared);
        } else if (hasSound) {
            const soundPromise = this.playSound(config.media);
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
            await soundPromise;
        } else if (prepared) {
            TTS.playPreparedAlert(prepared);
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
        } else {
            await this.animate(alertEl, config.animation.entrance, config.animation.entranceDuration);
        }

        // Wait for display duration
        await this.sleep(config.timing.displayDuration);

        // Exit animation
        const exitAnim = config.animation.exit;
        const exitAnimType = exitAnim.endsWith('Out') ? exitAnim : exitAnim + 'Out';
        await this.animate(alertEl, exitAnimType, config.animation.exitDuration);

        container.innerHTML = '';
    },

    /**
     * Sleep helper
     */
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};

// Make available globally
window.AlertRenderer = AlertRenderer;
