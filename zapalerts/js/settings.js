/**
 * Settings UI management
 */

const Settings = {
    settings: null,
    azTierModal: null,
    editingAzTierIndex: null,
    donationModal: null,
    helpModal: null,

    /**
     * Initialize settings UI
     */
    init(settings) {
        this.settings = settings;
        SettingsPanel.init();

        // Populate author npub from config with highlighted username
        if (window.Config) {
            const npub = Config.AUTHOR_NPUB;
            const highlighted = npub.replace(
                '5t34k',
                '<span class="npub-highlight">5t34k</span>'
            );
            const devNpubEl = document.getElementById('dev-npub');
            if (devNpubEl) {
                devNpubEl.innerHTML = highlighted;
                devNpubEl.dataset.npub = npub;
            }
            const modalDevNpubEl = document.getElementById('modal-dev-npub');
            if (modalDevNpubEl) {
                modalDevNpubEl.innerHTML = highlighted;
                modalDevNpubEl.dataset.npub = npub;
            }
        }

        // Note: Author's lightning address is fetched lazily when needed
        // (when generating a donation invoice) to avoid concurrent relay requests

        TierManager.init();
        this.bindEvents();
        this.renderAll();
    },

    async getAuthorLightningAddress() {
        return PaymentService.getAuthorLightningAddress(this.settings);
    },

    /**
     * Bind UI events
     */
    bindEvents() {
        // Panel open/close + sidebar navigation
        SettingsPanel.bindEvents();

        // Display Alerts tab
        document.getElementById('display-open-btn').addEventListener('click', () => {
            window.open('alerts.html', '_blank');
        });
        document.getElementById('display-copy-btn').addEventListener('click', () => {
            const url = new URL('alerts.html', window.location.href).href;
            navigator.clipboard.writeText(url).then(() => {
                const btn = document.getElementById('display-copy-btn');
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = 'Copy URL', 2000);
            });
        });

        // Reset stats controls — show confirmation modal
        const resetModal = ModalManager.register('confirm-reset-modal');
        document.getElementById('reset-stats-btn').addEventListener('click', () => resetModal.show());
        document.getElementById('reset-stats-btn-tab').addEventListener('click', () => resetModal.show());
        document.getElementById('confirm-reset-confirm').addEventListener('click', () => {
            resetModal.hide();
            Stream.reset();
        });

        // OBS resize modal
        const obsResizeModal = document.getElementById('obs-resize-modal');
        const hideObsResizeModal = () => obsResizeModal.classList.add('hidden');
        document.getElementById('obs-resize-modal-continue').addEventListener('click', hideObsResizeModal);
        document.getElementById('obs-resize-modal-dismiss').addEventListener('click', () => {
            hideObsResizeModal();
            SettingsPanel.close();
        });

        // Export modal (OBS mode)
        ModalManager.register('export-modal');
        document.getElementById('export-modal-copy').addEventListener('click', () => {
            const textarea = document.getElementById('export-modal-text');
            navigator.clipboard.writeText(textarea.value).then(() => {
                const btn = document.getElementById('export-modal-copy');
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });

        // Generic confirm modal
        ModalManager.register('generic-confirm-modal', {
            onClose: () => { this._genericConfirmCallback = null; }
        });
        document.getElementById('generic-confirm-ok').addEventListener('click', () => {
            const cb = this._genericConfirmCallback;
            ModalManager.hide('generic-confirm-modal');
            if (cb) cb();
        });

        // Auction controls
        document.getElementById('auction-start-btn').addEventListener('click', () => {
            this.handleAuctionStart();
        });
        document.getElementById('auction-end-btn').addEventListener('click', () => {
            this.handleAuctionEnd();
        });
        document.getElementById('auction-reset-btn').addEventListener('click', () => {
            this.handleAuctionReset();
        });

        // Listen for auction state changes
        document.addEventListener('auction-change', () => {
            this.renderAuctionState();
        });

        // Poll controls
        document.getElementById('poll-start-btn').addEventListener('click', () => {
            this.handlePollStart();
        });
        document.getElementById('poll-end-btn').addEventListener('click', () => {
            this.handlePollEnd();
        });
        document.getElementById('poll-reset-btn').addEventListener('click', () => {
            this.handlePollReset();
        });
        document.getElementById('poll-add-option-btn').addEventListener('click', () => {
            this.addPollOption();
        });

        // Listen for poll state changes
        document.addEventListener('poll-change', () => {
            this.renderPollState();
        });

        // Show/hide voter settings
        document.getElementById('poll-show-voters').addEventListener('change', (e) => {
            document.getElementById('poll-voter-settings').style.display = e.target.checked ? '' : 'none';
        });

        // Takeover threshold controls
        document.getElementById('takeover-add-threshold-btn').addEventListener('click', () => {
            this.openThresholdModal(-1);
        });

        // Threshold modal controls
        document.getElementById('threshold-modal-close').addEventListener('click', () => {
            document.getElementById('threshold-modal').classList.add('hidden');
        });
        document.getElementById('threshold-modal-cancel').addEventListener('click', () => {
            document.getElementById('threshold-modal').classList.add('hidden');
        });
        document.getElementById('threshold-modal-save').addEventListener('click', () => {
            this.saveThreshold();
        });

        // Threshold image upload
        document.getElementById('threshold-image-upload-btn').addEventListener('click', () => {
            document.getElementById('threshold-image-file').click();
        });
        document.getElementById('threshold-image-file').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const idx = this._editingThresholdIndex >= 0 ? this._editingThresholdIndex : 'new';
                const key = MediaStore.makeKey(`takeover-${idx}`, 'image');
                await MediaStore.store(key, file, { name: file.name, type: file.type, size: file.size });
                if (MediaStore.isMediaKey(this._thresholdImageData) && this._thresholdImageData !== key) {
                    MediaStore.remove(this._thresholdImageData);
                }
                this._thresholdImageData = key;
                document.getElementById('threshold-image-name').textContent = file.name;
                document.getElementById('threshold-image-clear').style.display = 'inline-block';
                document.getElementById('threshold-image-url').value = '';
            } catch (err) {
                console.error('Failed to store threshold image:', err);
                this.showToast('Failed to upload image — storage error', 'error');
            }
        });
        document.getElementById('threshold-image-clear').addEventListener('click', () => {
            if (MediaStore.isMediaKey(this._thresholdImageData)) MediaStore.remove(this._thresholdImageData);
            this._thresholdImageData = null;
            document.getElementById('threshold-image-name').textContent = 'No file selected';
            document.getElementById('threshold-image-clear').style.display = 'none';
            document.getElementById('threshold-image-file').value = '';
        });

        // Threshold sound upload
        document.getElementById('threshold-sound-upload-btn').addEventListener('click', () => {
            document.getElementById('threshold-sound-file').click();
        });
        document.getElementById('threshold-sound-file').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const idx = this._editingThresholdIndex >= 0 ? this._editingThresholdIndex : 'new';
                const key = MediaStore.makeKey(`takeover-${idx}`, 'sound');
                await MediaStore.store(key, file, { name: file.name, type: file.type, size: file.size });
                if (MediaStore.isMediaKey(this._thresholdSoundData) && this._thresholdSoundData !== key) {
                    MediaStore.remove(this._thresholdSoundData);
                }
                this._thresholdSoundData = key;
                document.getElementById('threshold-sound-name').textContent = file.name;
                document.getElementById('threshold-sound-clear').style.display = 'inline-block';
                document.getElementById('threshold-sound-url').value = '';
            } catch (err) {
                console.error('Failed to store threshold sound:', err);
                this.showToast('Failed to upload sound — storage error', 'error');
            }
        });
        document.getElementById('threshold-sound-clear').addEventListener('click', () => {
            if (MediaStore.isMediaKey(this._thresholdSoundData)) MediaStore.remove(this._thresholdSoundData);
            this._thresholdSoundData = null;
            document.getElementById('threshold-sound-name').textContent = 'No file selected';
            document.getElementById('threshold-sound-clear').style.display = 'none';
            document.getElementById('threshold-sound-file').value = '';
        });

        // Threshold URL clear buttons
        document.getElementById('threshold-image-url-clear').addEventListener('click', () => {
            document.getElementById('threshold-image-url').value = '';
            document.getElementById('threshold-image-url-clear').style.display = 'none';
        });
        document.getElementById('threshold-sound-url-clear').addEventListener('click', () => {
            document.getElementById('threshold-sound-url').value = '';
            document.getElementById('threshold-sound-url-clear').style.display = 'none';
        });

        // Show/hide URL clear buttons on input
        document.getElementById('threshold-image-url').addEventListener('input', (e) => {
            document.getElementById('threshold-image-url-clear').style.display = e.target.value ? 'inline-block' : 'none';
        });
        document.getElementById('threshold-sound-url').addEventListener('input', (e) => {
            document.getElementById('threshold-sound-url-clear').style.display = e.target.value ? 'inline-block' : 'none';
        });

        // Hype meter gradient toggle
        document.getElementById('hypemeter-fill-gradient').addEventListener('change', (e) => {
            document.getElementById('hypemeter-gradient-end-group').style.display = e.target.checked ? '' : 'none';
        });

        // Hype meter effect test button
        document.getElementById('takeover-hype-test-btn').addEventListener('click', () => {
            const hype = this.settings.widgets?.takeover?.hypeEffect || {};
            this.testTakeoverEffect({
                effect: hype.effect || 'confetti',
                color: hype.color || '#FFD700',
                duration: hype.duration || 5,
                text: hype.text ?? '',
                soundUrl: hype.soundUrl || '',
                soundVolume: hype.soundVolume || 80,
                imageUrl: hype.imageUrl || '',
                imageSize: hype.imageSize || 0,
                spotlight: false
            });
        });

        // Hype meter effect edit button
        document.getElementById('takeover-hype-edit-btn').addEventListener('click', () => {
            this.openHypeEffectModal();
        });

        // Hype effect modal controls
        document.getElementById('hype-effect-modal-close').addEventListener('click', () => {
            document.getElementById('hype-effect-modal').classList.add('hidden');
        });
        document.getElementById('hype-effect-modal-cancel').addEventListener('click', () => {
            document.getElementById('hype-effect-modal').classList.add('hidden');
        });
        document.getElementById('hype-effect-modal-save').addEventListener('click', () => {
            this.saveHypeEffect();
        });

        // Copy dev npub button
        document.getElementById('copy-dev-npub').addEventListener('click', () => {
            const devNpubEl = document.getElementById('dev-npub');
            const npub = devNpubEl.dataset.npub || devNpubEl.textContent;
            navigator.clipboard.writeText(npub).then(() => {
                const btn = document.getElementById('copy-dev-npub');
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });

        // Open on NostrGate button
        document.getElementById('open-nostrgate-btn').addEventListener('click', () => {
            window.open('https://nostrgate.com/#nprofile1qqsr29c6mrxlzaa20qvw8q63pjqjz4n46uaztg2pwsexw79z4hnxywsyrnlz6', '_blank');
        });

        // Open in Nostr app button
        document.getElementById('open-nostr-app-btn').addEventListener('click', () => {
            const npub = Config.AUTHOR_NPUB;
            window.location.href = `nostr:${npub}`;
        });

        // Donation panel
        document.getElementById('zap-dev-btn').addEventListener('click', () => {
            const panel = document.getElementById('donation-panel');
            const wasHidden = panel.classList.contains('hidden');
            panel.classList.toggle('hidden');
            // Reset state when toggling
            this.resetDonationPanel();
            // Scroll into view when opening
            if (wasHidden) {
                setTimeout(() => {
                    panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 50);
            }
        });

        // Quick amount buttons
        document.querySelectorAll('.quick-amount').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('donation-amount').value = btn.dataset.amount;
            });
        });

        // Generate invoice button
        document.getElementById('generate-invoice-btn').addEventListener('click', () => {
            this.generateDonationInvoice();
        });

        // Copy invoice button
        document.getElementById('copy-invoice-btn').addEventListener('click', () => {
            const invoice = document.getElementById('invoice-text').value;
            navigator.clipboard.writeText(invoice).then(() => {
                const btn = document.getElementById('copy-invoice-btn');
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });

        // Help modal
        this.helpModal = document.getElementById('help-modal');

        document.getElementById('help-link').addEventListener('click', (e) => {
            e.preventDefault();
            this.openHelpModal();
        });

        document.getElementById('help-modal-close').addEventListener('click', () => {
            this.closeHelpModal();
        });

        this.helpModal.addEventListener('click', (e) => {
            if (e.target === this.helpModal) {
                this.closeHelpModal();
            }
        });

        // Help guide link — copy URL in OBS mode
        const helpGuideLink = document.getElementById('help-guide-link');
        if (helpGuideLink && App.obsMode) {
            helpGuideLink.addEventListener('click', (e) => {
                e.preventDefault();
                navigator.clipboard.writeText('https://zapsonstream.com/guide').then(() => {
                    const original = helpGuideLink.textContent;
                    helpGuideLink.textContent = 'Copied!';
                    setTimeout(() => helpGuideLink.textContent = original, 2000);
                });
            });
        }

        // Donation modal
        this.donationModal = document.getElementById('donation-modal');

        document.getElementById('footer-support-dev-link').addEventListener('click', (e) => {
            e.preventDefault();
            this.openDonationModal();
        });

        // Version link — shows What's New modal
        const versionLink = document.getElementById('footer-version-link');
        versionLink.textContent = `v${Config.APP_VERSION}`;
        versionLink.addEventListener('click', (e) => {
            e.preventDefault();
            Welcome.forceShow();
        });

        document.getElementById('donation-modal-close').addEventListener('click', () => {
            this.closeDonationModal();
        });

        this.donationModal.addEventListener('click', (e) => {
            if (e.target === this.donationModal) {
                this.closeDonationModal();
            }
        });

        // Modal support section buttons
        document.getElementById('modal-zap-dev-btn').addEventListener('click', () => {
            const panel = document.getElementById('modal-donation-panel');
            panel.classList.toggle('hidden');
            // Reset inner state but don't re-hide the panel
            PaymentUI.resetPanel(PaymentUI.MODAL_CONFIG);
            // Scroll panel into view so the full donation form is visible
            if (!panel.classList.contains('hidden')) {
                panel.scrollIntoView({ behavior: 'smooth', block: 'end' });
            }
        });

        document.getElementById('modal-copy-dev-npub').addEventListener('click', () => {
            const devNpubEl = document.getElementById('modal-dev-npub');
            const npub = devNpubEl.dataset.npub || devNpubEl.textContent;
            navigator.clipboard.writeText(npub).then(() => {
                const btn = document.getElementById('modal-copy-dev-npub');
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });

        document.getElementById('modal-open-nostrgate-btn').addEventListener('click', () => {
            window.open('https://nostrgate.com/#nprofile1qqsr29c6mrxlzaa20qvw8q63pjqjz4n46uaztg2pwsexw79z4hnxywsyrnlz6', '_blank');
        });

        document.getElementById('modal-open-nostr-app-btn').addEventListener('click', () => {
            window.location.href = `nostr:${Config.AUTHOR_NPUB}`;
        });

        // Modal quick amount buttons
        document.querySelectorAll('.modal-quick-amount').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('modal-donation-amount').value = btn.dataset.amount;
            });
        });

        // Modal generate invoice button
        document.getElementById('modal-generate-invoice-btn').addEventListener('click', () => {
            this.generateModalDonationInvoice();
        });

        // Modal copy invoice button
        document.getElementById('modal-copy-invoice-btn').addEventListener('click', () => {
            const invoice = document.getElementById('modal-invoice-text').value;
            navigator.clipboard.writeText(invoice).then(() => {
                const btn = document.getElementById('modal-copy-invoice-btn');
                const originalText = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = originalText, 2000);
            });
        });

        // Mark as paid buttons
        document.getElementById('mark-paid-btn').addEventListener('click', () => {
            PaymentUI.markPaid(PaymentUI.SIDEBAR_CONFIG);
        });
        document.getElementById('modal-mark-paid-btn').addEventListener('click', () => {
            PaymentUI.markPaid(PaymentUI.MODAL_CONFIG);
        });

        // Relay management
        document.getElementById('add-relay-btn').addEventListener('click', () => {
            this.addRelay();
        });

        document.getElementById('new-relay-url').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addRelay();
        });

        // Monitoring mode toggle
        document.querySelectorAll('.mode-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.switchMonitoringMode(e.target.dataset.mode);
            });
        });

        // Pubkey management
        document.getElementById('add-pubkey-btn').addEventListener('click', () => {
            this.addPubkey();
        });

        // Event management
        document.getElementById('add-event-btn').addEventListener('click', () => {
            this.addEvent();
        });

        document.getElementById('add-latest-stream-btn').addEventListener('click', () => {
            this.addLatestStream();
        });

        document.getElementById('new-event').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addEvent();
        });

        // OBS file-import buttons
        document.getElementById('import-npub-btn').addEventListener('click', () => {
            document.getElementById('import-npub-file').click();
        });
        document.getElementById('import-npub-file').addEventListener('change', (e) => {
            this.importNpubFromFile(e.target.files[0]);
            e.target.value = '';
        });

        document.getElementById('import-event-btn').addEventListener('click', () => {
            document.getElementById('import-event-file').click();
        });
        document.getElementById('import-event-file').addEventListener('change', (e) => {
            this.importEventFromFile(e.target.files[0]);
            e.target.value = '';
        });

        // Currency tab
        document.getElementById('currency-display').addEventListener('change', async (e) => {
            const displayCurrency = e.target.value;
            this.settings.currency.displayCurrency = displayCurrency;
            this.save();
            this.renderCurrencySettings();

            // Show currency-changed warning
            const notice = document.getElementById('currency-changed-notice');
            if (notice) notice.classList.remove('hidden');

            // Clear stale donation URL
            const result = document.getElementById('donate-url-result');
            if (result) {
                result.classList.add('hidden');
                const urlText = document.getElementById('donate-url-text');
                if (urlText) urlText.value = '';
                const qr = document.getElementById('donate-url-qr');
                if (qr) qr.innerHTML = '';
            }

            // Publish currency config so widgets/alerts update immediately
            if (displayCurrency !== 'sats') {
                await ExchangeRate.getRate(displayCurrency);
                ExchangeRate.broadcastRate();
                ExchangeRate.startAutoRefresh(displayCurrency);
            } else {
                ExchangeRate.stopAutoRefresh();
            }
            App.publishCurrencyConfig(displayCurrency);
        });
        document.getElementById('currency-quick-sats').addEventListener('change', (e) => {
            const parsed = e.target.value.split(',').map(s => parseInt(s.trim(), 10)).filter(n => n > 0);
            if (parsed.length > 0) {
                this.settings.currency.quickAmountsSats = parsed;
                this.save();
            }
        });
        document.getElementById('currency-quick-fiat').addEventListener('change', (e) => {
            const parsed = e.target.value.split(',').map(s => parseFloat(s.trim())).filter(n => n > 0);
            if (parsed.length > 0) {
                this.settings.currency.quickAmountsFiat = parsed;
                this.save();
            }
        });
        document.getElementById('currency-fiat-tolerance').addEventListener('change', (e) => {
            const val = parseInt(e.target.value, 10);
            if (val >= 1 && val <= 50) {
                this.settings.currency.fiatTolerance = val;
                this.save();
            }
        });

        // Donation URL generation
        document.getElementById('generate-donate-url-btn').addEventListener('click', () => {
            this.generateDonateUrl();
        });
        document.getElementById('copy-donate-url-btn').addEventListener('click', () => {
            const url = document.getElementById('donate-url-text').value;
            navigator.clipboard.writeText(url).then(() => {
                const btn = document.getElementById('copy-donate-url-btn');
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy URL'; }, 2000);
            });
        });

        // Tier management
        document.getElementById('add-tier-btn').addEventListener('click', () => {
            TierManager.addTier();
        });

        // Special conditions
        document.getElementById('palindrome-enabled').addEventListener('change', (e) => {
            this.settings.specialConditions.palindrome.enabled = e.target.checked;
            document.getElementById('palindrome-settings').classList.toggle('hidden', !e.target.checked);
            this.save();
        });

        document.getElementById('palindrome-min-sats').addEventListener('change', (e) => {
            this.settings.specialConditions.palindrome.minSats = parseInt(e.target.value) || 100;
            this.save();
        });

        document.getElementById('palindrome-edit-btn').addEventListener('click', () => {
            TierManager.editSpecialCondition('palindrome');
        });

        document.getElementById('palindrome-test-btn').addEventListener('click', () => {
            TierManager.testSpecialCondition('palindrome');
        });

        // Milestones special condition
        document.getElementById('milestones-enabled').addEventListener('change', (e) => {
            this.settings.specialConditions.milestones.enabled = e.target.checked;
            document.getElementById('milestones-settings').classList.toggle('hidden', !e.target.checked);
            this.save();
        });

        document.getElementById('add-milestone-btn').addEventListener('click', () => {
            TierManager.addMilestoneAmount();
        });

        document.getElementById('new-milestone-amount').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') TierManager.addMilestoneAmount();
        });

        document.getElementById('milestones-edit-btn').addEventListener('click', () => {
            TierManager.editSpecialCondition('milestones');
        });

        document.getElementById('milestones-test-btn').addEventListener('click', () => {
            TierManager.testSpecialCondition('milestones');
        });

        // New Top Zap special condition
        document.getElementById('newtopzap-enabled').addEventListener('change', (e) => {
            this.settings.specialConditions.newTopZap.enabled = e.target.checked;
            document.getElementById('newtopzap-settings').classList.toggle('hidden', !e.target.checked);
            this.save();
        });

        document.getElementById('newtopzap-min-sats').addEventListener('change', (e) => {
            this.settings.specialConditions.newTopZap.minSats = parseInt(e.target.value) || 1000;
            this.save();
        });

        document.getElementById('newtopzap-edit-btn').addEventListener('click', () => {
            TierManager.editSpecialCondition('newTopZap');
        });

        document.getElementById('newtopzap-test-btn').addEventListener('click', () => {
            TierManager.testSpecialCondition('newTopZap');
        });

        // Filter settings
        document.getElementById('filter-enabled').addEventListener('change', (e) => {
            this.settings.filter.enabled = e.target.checked;
            this.save();
        });

        document.getElementById('filter-action').addEventListener('change', (e) => {
            this.settings.filter.action = e.target.value;
            this.save();
        });

        document.getElementById('add-word-btn').addEventListener('click', () => {
            this.addBannedWord();
        });

        document.getElementById('new-banned-word').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addBannedWord();
        });

        document.getElementById('mute-tts-profanity').addEventListener('change', (e) => {
            this.settings.filter.muteTTSOnProfanity = e.target.checked;
            this.save();
        });

        // Banned words accordion
        document.getElementById('banned-words-toggle').addEventListener('click', () => {
            this.toggleAccordion('banned-words');
        });

        // Banned profiles settings
        document.getElementById('banned-profile-action').addEventListener('change', (e) => {
            this.settings.filter.bannedProfileAction = e.target.value;
            document.getElementById('banned-profile-anonymize-settings').style.display =
                e.target.value === 'anonymize' ? 'block' : 'none';
            this.save();
        });

        document.getElementById('banned-profile-replacement-name').addEventListener('change', (e) => {
            this.settings.filter.bannedProfileReplacementName = e.target.value || 'Blocked';
            this.save();
        });

        document.getElementById('add-profile-btn').addEventListener('click', () => {
            this.addBannedProfile();
        });

        document.getElementById('new-banned-profile').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addBannedProfile();
        });

        // Banned profiles accordion
        document.getElementById('banned-profiles-toggle').addEventListener('click', () => {
            this.toggleAccordion('banned-profiles');
        });

        // Queue settings
        document.getElementById('min-zap-sats').addEventListener('change', (e) => {
            this.settings.globalSettings.minimumZapSats = parseInt(e.target.value) || 0;
            this.save();
        });

        document.getElementById('queue-delay').addEventListener('change', (e) => {
            this.settings.queue.delayBetweenAlerts = parseInt(e.target.value) || 500;
            this.save();
        });

        document.getElementById('queue-max-size').addEventListener('change', (e) => {
            this.settings.queue.maxQueueSize = parseInt(e.target.value) || 50;
            this.save();
        });

        document.getElementById('queue-sort-mode').addEventListener('change', (e) => {
            this.settings.queue.sortMode = e.target.value;
            Queue.setSortMode(e.target.value);
            this.save();
        });

        // Queue controls
        document.getElementById('queue-pause-btn').addEventListener('click', () => {
            Queue.pause();
            this.updateQueueControlButtons();
        });

        document.getElementById('queue-next-btn').addEventListener('click', () => {
            Queue.processOne();
        });

        document.getElementById('queue-resume-btn').addEventListener('click', () => {
            Queue.resume();
            this.updateQueueControlButtons();
        });

        document.getElementById('queue-clear-btn').addEventListener('click', () => {
            this.showConfirm('Clear Queue', 'Clear all queued zaps?', () => {
                Queue.clear();
            });
        });

        // Global settings
        document.getElementById('chroma-color').addEventListener('change', (e) => {
            this.settings.globalSettings.chromaKeyColor = e.target.value;
            this.save();
            this.applyBackground();
        });

        document.getElementById('transparent-bg').addEventListener('change', (e) => {
            this.settings.globalSettings.transparentBackground = e.target.checked;
            document.getElementById('chroma-color').disabled = e.target.checked;
            this.save();
            this.applyBackground();
        });

        // Export/Import
        document.getElementById('export-settings-btn').addEventListener('click', () => {
            this.exportSettings();
        });

        document.getElementById('import-settings-btn').addEventListener('click', () => {
            document.getElementById('import-file').click();
        });

        document.getElementById('import-file').addEventListener('change', (e) => {
            this.importSettings(e.target.files[0]);
        });

        document.getElementById('reset-settings-btn').addEventListener('click', () => {
            this.resetAllSettings();
        });

        // Test mode
        document.getElementById('listen-all-zaps').addEventListener('change', (e) => {
            this.settings.testMode.listenToAllZaps = e.target.checked;
            document.getElementById('test-mode-indicator').classList.toggle('hidden', !e.target.checked);
            this.save();
            // Resubscribe with new settings
            Nostr.updateSettings(this.settings);
        });

        document.getElementById('test-alert-btn').addEventListener('click', () => {
            this.sendTestAlert();
        });

        // Quick send preset buttons
        document.getElementById('test-quick-100').addEventListener('click', () => {
            this.sendTestAlert(100);
        });
        document.getElementById('test-quick-1k').addEventListener('click', () => {
            this.sendTestAlert(1000);
        });
        document.getElementById('test-quick-10k').addEventListener('click', () => {
            this.sendTestAlert(10000);
        });
        document.getElementById('test-quick-100k').addEventListener('click', () => {
            this.sendTestAlert(100000);
        });

        // Rapid fire controls
        document.getElementById('test-rapid-start').addEventListener('click', () => {
            this.startRapidFire();
        });
        document.getElementById('test-rapid-stop').addEventListener('click', () => {
            this.stopRapidFire();
        });

        // Clean up rapid fire on page unload
        window.addEventListener('beforeunload', () => {
            this.stopRapidFire();
        });

        // Connection status updates
        document.addEventListener('nostr-connection-status', (e) => {
            this.updateConnectionStatus(e.detail);
        });

        // Keyboard shortcut to toggle settings
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                if (this.helpModal && !this.helpModal.classList.contains('hidden')) {
                    this.closeHelpModal();
                } else if (this.azTierModal && !this.azTierModal.classList.contains('hidden')) {
                    this.closeAzTierModal();
                } else if (this.donationModal && !this.donationModal.classList.contains('hidden')) {
                    this.closeDonationModal();
                } else if (TierManager.tierModal && !TierManager.tierModal.classList.contains('hidden')) {
                    TierManager.closeTierModal();
                }
            }
        });

        // Tier modal events
        TierManager.bindEvents();

        // TTS settings tab controls
        this.bindTTSEvents();

        // Widget settings (schemas defined in settings-widget-schemas.js)
        WidgetSchemas.bindAll();

        // Toggle grid settings visibility based on layout
        document.getElementById('allzappers-layout').addEventListener('change', (e) => {
            const gridSettings = document.getElementById('allzappers-grid-settings');
            gridSettings.style.display = e.target.value === 'grid' ? 'block' : 'none';
        });

        // Toggle title settings visibility
        document.getElementById('allzappers-title-enabled').addEventListener('change', (e) => {
            document.getElementById('allzappers-title-settings').style.display = e.target.checked ? 'block' : 'none';
        });

        // All Zappers tier modal
        this.azTierModal = document.getElementById('az-tier-modal');

        document.getElementById('az-add-tier-btn').addEventListener('click', () => {
            this.addAllZappersTier();
        });
        document.getElementById('az-tier-modal-close').addEventListener('click', () => {
            this.closeAzTierModal();
        });
        document.getElementById('az-tier-modal-cancel').addEventListener('click', () => {
            this.closeAzTierModal();
        });
        document.getElementById('az-tier-modal-save').addEventListener('click', () => {
            this.saveAzTier();
        });
        this.azTierModal.addEventListener('click', (e) => {
            if (e.target === this.azTierModal) {
                this.closeAzTierModal();
            }
        });

        // Live preview listeners
        ['az-tier-color', 'az-tier-font-size', 'az-tier-font-weight', 'az-tier-glow'].forEach(id => {
            const el = document.getElementById(id);
            el.addEventListener('input', () => this.updateAzTierPreview());
            el.addEventListener('change', () => this.updateAzTierPreview());
        });

    },

    /**
     * Render all settings
     */
    renderAll() {
        this.renderRelays();
        this.renderMonitoringMode();
        this.renderPubkeys();
        this.renderEvents();
        this.renderTTSSettings();
        TierManager.renderTiers();
        TierManager.renderSpecialConditions();
        this.renderFilter();
        this.renderQueueSettings();
        this.renderGlobalSettings();
        this.renderCurrencySettings();
        this.renderTestSettings();
        this.renderWidgetLinks();
        this.renderWidgetTabActions();
        this.bindGuideCopyButtons();
        WidgetSchemas.populateAll();
        this.renderAuctionState();
        this.renderPollState();
        this.renderPollOptions();
        this.renderTakeoverSettings();
        this.renderTakeoverThresholds();
    },

    /**
     * Render monitoring mode UI state
     */
    renderMonitoringMode() {
        const mode = this.settings.monitoringMode || 'accounts';

        document.querySelectorAll('.mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        document.getElementById('accounts-mode').classList.toggle('hidden', mode !== 'accounts');
        document.getElementById('events-mode').classList.toggle('hidden', mode !== 'events');
    },

    /**
     * Render relay list
     */
    renderRelays() {
        const list = document.getElementById('relay-list');
        list.innerHTML = '';

        for (const relay of this.settings.relays) {
            const item = document.createElement('div');
            item.className = 'relay-item';

            const status = Nostr.getConnectionStatus(relay.url);

            // Security: Escape relay URL to prevent XSS
            const safeRelayUrl = Sanitize.escape(relay.url);
            item.innerHTML = `
                <span class="status-indicator ${Sanitize.escape(status)}"></span>
                <label class="toggle-switch">
                    <input type="checkbox" ${relay.enabled ? 'checked' : ''} data-relay="${safeRelayUrl}">
                    <span class="slider"></span>
                </label>
                <span class="relay-url ${relay.enabled ? '' : 'disabled'}">${safeRelayUrl}</span>
                <button class="delete-btn" data-relay="${safeRelayUrl}">&times;</button>
            `;

            // Bind events
            const checkbox = item.querySelector('input');
            const urlSpan = item.querySelector('.relay-url');

            checkbox.addEventListener('change', (e) => {
                relay.enabled = e.target.checked;
                urlSpan.classList.toggle('disabled', !e.target.checked);
                this.save();
                Nostr.updateSettings(this.settings);
            });

            item.querySelector('.delete-btn').addEventListener('click', () => {
                this.removeRelay(relay.url);
            });

            list.appendChild(item);
        }
    },

    /**
     * Add a relay
     */
    addRelay() {
        const input = document.getElementById('new-relay-url');
        let url = input.value.trim();

        if (!url) return;

        // Ensure wss:// prefix
        if (!url.startsWith('wss://') && !url.startsWith('ws://')) {
            url = 'wss://' + url;
        }

        // Check for duplicate
        if (this.settings.relays.some(r => r.url === url)) {
            this.showToast('Relay already exists', 'error');
            return;
        }

        this.settings.relays.push({ url, enabled: true });
        input.value = '';
        this.save();
        this.renderRelays();
        Nostr.updateSettings(this.settings);
    },

    /**
     * Remove a relay
     */
    removeRelay(url) {
        this.settings.relays = this.settings.relays.filter(r => r.url !== url);
        this.save();
        this.renderRelays();
        Nostr.updateSettings(this.settings);
    },

    /**
     * Render pubkey list
     */
    renderPubkeys() {
        const list = document.getElementById('pubkey-list');
        list.innerHTML = '';

        for (const pubkey of this.settings.monitoredPubkeys) {
            const item = document.createElement('div');
            item.className = 'pubkey-item';

            // Security: Escape all user-provided values to prevent XSS
            item.innerHTML = `
                <div class="pubkey-info">
                    <div class="pubkey-label">${Sanitize.escape(pubkey.label || 'Unnamed')}</div>
                    <div class="pubkey-value">${Sanitize.escape(pubkey.npub)}</div>
                </div>
                <button class="delete-btn" data-hex="${Sanitize.escape(pubkey.hex)}">&times;</button>
            `;

            item.querySelector('.delete-btn').addEventListener('click', () => {
                this.removePubkey(pubkey.hex);
            });

            list.appendChild(item);
        }
    },

    /**
     * Add a pubkey
     */
    async addPubkey() {
        const npubInput = document.getElementById('new-pubkey');
        const btn = document.getElementById('add-pubkey-btn');

        const npub = npubInput.value.trim();

        if (!npub) return;

        const hex = Utils.npubToHex(npub);
        if (!hex) {
            this.showToast('Invalid npub format', 'error');
            return;
        }

        // Check for duplicate
        if (this.settings.monitoredPubkeys.some(p => p.hex === hex)) {
            this.showToast('Pubkey already added', 'error');
            return;
        }

        // Disable button while fetching profile
        btn.disabled = true;
        const originalText = btn.textContent;
        btn.textContent = 'Fetching...';

        let label = 'Unnamed';
        try {
            const pool = window.Nostr?.getPool();
            if (pool) {
                const relaySettings = this.settings?.relays || [];
                let relays = relaySettings.filter(r => r.enabled).map(r => r.url);
                if (relays.length === 0) {
                    relays = Config.DEFAULT_PROFILE_RELAYS.slice(0, 2);
                } else {
                    relays = relays.slice(0, 2);
                }

                const profile = await new Promise((resolve) => {
                    const timeout = setTimeout(() => {
                        try { sub.close(); } catch {}
                        resolve(null);
                    }, 5000);

                    try {
                        const sub = pool.subscribeMany(
                            relays,
                            [{ kinds: [0], authors: [hex], limit: 1 }],
                            {
                                onevent: (event) => {
                                    clearTimeout(timeout);
                                    sub.close();
                                    try { resolve(JSON.parse(event.content)); }
                                    catch { resolve(null); }
                                },
                                oneose: () => {
                                    clearTimeout(timeout);
                                    sub.close();
                                    resolve(null);
                                }
                            }
                        );
                    } catch (error) {
                        clearTimeout(timeout);
                        resolve(null);
                    }
                });

                if (profile && (profile.display_name || profile.name)) {
                    label = profile.display_name || profile.name;
                }
            }
        } finally {
            btn.disabled = false;
            btn.textContent = originalText;
        }

        this.settings.monitoredPubkeys.push({ npub, hex, label });
        npubInput.value = '';
        this.save();
        this.renderPubkeys();
        Nostr.updateSettings(this.settings);
        this.showMonitoringChangedNotice();
    },

    /**
     * Import npub from a .txt file (OBS paste workaround)
     */
    importNpubFromFile(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            document.getElementById('new-pubkey').value = reader.result.trim();
            this.addPubkey();
        };
        reader.readAsText(file);
    },

    /**
     * Remove a pubkey
     */
    removePubkey(hex) {
        this.settings.monitoredPubkeys = this.settings.monitoredPubkeys.filter(p => p.hex !== hex);
        this.save();
        this.renderPubkeys();
        Nostr.updateSettings(this.settings);
    },

    /**
     * Switch monitoring mode
     */
    switchMonitoringMode(mode) {
        this.settings.monitoringMode = mode;

        // Update UI
        document.querySelectorAll('.mode-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.mode === mode);
        });

        document.getElementById('accounts-mode').classList.toggle('hidden', mode !== 'accounts');
        document.getElementById('events-mode').classList.toggle('hidden', mode !== 'events');

        this.save();
        Nostr.updateSettings(this.settings);
        this.showMonitoringChangedNotice();
    },

    /**
     * Show the monitoring-changed notice
     */
    showMonitoringChangedNotice() {
        const notice = document.getElementById('monitoring-changed-notice');
        if (notice) {
            notice.classList.remove('hidden');
        }

        // Clear the old donation URL and QR so stale links can't be copied
        const result = document.getElementById('donate-url-result');
        if (result) {
            result.classList.add('hidden');
            const urlText = document.getElementById('donate-url-text');
            if (urlText) urlText.value = '';
            const qr = document.getElementById('donate-url-qr');
            if (qr) qr.innerHTML = '';
        }
    },

    /**
     * Render event list
     */
    renderEvents() {
        const list = document.getElementById('event-list');
        list.innerHTML = '';

        for (const event of (this.settings.monitoredEvents || [])) {
            const item = document.createElement('div');
            item.className = 'pubkey-item';

            // Display truncated aTag for naddr entries, hex ID for others
            const displayValue = event.type === 'naddr'
                ? Utils.truncateHex(event.aTag, 12)
                : Utils.truncateHex(event.id, 12);
            const deleteKey = event.type === 'naddr' ? event.aTag : event.id;

            // Security: Escape all user-provided values to prevent XSS
            item.innerHTML = `
                <div class="pubkey-info">
                    <div class="pubkey-label">${Sanitize.escape(event.label || 'Unnamed')}</div>
                    <div class="pubkey-value">${Sanitize.escape(displayValue)}</div>
                </div>
                <button class="delete-btn">&times;</button>
            `;

            item.querySelector('.delete-btn').addEventListener('click', () => {
                this.removeEvent(deleteKey);
            });

            list.appendChild(item);
        }

        // Update the "Add Latest Stream" button text based on whether events exist
        const streamBtn = document.getElementById('add-latest-stream-btn');
        if (streamBtn) {
            const hasEvents = (this.settings.monitoredEvents || []).length > 0;
            streamBtn.textContent = hasEvents ? 'Replace with Latest Stream' : 'Add Latest Stream';
        }
    },

    /**
     * Add an event
     */
    addEvent() {
        const eventInput = document.getElementById('new-event');
        const labelInput = document.getElementById('new-event-label');

        const eventStr = eventInput.value.trim();
        const label = labelInput.value.trim();

        if (!eventStr) return;

        const eventData = Utils.neventToData(eventStr);
        if (!eventData) {
            this.showToast('Invalid nevent, note, or naddr format', 'error');
            return;
        }

        // Check for duplicate
        const existing = this.settings.monitoredEvents || [];
        if (eventData.type === 'naddr') {
            if (existing.some(e => e.aTag === eventData.aTag)) {
                this.showToast('Event already added', 'error');
                return;
            }
        } else {
            if (existing.some(e => e.id === eventData.id)) {
                this.showToast('Event already added', 'error');
                return;
            }
        }

        if (!this.settings.monitoredEvents) {
            this.settings.monitoredEvents = [];
        }

        if (eventData.type === 'naddr') {
            this.settings.monitoredEvents.push({
                type: 'naddr',
                aTag: eventData.aTag,
                nevent: eventStr,
                relays: eventData.relays,
                label: label || 'Unnamed'
            });
        } else {
            this.settings.monitoredEvents.push({
                id: eventData.id,
                nevent: eventStr,
                relays: eventData.relays,
                label: label || 'Unnamed'
            });
        }

        eventInput.value = '';
        labelInput.value = '';
        this.save();
        this.renderEvents();
        Nostr.updateSettings(this.settings);
        this.showMonitoringChangedNotice();
    },

    /**
     * Import event ID from a .txt file (OBS paste workaround)
     */
    importEventFromFile(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            document.getElementById('new-event').value = reader.result.trim();
            document.getElementById('new-event-label').value = file.name.replace(/\.txt$/i, '');
            this.addEvent();
        };
        reader.readAsText(file);
    },

    /**
     * Add latest kind 30311 stream event from the first monitored pubkey
     */
    async addLatestStream() {
        const noNpubNotice = document.getElementById('no-npub-notice');
        const btn = document.getElementById('add-latest-stream-btn');

        // Check for configured npub
        const pubkeys = this.settings.monitoredPubkeys || [];
        if (pubkeys.length === 0) {
            if (noNpubNotice) noNpubNotice.classList.remove('hidden');
            return;
        }
        if (noNpubNotice) noNpubNotice.classList.add('hidden');

        const pubkeyHex = pubkeys[0].hex;

        // Get enabled relays
        const relaySettings = this.settings.relays || [];
        let relays = relaySettings.filter(r => r.enabled).map(r => r.url);
        if (relays.length === 0) {
            this.showToast('No relays configured', 'error');
            return;
        }

        // Get pool
        const pool = window.Nostr?.getPool();
        if (!pool) {
            this.showToast('Nostr pool not available', 'error');
            return;
        }

        // Disable button while fetching
        btn.disabled = true;
        btn.textContent = 'Searching...';

        try {
            const event = await new Promise((resolve) => {
                let bestEvent = null;

                const timeout = setTimeout(() => {
                    try { sub.close(); } catch {}
                    resolve(bestEvent);
                }, 8000);

                const sub = pool.subscribeMany(
                    relays,
                    [
                        { kinds: [30311], authors: [pubkeyHex], limit: 1 },
                        { kinds: [30311], '#p': [pubkeyHex], limit: 1 }
                    ],
                    {
                        onevent: (ev) => {
                            if (!bestEvent || ev.created_at > bestEvent.created_at) {
                                bestEvent = ev;
                            }
                        },
                        oneose: () => {
                            clearTimeout(timeout);
                            sub.close();
                            resolve(bestEvent);
                        }
                    }
                );
            });

            if (!event) {
                this.showToast('No live stream found for this account', 'error');
                return;
            }

            // Extract d tag and title tag
            const dTag = (event.tags.find(t => t[0] === 'd') || [])[1] || '';
            const title = (event.tags.find(t => t[0] === 'title') || [])[1] || '';
            const aTag = `30311:${event.pubkey}:${dTag}`;

            const existing = this.settings.monitoredEvents || [];
            const isReplacing = existing.length > 0;

            // If no existing events, check for duplicate (add mode)
            if (!isReplacing && existing.some(e => e.aTag === aTag)) {
                this.showToast('Event already added', 'error');
                return;
            }

            // Encode as naddr
            const naddr = NostrTools.nip19.naddrEncode({
                identifier: dTag,
                pubkey: event.pubkey,
                kind: 30311,
                relays: [relays[0]]
            });

            // Clear all existing events when replacing, otherwise init the array
            this.settings.monitoredEvents = [{
                type: 'naddr',
                aTag: aTag,
                nevent: naddr,
                relays: [relays[0]],
                label: title || 'Unnamed Stream'
            }];

            this.save();
            this.renderEvents();
            Nostr.updateSettings(this.settings);
            this.showMonitoringChangedNotice();
        } finally {
            btn.disabled = false;
            // renderEvents() updates the button text based on current state;
            // only restore the searching text on error (when renderEvents wasn't called)
            if (btn.textContent === 'Searching...') {
                const hasEvents = (this.settings.monitoredEvents || []).length > 0;
                btn.textContent = hasEvents ? 'Replace with Latest Stream' : 'Add Latest Stream';
            }
        }
    },

    /**
     * Remove an event
     */
    removeEvent(key) {
        this.settings.monitoredEvents = (this.settings.monitoredEvents || []).filter(e => {
            if (e.type === 'naddr') return e.aTag !== key;
            return e.id !== key;
        });
        this.save();
        this.renderEvents();
        Nostr.updateSettings(this.settings);
    },

    // populateVoiceDropdown removed — voice selection moved to global TTS tab

    /**
     * Bind events for the TTS settings tab
     */
    bindTTSEvents() {
        // Engine change
        document.getElementById('tts-engine').addEventListener('change', (e) => {
            const engine = e.target.value;
            this.settings.globalSettings.tts.engine = engine;
            this.save();

            TTS.setEngine(engine);
            // Hide voice-changed notice when switching engines (no longer relevant)
            const voiceNotice = document.getElementById('tts-voice-changed-notice');
            if (voiceNotice) voiceNotice.classList.add('hidden');
            this.renderTTSSettings();
        });

        // Voice change
        document.getElementById('tts-global-voice').addEventListener('change', (e) => {
            const voiceId = e.target.value;
            this.settings.globalSettings.tts.voice = voiceId;
            this.save();

            // Show refresh notice for Piper voice changes
            if (TTS.engine === 'piper' && voiceId) {
                const notice = document.getElementById('tts-voice-changed-notice');
                const noticeText = document.getElementById('tts-voice-changed-text');
                if (notice && noticeText) {
                    noticeText.innerHTML = document.body.classList.contains('obs-mode')
                        ? 'TTS voice changed. <strong>Right-click your alert display source in OBS</strong> and select <strong>Properties → Refresh cache of current page</strong> for the new voice to take effect.'
                        : 'TTS voice changed. <strong>Refresh the page</strong> for the new voice to take effect.';
                    notice.classList.remove('hidden');
                }
            }
        });

        // Volume
        document.getElementById('tts-global-volume').addEventListener('input', (e) => {
            document.getElementById('tts-global-volume-display').textContent = e.target.value + '%';
            this.settings.globalSettings.tts.volume = parseInt(e.target.value);
            this.save();
        });

        // Rate (browser only)
        document.getElementById('tts-global-rate').addEventListener('input', (e) => {
            document.getElementById('tts-global-rate-display').textContent = e.target.value + 'x';
            this.settings.globalSettings.tts.rate = parseFloat(e.target.value);
            this.save();
        });

        // Pitch (browser only)
        document.getElementById('tts-global-pitch').addEventListener('input', (e) => {
            document.getElementById('tts-global-pitch-display').textContent = e.target.value;
            this.settings.globalSettings.tts.pitch = parseFloat(e.target.value);
            this.save();
        });

        // Max duration
        document.getElementById('tts-global-max-duration').addEventListener('change', (e) => {
            this.settings.globalSettings.tts.maxDuration = parseInt(e.target.value) || 10;
            this.save();
        });

        // Max characters
        document.getElementById('tts-global-max-characters').addEventListener('change', (e) => {
            this.settings.globalSettings.tts.maxCharacters = parseInt(e.target.value) || 0;
            this.save();
        });

        // Test button
        document.getElementById('tts-test-btn').addEventListener('click', () => {
            this.testTTS();
        });
    },

    /**
     * Render the TTS settings tab
     */
    renderTTSSettings() {
        const globalTts = this.settings.globalSettings?.tts || {};
        const engine = globalTts.engine || 'browser';

        // Engine dropdown
        document.getElementById('tts-engine').value = engine;

        // Engine description
        const descEl = document.getElementById('tts-engine-description');
        if (engine === 'piper') {
            descEl.textContent = 'High-quality neural TTS running locally in your browser via WebAssembly. Works with OBS audio capture.';
        } else {
            descEl.textContent = 'Uses your browser\'s built-in speech synthesis voices.';
        }

        // Show/hide browser-only settings (rate, pitch)
        document.getElementById('tts-browser-settings').style.display = engine === 'browser' ? '' : 'none';

        // Voice dropdown
        this.populateTTSVoiceDropdown(globalTts.voice || 'default');

        // Volume
        document.getElementById('tts-global-volume').value = globalTts.volume ?? 100;
        document.getElementById('tts-global-volume-display').textContent = (globalTts.volume ?? 100) + '%';

        // Rate & pitch
        document.getElementById('tts-global-rate').value = globalTts.rate ?? 1;
        document.getElementById('tts-global-rate-display').textContent = (globalTts.rate ?? 1) + 'x';
        document.getElementById('tts-global-pitch').value = globalTts.pitch ?? 1;
        document.getElementById('tts-global-pitch-display').textContent = globalTts.pitch ?? 1;

        // Max duration
        document.getElementById('tts-global-max-duration').value = globalTts.maxDuration ?? 10;

        // Max characters
        document.getElementById('tts-global-max-characters').value = globalTts.maxCharacters ?? 0;

        // Voice manager (Piper only)
        const managerEl = document.getElementById('tts-voice-manager');
        if (engine === 'piper') {
            managerEl.classList.remove('hidden');
            this.renderVoiceManager();
        } else {
            managerEl.classList.add('hidden');
        }
    },

    /**
     * Populate the global TTS voice dropdown.
     * For Piper: only shows downloaded voices.
     */
    async populateTTSVoiceDropdown(selectedVoice) {
        const select = document.getElementById('tts-global-voice');
        const hint = document.getElementById('tts-voice-hint');
        select.innerHTML = '';

        if (TTS.engine === 'piper') {
            const cachedVoices = await TTS.getStorageInfo();
            const cachedIds = new Set(cachedVoices.map(v => typeof v === 'string' ? v : v.id || v));
            const available = TTS.PIPER_VOICES.filter(v => cachedIds.has(v.id));

            if (available.length === 0) {
                select.innerHTML = '<option value="">No voices downloaded</option>';
                if (hint) hint.classList.remove('hidden');
            } else {
                select.innerHTML = '<option value="">Select a voice</option>';
                if (hint) hint.classList.add('hidden');
                for (const voice of available) {
                    const option = document.createElement('option');
                    option.value = voice.id;
                    option.textContent = `${voice.name} — ${voice.quality}`;
                    if (voice.id === selectedVoice) option.selected = true;
                    select.appendChild(option);
                }
            }
        } else {
            if (hint) hint.classList.add('hidden');
            select.innerHTML = '<option value="default">System Default</option>';
            const voices = TTS.getVoices();
            for (const voice of voices) {
                const option = document.createElement('option');
                option.value = voice.name;
                option.textContent = `${voice.name} (${voice.lang})`;
                if (voice.name === selectedVoice) option.selected = true;
                select.appendChild(option);
            }
        }
    },

    /**
     * Render the Piper voice manager section
     */
    async renderVoiceManager() {
        const listEl = document.getElementById('tts-voice-list');
        const storageEl = document.getElementById('tts-storage-info');
        listEl.innerHTML = '';

        const cachedVoices = await TTS.getStorageInfo();
        const cachedIds = new Set(
            cachedVoices.map(v => typeof v === 'string' ? v : v.id || v)
        );

        let cachedCount = 0;
        for (const voice of TTS.PIPER_VOICES) {
            const isCached = cachedIds.has(voice.id);
            if (isCached) cachedCount++;

            const item = document.createElement('div');
            item.className = 'tts-voice-item';
            item.innerHTML = `
                <div class="voice-info">
                    <span class="voice-name">${voice.name}</span>
                    <span class="voice-meta">${voice.quality} quality — ${voice.size}</span>
                </div>
                <div class="voice-actions">
                    ${isCached
                        ? `<span class="voice-status">Cached</span>
                           <button class="btn btn-small btn-danger tts-delete-voice" data-voice="${voice.id}">Delete</button>`
                        : `<button class="btn btn-small tts-download-voice" data-voice="${voice.id}">Download</button>`
                    }
                </div>
            `;
            listEl.appendChild(item);
        }

        storageEl.textContent = cachedCount > 0
            ? `${cachedCount} voice${cachedCount !== 1 ? 's' : ''} cached locally`
            : 'No voices downloaded yet';

        // Bind download/delete buttons
        listEl.querySelectorAll('.tts-download-voice').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const voiceId = e.target.dataset.voice;
                e.target.disabled = true;
                e.target.textContent = '0%';
                const success = await TTS.downloadVoice(voiceId, (pct) => {
                    e.target.textContent = pct + '%';
                });
                if (success) {
                    this.renderVoiceManager();
                    this.populateTTSVoiceDropdown(this.settings.globalSettings?.tts?.voice);
                } else {
                    e.target.textContent = 'Failed';
                    e.target.disabled = false;
                    this.showToast('Voice models are hosted externally and may be rate-limited — try again in a few minutes.', 'error', 6000);
                }
            });
        });

        listEl.querySelectorAll('.tts-delete-voice').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const voiceId = e.target.dataset.voice;
                await TTS.deleteVoice(voiceId);
                this.renderVoiceManager();
                this.populateTTSVoiceDropdown(this.settings.globalSettings?.tts?.voice);
            });
        });
    },

    /**
     * Render filter settings
     */
    renderFilter() {
        document.getElementById('filter-enabled').checked = this.settings.filter.enabled;
        document.getElementById('filter-action').value = this.settings.filter.action;
        document.getElementById('mute-tts-profanity').checked = this.settings.filter.muteTTSOnProfanity !== false;

        // Banned profiles settings
        document.getElementById('banned-profile-action').value = this.settings.filter.bannedProfileAction || 'block';
        document.getElementById('banned-profile-replacement-name').value = this.settings.filter.bannedProfileReplacementName || 'Blocked';
        document.getElementById('banned-profile-anonymize-settings').style.display =
            this.settings.filter.bannedProfileAction === 'anonymize' ? 'block' : 'none';

        this.renderBannedWords();
        this.renderBannedProfiles();
    },

    /**
     * Toggle accordion open/closed
     */
    toggleAccordion(name) {
        const accordion = document.getElementById(`${name}-accordion`);
        const toggle = document.getElementById(`${name}-toggle`);
        const isOpen = accordion.classList.toggle('open');

        toggle.querySelector('.accordion-text').textContent =
            isOpen ? `Hide ${name.replace('-', ' ')}` : `Show ${name.replace('-', ' ')}`;
    },

    /**
     * Render banned words
     */
    renderBannedWords() {
        const list = document.getElementById('banned-word-list');
        list.innerHTML = '';

        const words = this.settings.filter.bannedWords || [];
        if (words.length === 0) {
            list.innerHTML = '<span class="setting-description">No banned words added yet.</span>';
            return;
        }

        for (const word of words) {
            const tag = document.createElement('span');
            tag.className = 'banned-word-tag';
            // Security: Escape banned word to prevent XSS
            const safeWord = Sanitize.escape(word);
            tag.innerHTML = `${safeWord} <button data-word="${safeWord}">&times;</button>`;

            tag.querySelector('button').addEventListener('click', () => {
                this.removeBannedWord(word);
            });

            list.appendChild(tag);
        }
    },

    /**
     * Render banned profiles with display names
     */
    renderBannedProfiles() {
        const list = document.getElementById('banned-profile-list');
        list.innerHTML = '';

        const profiles = this.settings.filter.bannedProfiles || [];
        if (profiles.length === 0) {
            list.innerHTML = '<span class="setting-description">No banned profiles added yet.</span>';
            return;
        }

        // Render each profile - fetch names asynchronously
        for (const pubkey of profiles) {
            const tag = document.createElement('span');
            tag.className = 'banned-profile-tag';
            tag.dataset.pubkey = pubkey;

            // Initially show truncated pubkey
            const truncatedKey = pubkey.length > 16 ? pubkey.substring(0, 8) + '...' : pubkey;
            tag.innerHTML = `<span class="profile-name" title="Click to copy npub">${Sanitize.escape(truncatedKey)}</span> <button class="remove-btn">&times;</button>`;

            // Click on name to copy npub
            const nameEl = tag.querySelector('.profile-name');
            nameEl.addEventListener('click', () => {
                this.copyNpubToClipboard(pubkey, nameEl);
            });
            nameEl.style.cursor = 'pointer';

            // Remove button
            tag.querySelector('.remove-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                this.removeBannedProfile(pubkey);
            });

            list.appendChild(tag);

            // Fetch profile name asynchronously
            this.fetchBannedProfileName(pubkey, tag);
        }
    },

    /**
     * Fetch and display banned profile name
     */
    async fetchBannedProfileName(pubkey, tagElement) {
        try {
            const profile = await Profiles.get(pubkey, Nostr.getPool(), Nostr.getEnabledRelays());
            if (profile) {
                const displayName = Profiles.getDisplayName(profile);
                const nameEl = tagElement.querySelector('.profile-name');
                if (nameEl && displayName) {
                    nameEl.textContent = displayName;
                    nameEl.title = `Click to copy npub\n${pubkey}`;
                }
            }
        } catch (error) {
            // Keep the truncated pubkey if fetch fails
            console.warn('Failed to fetch banned profile:', error);
        }
    },

    /**
     * Copy npub to clipboard
     */
    async copyNpubToClipboard(hexPubkey, element) {
        try {
            let npub = hexPubkey;
            // Convert hex to npub if nostr-tools is available
            if (window.NostrTools && window.NostrTools.nip19 && /^[0-9a-f]{64}$/i.test(hexPubkey)) {
                npub = window.NostrTools.nip19.npubEncode(hexPubkey);
            }
            await navigator.clipboard.writeText(npub);

            // Show brief feedback
            if (element) {
                const originalText = element.textContent;
                element.textContent = 'Copied!';
                setTimeout(() => {
                    element.textContent = originalText;
                }, 1000);
            }
        } catch (error) {
            console.error('Failed to copy to clipboard:', error);
        }
    },

    /**
     * Add banned words (supports comma-separated list)
     */
    addBannedWord() {
        const input = document.getElementById('new-banned-word');
        const value = input.value.trim();

        if (!value) return;

        // Split by comma and add each word
        const words = value.split(',').map(w => w.trim().toLowerCase()).filter(w => w.length > 0);
        let added = 0;

        for (const word of words) {
            if (Filter.addBannedWord(word)) {
                added++;
            }
        }

        if (added > 0) {
            input.value = '';
            this.save();
            this.renderBannedWords();
        }
    },

    /**
     * Remove a banned word
     */
    removeBannedWord(word) {
        Filter.removeBannedWord(word);
        this.save();
        this.renderBannedWords();
    },

    /**
     * Add banned profiles (supports comma-separated list)
     */
    addBannedProfile() {
        const input = document.getElementById('new-banned-profile');
        const value = input.value.trim();

        if (!value) return;

        // Split by comma and add each pubkey
        const pubkeys = value.split(',').map(p => p.trim()).filter(p => p.length > 0);
        let added = 0;
        let failed = 0;

        for (const pubkey of pubkeys) {
            if (Filter.addBannedProfile(pubkey)) {
                added++;
            } else {
                failed++;
            }
        }

        if (added > 0) {
            input.value = '';
            this.save();
            this.renderBannedProfiles();
        }

        if (failed > 0 && added === 0) {
            this.showToast('Invalid pubkey format(s) or profile(s) already banned.', 'error');
        }
    },

    /**
     * Remove a banned profile
     */
    removeBannedProfile(pubkey) {
        Filter.removeBannedProfile(pubkey);
        this.save();
        this.renderBannedProfiles();
    },

    /**
     * Render queue settings
     */
    renderQueueSettings() {
        document.getElementById('min-zap-sats').value = this.settings.globalSettings.minimumZapSats;
        document.getElementById('queue-delay').value = this.settings.queue.delayBetweenAlerts;
        document.getElementById('queue-max-size').value = this.settings.queue.maxQueueSize;

        // Handle migration from old prioritizeHighValue to new sortMode
        let sortMode = this.settings.queue.sortMode;
        if (!sortMode && this.settings.queue.prioritizeHighValue !== undefined) {
            // Migrate old setting
            sortMode = this.settings.queue.prioritizeHighValue ? 'value' : 'fifo';
            this.settings.queue.sortMode = sortMode;
            delete this.settings.queue.prioritizeHighValue;
            this.save();
        }
        document.getElementById('queue-sort-mode').value = sortMode || 'fifo';

        this.updateQueueControlButtons();
        this.renderQueueList({ items: Queue.getItems(), length: Queue.length, isPaused: Queue.isPaused, isProcessing: Queue.isProcessing });

        // Render recent alerts history
        this.renderQueueHistory();
    },

    /**
     * Update queue control buttons based on current state.
     */
    updateQueueControlButtons() {
        const pauseBtn = document.getElementById('queue-pause-btn');
        const nextBtn = document.getElementById('queue-next-btn');
        const resumeBtn = document.getElementById('queue-resume-btn');
        const statusText = document.getElementById('queue-status-text');
        const queueCount = document.getElementById('queue-count');

        const isPaused = Queue.isPaused;
        const isProcessing = Queue.isProcessing;
        const length = Queue.length;

        if (isPaused) {
            pauseBtn.disabled = true;
            nextBtn.disabled = length === 0 || isProcessing;
            resumeBtn.disabled = false;
            statusText.textContent = 'Paused';
            statusText.className = 'paused';
        } else {
            pauseBtn.disabled = false;
            nextBtn.disabled = true;
            resumeBtn.disabled = true;
            statusText.textContent = isProcessing ? 'Processing' : 'Running';
            statusText.className = 'running';
        }

        queueCount.textContent = length;
    },

    /**
     * Render the queue list display
     */
    renderQueueList(data) {
        const container = document.getElementById('queue-list');
        const items = data.items || [];

        if (items.length === 0) {
            container.innerHTML = '<p class="queue-empty">No zaps in queue</p>';
            return;
        }

        let html = '';
        items.forEach((item, index) => {
            const senderName = this.getQueueItemSenderName(item);
            const amount = Utils.formatSats(item.amountSats);
            const message = item.filteredMessage || item.message || '';

            const pubkey = item.senderProfile?.pubkey;
            const senderHtml = (pubkey && !pubkey.startsWith('test-'))
                ? `<a href="https://primal.net/p/${NostrTools.nip19.npubEncode(pubkey)}" target="_blank" class="queue-item-sender queue-sender-link">${Utils.escapeHtml(senderName)}</a>`
                : `<div class="queue-item-sender">${Utils.escapeHtml(senderName)}</div>`;

            html += `
                <div class="queue-item">
                    <span class="queue-item-amount">${amount} sats</span>
                    <div class="queue-item-details">
                        ${senderHtml}
                        <div class="queue-item-message">${Utils.escapeHtml(message)}</div>
                    </div>
                    <span class="queue-item-position">#${index + 1}</span>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    /**
     * Get sender name for queue item display
     */
    getQueueItemSenderName(item) {
        if (item.filteredSenderName) {
            return item.filteredSenderName;
        }
        if (item.senderProfile) {
            return Profiles.getDisplayName(item.senderProfile);
        }
        return 'Anonymous';
    },

    /**
     * Render the recent alerts history list.
     */
    renderQueueHistory() {
        const container = document.getElementById('queue-history-list');
        if (!container) return;

        const alerts = Alerts.recentAlerts || [];
        if (alerts.length === 0) {
            container.innerHTML = '<p class="queue-empty">No alerts displayed yet</p>';
            return;
        }

        const now = Math.floor(Date.now() / 1000);
        let html = '';
        alerts.forEach(alert => {
            const name = alert.senderName || 'Anonymous';
            const amount = Utils.formatSats(alert.amountSats);
            const ago = this.formatTimeAgo(now - alert.timestamp);

            const pubkey = alert.senderPubkey;
            const senderHtml = (pubkey && !pubkey.startsWith('test-'))
                ? `<a href="https://primal.net/p/${NostrTools.nip19.npubEncode(pubkey)}" target="_blank" class="queue-item-sender queue-sender-link">${Utils.escapeHtml(name)}</a>`
                : `<div class="queue-item-sender">${Utils.escapeHtml(name)}</div>`;

            html += `
                <div class="queue-item queue-history-item">
                    <span class="queue-item-amount">${amount} sats</span>
                    <div class="queue-item-details">
                        ${senderHtml}
                        <div class="queue-item-message">${Utils.escapeHtml(alert.message || '')}</div>
                    </div>
                    <span class="queue-item-time">${ago}</span>
                </div>
            `;
        });

        container.innerHTML = html;
    },

    /**
     * Format seconds ago into human-readable string
     */
    formatTimeAgo(seconds) {
        if (seconds < 60) return 'just now';
        if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
        if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
        return `${Math.floor(seconds / 86400)}d ago`;
    },

    /**
     * Render global settings
     */
    renderGlobalSettings() {
        const color = this.settings.globalSettings.chromaKeyColor;
        const transparent = this.settings.globalSettings.transparentBackground;
        document.getElementById('chroma-color').value = color;
        document.getElementById('transparent-bg').checked = !!transparent;
        document.getElementById('chroma-color').disabled = !!transparent;
        this.applyBackground();
    },

    /**
     * Render currency settings tab
     */
    renderCurrencySettings() {
        const currency = this.settings.currency || {};
        const displayCurrency = currency.displayCurrency || 'sats';
        const isFiat = displayCurrency !== 'sats';

        document.getElementById('currency-display').value = displayCurrency;
        document.getElementById('currency-fiat-settings').classList.toggle('hidden', !isFiat);
        document.getElementById('currency-sats-settings').classList.toggle('hidden', isFiat);
        document.getElementById('currency-quick-sats').value = (currency.quickAmountsSats || []).join(', ');
        document.getElementById('currency-quick-fiat').value = (currency.quickAmountsFiat || []).join(', ');
        document.getElementById('currency-fiat-tolerance').value = currency.fiatTolerance || 5;

        if (isFiat) {
            ExchangeRate.getRate(displayCurrency).then(rate => {
                const el = document.getElementById('currency-rate-display');
                if (rate) {
                    const btcPrice = Math.round(100_000_000 / rate);
                    el.textContent = `1 BTC ≈ ${Utils.formatFiat(btcPrice, displayCurrency)} (1 ${displayCurrency} ≈ ${Math.round(rate)} sats) — refreshes every 15 min`;
                } else {
                    el.textContent = 'Unable to fetch exchange rate. Will retry automatically.';
                }
            });
        }

        this.updateCurrencyLabels();
    },

    /**
     * Update all .currency-unit spans to show the current currency code.
     */
    updateCurrencyLabels() {
        const currency = this.settings.currency?.displayCurrency || 'sats';
        document.querySelectorAll('.currency-unit').forEach(el => {
            // Preserve original casing: if the element had uppercase first letter, keep it
            const wasUpper = el.textContent.charAt(0) === el.textContent.charAt(0).toUpperCase()
                          && el.textContent.charAt(0) !== el.textContent.charAt(0).toLowerCase();
            const label = currency === 'sats' ? 'sats' : currency;
            el.textContent = wasUpper ? label.charAt(0).toUpperCase() + label.slice(1) : label.toLowerCase();
        });
    },

    /**
     * Apply background color based on transparent setting
     */
    applyBackground() {
        const transparent = this.settings.globalSettings.transparentBackground;
        const color = transparent ? 'transparent' : this.settings.globalSettings.chromaKeyColor;
        document.body.style.backgroundColor = color;
        document.documentElement.style.setProperty('--chroma-key', color);
    },

    /**
     * Render test settings
     */
    renderTestSettings() {
        document.getElementById('listen-all-zaps').checked = this.settings.testMode.listenToAllZaps;
        document.getElementById('test-mode-indicator').classList.toggle('hidden', !this.settings.testMode.listenToAllZaps);
    },


    /**
     * Handle auction start button
     */
    handleAuctionStart() {
        const duration = this.settings.widgets?.auction?.defaultDuration || 120;
        const mode = this.settings.widgets?.auction?.mode || 'cumulative';
        Auction.start(duration, mode);
    },

    /**
     * Handle auction end button (manual early end)
     */
    handleAuctionEnd() {
        Auction.end();
    },

    /**
     * Handle auction reset button
     */
    handleAuctionReset() {
        Auction.reset();
    },

    /**
     * Render auction state in the settings panel
     */
    renderAuctionState() {
        const state = Auction.getState();
        const status = state.status;

        const startBtn = document.getElementById('auction-start-btn');
        const endBtn = document.getElementById('auction-end-btn');
        const resetBtn = document.getElementById('auction-reset-btn');
        const statusText = document.getElementById('auction-status-text');

        if (startBtn) startBtn.classList.toggle('hidden', status === 'running');
        if (endBtn) endBtn.classList.toggle('hidden', status !== 'running');
        if (resetBtn) resetBtn.classList.toggle('hidden', status === 'idle');

        if (statusText) {
            if (status === 'running') {
                const remaining = Math.max(0, state.endTime - Math.floor(Date.now() / 1000));
                const mins = Math.floor(remaining / 60);
                const secs = remaining % 60;
                statusText.textContent = `Auction running`;
                statusText.style.color = '#FF4444';
            } else if (status === 'ended') {
                statusText.textContent = 'Auction ended';
                statusText.style.color = '#FFD700';
            } else {
                statusText.textContent = 'No active auction';
                statusText.style.color = '';
            }
        }
    },

    /**
     * Render widget links page
     */
    renderWidgetLinks() {
        const container = document.getElementById('widget-links-list');
        if (!container) return;

        const widgets = [
            { type: 'topzap', name: 'Top Zap', desc: 'Shows the single biggest zap this stream' },
            { type: 'topzapper', name: 'Top Zapper', desc: 'Shows the top cumulative zapper this stream' },
            { type: 'leaderboard', name: 'Leaderboard', desc: 'Ranked list of top zappers by cumulative sats' },
            { type: 'allzappers', name: 'All Zappers', desc: 'Every unique person who zapped this stream' },
            { type: 'counter', name: 'Counter', desc: 'Running total of sats received this stream' },
            { type: 'ticker', name: 'Ticker', desc: 'Scrolling ticker of recent zaps' },
            { type: 'target', name: 'Zap Target', desc: 'Progress bar toward a sat goal' },
            { type: 'auction', name: 'Zap Auction', desc: 'Timed zap competition with leaderboard' },
            { type: 'poll', name: 'Zap Poll', desc: 'Vote with sats - real-time bar chart poll' },
            { type: 'takeover', name: 'Screen Takeover', desc: 'Full-screen effects for big zaps and hype' },
            { type: 'hypemeter', name: 'Hype Meter', desc: 'Cumulative progress bar that triggers effects' }
        ];

        const baseUrl = new URL('./', window.location.href).href;

        container.innerHTML = widgets.map(w => {
            const url = `${baseUrl}widget?type=${w.type}`;
            return `
                <div class="widget-link-card">
                    <h4>${Utils.escapeHtml(w.name)}</h4>
                    <p>${Utils.escapeHtml(w.desc)}</p>
                    <div class="widget-link-actions">
                        <button class="btn btn-small widget-open-btn" data-url="${Utils.escapeHtml(url)}">Open Widget</button>
                        <button class="btn btn-small btn-secondary widget-copy-btn" data-url="${Utils.escapeHtml(url)}">Copy URL</button>
                    </div>
                </div>
            `;
        }).join('');

        // Attach event listeners
        container.querySelectorAll('.widget-open-btn').forEach(btn => {
            btn.addEventListener('click', () => App.openWidget(btn.dataset.url));
        });
        container.querySelectorAll('.widget-copy-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                navigator.clipboard.writeText(btn.dataset.url).then(() => {
                    btn.textContent = 'Copied!';
                    setTimeout(() => btn.textContent = 'Copy URL', 2000);
                });
            });
        });
    },

    /**
     * Populate Open/Copy URL buttons on each widget settings tab
     */
    renderWidgetTabActions() {
        const baseUrl = new URL('./', window.location.href).href;
        document.querySelectorAll('.widget-tab-actions').forEach(container => {
            const type = container.dataset.widgetType;
            if (!type) return;
            const url = `${baseUrl}widget?type=${type}`;
            container.innerHTML = `
                <button class="btn btn-small widget-open-btn" data-url="${url}">Open Widget</button>
                <button class="btn btn-small btn-secondary widget-copy-btn" data-url="${url}">Copy URL</button>
            `;
        });

        // Bind events (use delegation on parent)
        document.querySelectorAll('.widget-open-btn').forEach(btn => {
            btn.addEventListener('click', () => App.openWidget(btn.dataset.url));
        });
        document.querySelectorAll('.widget-copy-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                navigator.clipboard.writeText(btn.dataset.url).then(() => {
                    btn.textContent = 'Copied!';
                    setTimeout(() => btn.textContent = 'Copy URL', 2000);
                });
            });
        });
    },

    /**
     * Bind copy-URL buttons in the guide panel (left side)
     */
    bindGuideCopyButtons() {
        const baseUrl = new URL('./', window.location.href).href;
        document.querySelectorAll('.guide-copy-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const url = `${baseUrl}widget?type=${btn.dataset.widget}`;
                navigator.clipboard.writeText(url).then(() => {
                    btn.textContent = 'Copied!';
                    btn.classList.add('copied');
                    setTimeout(() => {
                        btn.textContent = 'Copy';
                        btn.classList.remove('copied');
                    }, 1500);
                });
            });
        });
    },

    /**
     * Generic helper to bind widget settings inputs to the settings object
     */
    bindWidgetSettings(widgetName, fields) {
        if (!this.settings.widgets) this.settings.widgets = {};
        if (!this.settings.widgets[widgetName]) this.settings.widgets[widgetName] = {};

        for (const field of fields) {
            const el = document.getElementById(field.id);
            if (!el) continue;

            const event = field.type === 'checkbox' ? 'change' : 'change';
            el.addEventListener(event, (e) => {
                let value;
                if (field.type === 'checkbox') {
                    value = e.target.checked;
                } else if (field.type === 'number') {
                    value = parseFloat(e.target.value) || 0;
                } else {
                    value = e.target.value;
                }

                // Support nested keys like 'style.fontFamily'
                const keys = field.key.split('.');
                let target = this.settings.widgets[widgetName];
                for (let i = 0; i < keys.length - 1; i++) {
                    if (!target[keys[i]]) target[keys[i]] = {};
                    target = target[keys[i]];
                }
                target[keys[keys.length - 1]] = value;
                this.save();

                if (field.onChange) field.onChange(value);
            });
        }
    },

    /**
     * Generic helper to populate widget settings inputs from settings object
     */
    populateWidgetSettings(widgetName, fields) {
        const ws = this.settings.widgets?.[widgetName] || {};

        for (const field of fields) {
            const el = document.getElementById(field.id);
            if (!el) continue;

            // Resolve nested keys
            const keys = field.key.split('.');
            let value = ws;
            for (const k of keys) {
                value = value?.[k];
            }

            if (field.type === 'checkbox') {
                el.checked = !!value;
                if (field.onChange) field.onChange(!!value);
            } else if (value !== undefined && value !== null) {
                el.value = value;
            }
        }
    },

    /**
     * Bind background box settings for a widget
     * @param {string} prefix - Element ID prefix (e.g., 'counter', 'ticker')
     * @param {string} widgetName - Widget name in settings (e.g., 'counter', 'ticker')
     */
    bindBackgroundBoxSettings(prefix, widgetName) {
        const enabledEl = document.getElementById(`${prefix}-bgbox-enabled`);
        const settingsEl = document.getElementById(`${prefix}-bgbox-settings`);
        const sizeModeEl = document.getElementById(`${prefix}-bgbox-size-mode`);
        const fixedSizeEl = document.getElementById(`${prefix}-bgbox-fixed-size`);
        const widthEl = document.getElementById(`${prefix}-bgbox-width`);
        const heightEl = document.getElementById(`${prefix}-bgbox-height`);
        const paddingEl = document.getElementById(`${prefix}-bgbox-padding`);
        const bgColorEl = document.getElementById(`${prefix}-bgbox-bg-color`);
        const bgTransparentEl = document.getElementById(`${prefix}-bgbox-bg-transparent`);
        const bgImageUrlEl = document.getElementById(`${prefix}-bgbox-bg-image-url`);
        const uploadBtn = document.getElementById(`${prefix}-bgbox-upload-btn`);
        const uploadEl = document.getElementById(`${prefix}-bgbox-upload`);
        const previewEl = document.getElementById(`${prefix}-bgbox-image-preview`);
        const clearImageBtn = document.getElementById(`${prefix}-bgbox-clear-image`);
        const borderEnabledEl = document.getElementById(`${prefix}-bgbox-border-enabled`);
        const borderSettingsEl = document.getElementById(`${prefix}-bgbox-border-settings`);
        const borderWidthEl = document.getElementById(`${prefix}-bgbox-border-width`);
        const borderStyleEl = document.getElementById(`${prefix}-bgbox-border-style`);
        const borderColorEl = document.getElementById(`${prefix}-bgbox-border-color`);
        const borderTransparentEl = document.getElementById(`${prefix}-bgbox-border-transparent`);
        const borderRadiusEl = document.getElementById(`${prefix}-bgbox-border-radius`);

        const getSettings = () => {
            if (!this.settings.widgets[widgetName]) this.settings.widgets[widgetName] = {};
            if (!this.settings.widgets[widgetName].backgroundBox) {
                this.settings.widgets[widgetName].backgroundBox = {};
            }
            return this.settings.widgets[widgetName].backgroundBox;
        };

        const updateVisibility = () => {
            const enabled = enabledEl?.checked;
            if (settingsEl) settingsEl.style.display = enabled ? '' : 'none';

            const sizeMode = sizeModeEl?.value;
            if (fixedSizeEl) fixedSizeEl.style.display = sizeMode === 'fixed' ? '' : 'none';

            const borderEnabled = borderEnabledEl?.checked;
            if (borderSettingsEl) borderSettingsEl.style.display = borderEnabled ? '' : 'none';
        };

        // Enable checkbox
        enabledEl?.addEventListener('change', () => {
            getSettings().enabled = enabledEl.checked;
            this.save();
            updateVisibility();
        });

        // Size mode
        sizeModeEl?.addEventListener('change', () => {
            getSettings().sizeMode = sizeModeEl.value;
            this.save();
            updateVisibility();
        });

        // Fixed dimensions
        widthEl?.addEventListener('change', () => {
            getSettings().fixedWidth = parseInt(widthEl.value) || 400;
            this.save();
        });
        heightEl?.addEventListener('change', () => {
            getSettings().fixedHeight = parseInt(heightEl.value) || 200;
            this.save();
        });

        // Padding
        paddingEl?.addEventListener('change', () => {
            getSettings().padding = parseInt(paddingEl.value) || 0;
            this.save();
        });

        // Background color
        bgColorEl?.addEventListener('change', () => {
            if (!bgTransparentEl?.checked) {
                getSettings().backgroundColor = bgColorEl.value;
                this.save();
            }
        });
        bgTransparentEl?.addEventListener('change', () => {
            getSettings().backgroundColor = bgTransparentEl.checked ? 'transparent' : bgColorEl.value;
            this.save();
        });

        // Background image URL
        bgImageUrlEl?.addEventListener('change', () => {
            getSettings().backgroundImageUrl = bgImageUrlEl.value;
            getSettings().backgroundImage = null;
            this.save();
            this.updateBgBoxImagePreview(prefix, widgetName);
        });

        // Upload button
        uploadBtn?.addEventListener('click', () => uploadEl?.click());
        uploadEl?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            if (file) {
                try {
                    const key = MediaStore.makeKey(`bgbox-${widgetName}`, 'bgimage');
                    await MediaStore.store(key, file, { name: file.name, type: file.type, size: file.size });
                    const oldKey = getSettings().backgroundImage;
                    if (MediaStore.isMediaKey(oldKey) && oldKey !== key) MediaStore.remove(oldKey);
                    getSettings().backgroundImage = key;
                    getSettings().backgroundImageUrl = '';
                    this.save();
                    this.updateBgBoxImagePreview(prefix, widgetName);
                } catch (err) {
                    console.error('Failed to store background image:', err);
                    this.showToast('Failed to upload image — storage error', 'error');
                }
            }
        });

        // Clear image
        clearImageBtn?.addEventListener('click', () => {
            const oldKey = getSettings().backgroundImage;
            if (MediaStore.isMediaKey(oldKey)) MediaStore.remove(oldKey);
            getSettings().backgroundImage = null;
            getSettings().backgroundImageUrl = '';
            if (bgImageUrlEl) bgImageUrlEl.value = '';
            this.save();
            this.updateBgBoxImagePreview(prefix, widgetName);
        });

        // Border enabled
        borderEnabledEl?.addEventListener('change', () => {
            getSettings().borderEnabled = borderEnabledEl.checked;
            this.save();
            updateVisibility();
        });

        // Border width
        borderWidthEl?.addEventListener('change', () => {
            getSettings().borderWidth = parseInt(borderWidthEl.value) || 2;
            this.save();
        });

        // Border style
        borderStyleEl?.addEventListener('change', () => {
            getSettings().borderStyle = borderStyleEl.value;
            this.save();
        });

        // Border color
        borderColorEl?.addEventListener('change', () => {
            if (!borderTransparentEl?.checked) {
                getSettings().borderColor = borderColorEl.value;
                this.save();
            }
        });
        borderTransparentEl?.addEventListener('change', () => {
            getSettings().borderColor = borderTransparentEl.checked ? 'transparent' : borderColorEl.value;
            this.save();
        });

        // Border radius
        borderRadiusEl?.addEventListener('change', () => {
            getSettings().borderRadius = parseInt(borderRadiusEl.value) || 0;
            this.save();
        });
    },

    /**
     * Populate background box settings for a widget
     */
    populateBackgroundBoxSettings(prefix, widgetName) {
        const bgBox = this.settings.widgets?.[widgetName]?.backgroundBox || {};

        const enabledEl = document.getElementById(`${prefix}-bgbox-enabled`);
        const settingsEl = document.getElementById(`${prefix}-bgbox-settings`);
        const sizeModeEl = document.getElementById(`${prefix}-bgbox-size-mode`);
        const fixedSizeEl = document.getElementById(`${prefix}-bgbox-fixed-size`);
        const widthEl = document.getElementById(`${prefix}-bgbox-width`);
        const heightEl = document.getElementById(`${prefix}-bgbox-height`);
        const paddingEl = document.getElementById(`${prefix}-bgbox-padding`);
        const bgColorEl = document.getElementById(`${prefix}-bgbox-bg-color`);
        const bgTransparentEl = document.getElementById(`${prefix}-bgbox-bg-transparent`);
        const bgImageUrlEl = document.getElementById(`${prefix}-bgbox-bg-image-url`);
        const borderEnabledEl = document.getElementById(`${prefix}-bgbox-border-enabled`);
        const borderSettingsEl = document.getElementById(`${prefix}-bgbox-border-settings`);
        const borderWidthEl = document.getElementById(`${prefix}-bgbox-border-width`);
        const borderStyleEl = document.getElementById(`${prefix}-bgbox-border-style`);
        const borderColorEl = document.getElementById(`${prefix}-bgbox-border-color`);
        const borderTransparentEl = document.getElementById(`${prefix}-bgbox-border-transparent`);
        const borderRadiusEl = document.getElementById(`${prefix}-bgbox-border-radius`);

        // Populate values
        if (enabledEl) enabledEl.checked = !!bgBox.enabled;
        if (sizeModeEl) sizeModeEl.value = bgBox.sizeMode || 'auto';
        if (widthEl) widthEl.value = bgBox.fixedWidth || 400;
        if (heightEl) heightEl.value = bgBox.fixedHeight || 200;
        if (paddingEl) paddingEl.value = bgBox.padding ?? 20;

        const bgColor = bgBox.backgroundColor || '#000000';
        if (bgTransparentEl) bgTransparentEl.checked = bgColor === 'transparent';
        if (bgColorEl) bgColorEl.value = bgColor === 'transparent' ? '#000000' : bgColor;

        if (bgImageUrlEl) bgImageUrlEl.value = bgBox.backgroundImageUrl || '';

        if (borderEnabledEl) borderEnabledEl.checked = !!bgBox.borderEnabled;
        if (borderWidthEl) borderWidthEl.value = bgBox.borderWidth || 2;
        if (borderStyleEl) borderStyleEl.value = bgBox.borderStyle || 'solid';

        const borderColor = bgBox.borderColor || '#FFFFFF';
        if (borderTransparentEl) borderTransparentEl.checked = borderColor === 'transparent';
        if (borderColorEl) borderColorEl.value = borderColor === 'transparent' ? '#FFFFFF' : borderColor;

        if (borderRadiusEl) borderRadiusEl.value = bgBox.borderRadius ?? 8;

        // Update visibility
        const enabled = enabledEl?.checked;
        if (settingsEl) settingsEl.style.display = enabled ? '' : 'none';

        const sizeMode = sizeModeEl?.value;
        if (fixedSizeEl) fixedSizeEl.style.display = sizeMode === 'fixed' ? '' : 'none';

        const borderEnabled = borderEnabledEl?.checked;
        if (borderSettingsEl) borderSettingsEl.style.display = borderEnabled ? '' : 'none';

        // Update image preview
        this.updateBgBoxImagePreview(prefix, widgetName);
    },

    /**
     * Update background box image preview
     */
    async updateBgBoxImagePreview(prefix, widgetName) {
        const bgBox = this.settings.widgets?.[widgetName]?.backgroundBox || {};
        const previewEl = document.getElementById(`${prefix}-bgbox-image-preview`);
        const imgEl = previewEl?.querySelector('img');

        const rawSrc = bgBox.backgroundImage || bgBox.backgroundImageUrl;
        if (rawSrc && previewEl && imgEl) {
            const resolved = await MediaStore.resolve(rawSrc);
            if (resolved) {
                imgEl.src = resolved;
                previewEl.style.display = '';
            } else {
                previewEl.style.display = 'none';
            }
        } else if (previewEl) {
            previewEl.style.display = 'none';
        }
    },

    /**
     * Render the all zappers tier configuration display
     */
    renderAllZappersTiers() {
        const container = document.getElementById('allzappers-tiers-list');
        if (!container) return;

        const tiers = this.settings.widgets?.allZappers?.tiers || [];
        if (tiers.length === 0) {
            container.innerHTML = '<p class="queue-empty">No tiers configured</p>';
            return;
        }

        let html = '';
        tiers.forEach((tier, i) => {
            const maxLabel = tier.maxSats === Infinity || tier.maxSats === 'Infinity' ? '∞' : Utils.formatSats(tier.maxSats);
            html += `
                <div class="tier-preview-row" style="display:flex;align-items:center;gap:12px;padding:8px;margin-bottom:4px;background:var(--bg-tertiary);border-radius:6px">
                    <span style="color:${tier.color || '#fff'};font-size:${tier.fontSize || 14}px;font-weight:${tier.fontWeight || 'normal'};${tier.glow ? 'text-shadow:0 0 8px ' + tier.color : ''}">Sample Name</span>
                    <span style="color:var(--text-secondary);font-size:12px;margin-left:auto">${Utils.formatSats(tier.minSats)} – ${maxLabel} sats</span>
                    <button class="btn btn-small az-tier-edit" data-index="${i}" style="padding:2px 8px;font-size:11px">Edit</button>
                    <button class="btn btn-small az-tier-delete" data-index="${i}" style="padding:2px 8px;font-size:11px;color:#ff6b6b">Delete</button>
                </div>
            `;
        });

        container.innerHTML = html;

        container.querySelectorAll('.az-tier-edit').forEach(btn => {
            btn.addEventListener('click', () => this.editAllZappersTier(parseInt(btn.dataset.index)));
        });
        container.querySelectorAll('.az-tier-delete').forEach(btn => {
            btn.addEventListener('click', () => this.deleteAllZappersTier(parseInt(btn.dataset.index)));
        });
    },

    /**
     * Open the AZ tier modal to add a new tier
     */
    addAllZappersTier() {
        this.editingAzTierIndex = -1;
        document.getElementById('az-tier-modal-title').textContent = 'Add Amount Tier';
        document.getElementById('az-tier-min-sats').value = 0;
        document.getElementById('az-tier-max-sats').value = '';
        document.getElementById('az-tier-color').value = '#FFFFFF';
        document.getElementById('az-tier-font-size').value = 14;
        document.getElementById('az-tier-font-weight').value = 'normal';
        document.getElementById('az-tier-glow').checked = false;
        this.updateAzTierPreview();
        this.azTierModal.classList.remove('hidden');
    },

    /**
     * Open the AZ tier modal to edit an existing tier
     */
    editAllZappersTier(index) {
        const tiers = this.settings.widgets?.allZappers?.tiers || [];
        const tier = tiers[index];
        if (!tier) return;

        this.editingAzTierIndex = index;
        document.getElementById('az-tier-modal-title').textContent = 'Edit Amount Tier';
        document.getElementById('az-tier-min-sats').value = tier.minSats || 0;
        const maxVal = (tier.maxSats === Infinity || tier.maxSats === 'Infinity') ? '' : tier.maxSats;
        document.getElementById('az-tier-max-sats').value = maxVal;
        document.getElementById('az-tier-color').value = tier.color || '#FFFFFF';
        document.getElementById('az-tier-font-size').value = tier.fontSize || 14;
        document.getElementById('az-tier-font-weight').value = tier.fontWeight || 'normal';
        document.getElementById('az-tier-glow').checked = !!tier.glow;
        this.updateAzTierPreview();
        this.azTierModal.classList.remove('hidden');
    },

    /**
     * Save the AZ tier from modal fields
     */
    saveAzTier() {
        const minSats = parseInt(document.getElementById('az-tier-min-sats').value) || 0;
        const maxRaw = document.getElementById('az-tier-max-sats').value.trim();
        const maxSats = (maxRaw === '' || maxRaw.toLowerCase() === 'infinity') ? Infinity : (parseInt(maxRaw) || 0);
        const color = document.getElementById('az-tier-color').value;
        const fontSize = parseInt(document.getElementById('az-tier-font-size').value) || 14;
        const fontWeight = document.getElementById('az-tier-font-weight').value;
        const glow = document.getElementById('az-tier-glow').checked;

        const tier = { minSats, maxSats, color, fontSize, fontWeight, glow };

        if (!this.settings.widgets) this.settings.widgets = {};
        if (!this.settings.widgets.allZappers) this.settings.widgets.allZappers = {};
        if (!this.settings.widgets.allZappers.tiers) this.settings.widgets.allZappers.tiers = [];

        const tiers = this.settings.widgets.allZappers.tiers;

        if (this.editingAzTierIndex >= 0 && this.editingAzTierIndex < tiers.length) {
            tiers[this.editingAzTierIndex] = tier;
        } else {
            tiers.push(tier);
        }

        // Sort by minSats ascending
        tiers.sort((a, b) => a.minSats - b.minSats);

        Storage.save(this.settings);
        this.renderAllZappersTiers();
        this.closeAzTierModal();
    },

    /**
     * Delete an AZ tier by index
     */
    deleteAllZappersTier(index) {
        const tiers = this.settings.widgets?.allZappers?.tiers || [];
        if (index < 0 || index >= tiers.length) return;
        const tierLabel = `${Utils.formatSats(tiers[index].minSats)}–${tiers[index].maxSats === Infinity ? '∞' : Utils.formatSats(tiers[index].maxSats)} sats`;
        this.showConfirm('Delete Tier', `Delete tier ${tierLabel}?`, () => {
            tiers.splice(index, 1);
            Storage.save(this.settings);
            this.renderAllZappersTiers();
        });
    },

    /**
     * Close the AZ tier modal
     */
    closeAzTierModal() {
        this.azTierModal.classList.add('hidden');
        this.editingAzTierIndex = null;
    },

    /**
     * Update the live preview in the AZ tier modal
     */
    updateAzTierPreview() {
        const preview = document.getElementById('az-tier-preview');
        if (!preview) return;
        const color = document.getElementById('az-tier-color').value;
        const fontSize = document.getElementById('az-tier-font-size').value;
        const fontWeight = document.getElementById('az-tier-font-weight').value;
        const glow = document.getElementById('az-tier-glow').checked;

        preview.style.color = color;
        preview.style.fontSize = fontSize + 'px';
        preview.style.fontWeight = fontWeight;
        preview.style.textShadow = glow ? `0 0 8px ${color}` : 'none';
    },

    /**
     * Update connection status display
     */
    updateConnectionStatus(status) {
        document.querySelectorAll('.relay-item .status-indicator').forEach(indicator => {
            const relayUrl = indicator.parentElement.querySelector('[data-relay]').dataset.relay;
            const relayStatus = status[relayUrl] || 'disconnected';
            indicator.className = `status-indicator ${relayStatus}`;
        });
    },

    /**
     * Send test alert
     */
    sendTestAlert(overrideAmount = null) {
        const amount = overrideAmount || parseInt(document.getElementById('test-amount').value) || 1000;
        const sender = document.getElementById('test-sender').value || 'TestUser';
        const message = document.getElementById('test-message').value || '';

        Alerts.sendTestAlert(amount, sender, message);
    },

    // Random data pools for rapid fire
    testNames: [
        'Alice', 'Bob', 'Charlie', 'Diana', 'Eve', 'Frank',
        'Grace', 'Hal', 'Iris', 'Jack', 'Karen', 'Leo',
        'Mia', 'Nick', 'Olivia', 'Pete', 'Quinn', 'Rose',
        'Sam', 'Tina', 'Uma', 'Vince', 'Wendy', 'Xander',
        'Yuki', 'Zoe', 'Satoshi', '5t34k',
    ],

    testMessages: [
        'Great stream!',
        'Love the content!',
        'Keep it up!',
        'First time catching you live!',
        'Zapping from the future!',
        'Testing 1 2 3',
        'Hello from the test dimension',
        'Last night I got abducted by aliens.',
        'LETS GOOOOO',
        'Amazing work as always',
        'You rock!',
        'Best streamer ever',
        'Take my sats!',
        '',
        'I love using zap alerts',
        'These alerts make me want to zap even more',
        'Take my sats',
        'Zippity zappity zap',
        'Please add more widgets, I love them',
        'I love the glitch screen takeover effect.'
    ],

    rapidFireInterval: null,
    rapidFireCount: 0,
    rapidFireTotal: 0,

    /**
     * Start rapid fire test mode
     */
    startRapidFire() {
        if (this.rapidFireInterval) return;

        const count = parseInt(document.getElementById('test-rapid-count').value) || 10;
        const interval = parseInt(document.getElementById('test-rapid-interval').value) || 500;
        const minSats = parseInt(document.getElementById('test-rapid-min').value) || 100;
        const maxSats = parseInt(document.getElementById('test-rapid-max').value) || 10000;
        const randomNames = document.getElementById('test-rapid-random-names').checked;
        const randomMessages = document.getElementById('test-rapid-random-messages').checked;

        this.rapidFireCount = 0;
        this.rapidFireTotal = count;

        document.getElementById('test-rapid-start').disabled = true;
        document.getElementById('test-rapid-stop').disabled = false;

        const progressEl = document.getElementById('test-rapid-progress');
        progressEl.classList.add('active');

        const sendOne = () => {
            if (this.rapidFireCount >= this.rapidFireTotal) {
                this.stopRapidFire();
                return;
            }

            const amount = Math.floor(Math.random() * (maxSats - minSats + 1)) + minSats;
            const sender = randomNames
                ? this.testNames[Math.floor(Math.random() * this.testNames.length)]
                : (document.getElementById('test-sender').value || 'TestUser');
            const message = randomMessages
                ? this.testMessages[Math.floor(Math.random() * this.testMessages.length)]
                : (document.getElementById('test-message').value || '');

            Alerts.sendTestAlert(amount, sender, message);
            this.rapidFireCount++;
            progressEl.textContent = `${this.rapidFireCount} / ${this.rapidFireTotal}`;
        };

        // Send first one immediately
        sendOne();
        progressEl.textContent = `${this.rapidFireCount} / ${this.rapidFireTotal}`;

        // Then continue at interval
        this.rapidFireInterval = setInterval(sendOne, interval);
    },

    /**
     * Stop rapid fire test mode
     */
    stopRapidFire() {
        if (this.rapidFireInterval) {
            clearInterval(this.rapidFireInterval);
            this.rapidFireInterval = null;
        }

        document.getElementById('test-rapid-start').disabled = false;
        document.getElementById('test-rapid-stop').disabled = true;

        const progressEl = document.getElementById('test-rapid-progress');
        progressEl.classList.remove('active');
        if (this.rapidFireCount > 0) {
            progressEl.textContent = `Done: ${this.rapidFireCount} sent`;
        }
    },

    /**
     * Generate a shareable donation URL based on current monitoring settings
     */
    generateDonateUrl() {
        const resultDiv = document.getElementById('donate-url-result');
        const errorDiv = document.getElementById('donate-url-error');
        const urlInput = document.getElementById('donate-url-text');
        const qrDiv = document.getElementById('donate-url-qr');

        resultDiv.classList.add('hidden');
        errorDiv.classList.add('hidden');

        const mode = this.settings.monitoringMode || 'accounts';
        const relays = (this.settings.relays || [])
            .filter(r => r.enabled)
            .map(r => r.url);

        if (relays.length === 0) {
            errorDiv.textContent = 'No relays configured. Add relays in the Relays tab first.';
            errorDiv.classList.remove('hidden');
            return;
        }

        let params = new URLSearchParams();
        params.set('relays', relays.join(','));

        if (mode === 'accounts') {
            const pubkeys = this.settings.monitoredPubkeys || [];
            if (pubkeys.length === 0) {
                errorDiv.textContent = 'No accounts configured. Add an account in the Accounts tab first.';
                errorDiv.classList.remove('hidden');
                return;
            }
            params.set('npub', pubkeys[0].npub);
        } else {
            const events = this.settings.monitoredEvents || [];
            if (events.length === 0) {
                errorDiv.textContent = 'No events configured. Add an event in the Accounts tab first.';
                errorDiv.classList.remove('hidden');
                return;
            }
            params.set('event', events[0].nevent);
        }

        // Currency params
        const currency = this.settings.currency || {};
        const displayCurrency = currency.displayCurrency || 'sats';
        if (displayCurrency !== 'sats') {
            params.set('currency', displayCurrency);
        }
        const quickSats = currency.quickAmountsSats || [1000, 10000, 21000, 50000, 100000];
        params.set('quickSats', quickSats.join(','));
        if (displayCurrency !== 'sats') {
            const quickFiat = currency.quickAmountsFiat || [1, 5, 10, 25, 50];
            params.set('quickFiat', quickFiat.join(','));
        }

        const baseUrl = 'https://zapsonstream.com/donate';
        const fullUrl = `${baseUrl}?${params.toString()}`;

        urlInput.value = fullUrl;

        // Generate QR code
        const qr = qrcode(0, 'M');
        qr.addData(fullUrl);
        qr.make();
        qrDiv.innerHTML = '';
        const qrImg = document.createElement('img');
        qrImg.src = qr.createDataURL(6, 8);
        qrImg.alt = 'Donation URL QR Code';
        qrImg.style.cursor = 'pointer';
        qrDiv.style.position = 'relative';
        qrDiv.style.display = 'inline-block';

        function showCopiedLabel(text) {
            const label = document.createElement('div');
            Object.assign(label.style, {
                position: 'absolute', top: '50%', left: '50%',
                transform: 'translate(-50%, -50%)',
                background: 'rgba(0,0,0,0.8)', color: '#04cbe4',
                padding: '6px 14px', borderRadius: '6px',
                fontSize: '14px', fontWeight: '600',
                pointerEvents: 'none', zIndex: '10',
                transition: 'opacity 0.3s',
            });
            label.textContent = text;
            qrDiv.appendChild(label);
            qrImg.style.outline = '3px solid #04cbe4';
            setTimeout(() => {
                label.style.opacity = '0';
                qrImg.style.outline = '';
                setTimeout(() => label.remove(), 300);
            }, 1500);
        }

        qrImg.addEventListener('click', () => {
            const canvas = document.createElement('canvas');
            const img = new Image();
            img.onload = () => {
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                canvas.getContext('2d').drawImage(img, 0, 0);
                canvas.toBlob(blob => {
                    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(() => {
                        showCopiedLabel('Copied!');
                    }).catch(() => {
                        navigator.clipboard.writeText(fullUrl);
                        showCopiedLabel('URL copied!');
                    });
                }, 'image/png');
            };
            img.src = qrImg.src;
        });
        qrDiv.appendChild(qrImg);

        resultDiv.classList.remove('hidden');
    },

    resetDonationPanel() {
        PaymentUI.resetPanel(PaymentUI.SIDEBAR_CONFIG);
    },
    generateDonationInvoice() {
        return PaymentUI.handleDonate(PaymentUI.SIDEBAR_CONFIG, 'Zap Alerts - App', this.settings);
    },

    /**
     * Open help modal
     */
    openHelpModal() {
        this.helpModal.classList.remove('hidden');
    },

    /**
     * Close help modal
     */
    closeHelpModal() {
        this.helpModal.classList.add('hidden');
        document.dispatchEvent(new Event('mousemove'));
    },

    /**
     * Open donation modal
     */
    openDonationModal() {
        this.resetModalDonationPanel();
        this.donationModal.classList.remove('hidden');
    },

    /**
     * Close donation modal
     */
    closeDonationModal() {
        this.donationModal.classList.add('hidden');
        this.resetModalDonationPanel();
        // Trigger activity to reset auto-hide timer
        document.dispatchEvent(new Event('mousemove'));
    },

    resetModalDonationPanel() {
        PaymentUI.resetPanel(PaymentUI.MODAL_CONFIG);
        document.getElementById('modal-donation-panel').classList.add('hidden');
    },
    generateModalDonationInvoice() {
        return PaymentUI.handleDonate(PaymentUI.MODAL_CONFIG, 'I Love Zap Alerts', this.settings);
    },

    /**
     * Test TTS with global settings tab values
     */
    testTTS() {
        if (App.obsMode) return;
        const text = document.getElementById('tts-test-text').value || 'Alice zapped 1000 sats. Hello from Nostr!';
        const globalTts = this.settings.globalSettings?.tts || {};

        const statusEl = document.getElementById('tts-test-status');
        if (TTS.engine === 'piper') {
            statusEl.textContent = 'Generating...';
            statusEl.classList.remove('hidden');
        }

        TTS.speak(text, globalTts).then(() => {
            statusEl.classList.add('hidden');
        }).catch(() => {
            statusEl.textContent = 'Error';
            setTimeout(() => statusEl.classList.add('hidden'), 2000);
        });
    },

    exportSettings() { SettingsIO.exportSettings(this.settings); },
    resetAllSettings() { SettingsIO.resetAllSettings(); },
    async importSettings(file) { return SettingsIO.importSettings(file); },

    /**
     * Send a test trigger to the takeover widget via localStorage
     */
    testTakeoverEffect(threshold) {
        try {
            localStorage.setItem(CONSTANTS.STORAGE_KEYS.TAKEOVER_TEST, JSON.stringify(threshold));
        } catch (e) {
            console.error('Failed to trigger takeover test:', e);
        }
    },

    /**
     * Render takeover widget settings
     */
    renderTakeoverSettings() {
        this.renderHypeEffectSummary();
    },

    /**
     * Render takeover thresholds list
     */
    renderTakeoverThresholds() {
        const container = document.getElementById('takeover-thresholds-list');
        if (!container) return;

        const thresholds = this.settings.widgets?.takeover?.thresholds || [];
        if (thresholds.length === 0) {
            container.innerHTML = '<p class="queue-empty">No thresholds configured</p>';
            return;
        }

        const effectLabels = {
            flash: 'Flash', confetti: 'Confetti', lightning: 'Lightning',
            explosion: 'Explosion', glitch: 'Glitch', custom: 'Custom'
        };

        let html = '';
        thresholds.forEach((t, i) => {
            const isEnabled = t.enabled !== false;
            const dimStyle = isEnabled ? '' : 'opacity:0.45;';
            html += `
                <div class="tier-preview-row" style="display:flex;align-items:center;gap:12px;padding:8px;margin-bottom:4px;background:var(--bg-tertiary);border-radius:6px;${dimStyle}">
                    <input type="checkbox" class="takeover-threshold-toggle" data-index="${i}" ${isEnabled ? 'checked' : ''} title="${isEnabled ? 'Disable' : 'Enable'} threshold" style="cursor:pointer">
                    <span style="color:${t.color || '#FFD700'};font-weight:bold;min-width:80px">${Utils.formatSats(t.minSats)}</span>
                    <span style="color:var(--text-secondary);font-size:13px;flex:1">${effectLabels[t.effect] || t.effect}${t.spotlight ? ' + Spotlight' : ''}</span>
                    <button class="btn btn-small takeover-threshold-test" data-index="${i}" style="padding:2px 8px;font-size:11px">Test</button>
                    <button class="btn btn-small takeover-threshold-edit" data-index="${i}" style="padding:2px 8px;font-size:11px">Edit</button>
                    <button class="btn btn-small takeover-threshold-delete" data-index="${i}" style="padding:2px 8px;font-size:11px">X</button>
                </div>
            `;
        });

        container.innerHTML = html;

        // Bind enable/disable toggle
        container.querySelectorAll('.takeover-threshold-toggle').forEach(cb => {
            cb.addEventListener('change', () => {
                const idx = parseInt(cb.dataset.index);
                if (this.settings.widgets?.takeover?.thresholds?.[idx] !== undefined) {
                    this.settings.widgets.takeover.thresholds[idx].enabled = cb.checked;
                    this.save();
                    this.renderTakeoverThresholds();
                }
            });
        });

        // Bind test/edit/delete
        container.querySelectorAll('.takeover-threshold-test').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.index);
                const t = this.settings.widgets?.takeover?.thresholds?.[idx];
                if (t) this.testTakeoverEffect(t);
            });
        });
        container.querySelectorAll('.takeover-threshold-edit').forEach(btn => {
            btn.addEventListener('click', () => {
                this.openThresholdModal(parseInt(btn.dataset.index));
            });
        });
        container.querySelectorAll('.takeover-threshold-delete').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.index);
                this.settings.widgets.takeover.thresholds.splice(idx, 1);
                this.save();
                this.renderTakeoverThresholds();
            });
        });
    },

    /**
     * Open threshold edit modal
     * @param {number} index - Threshold index (-1 for new)
     */
    openThresholdModal(index) {
        this._editingThresholdIndex = index;
        const modal = document.getElementById('threshold-modal');
        const title = document.getElementById('threshold-modal-title');

        let t;
        if (index >= 0) {
            t = this.settings.widgets?.takeover?.thresholds?.[index] || {};
            title.textContent = 'Edit Threshold';
        } else {
            t = { minSats: 10000, effect: 'flash', color: '#FFD700', duration: 5, text: '', soundUrl: '', soundVolume: 80, imageUrl: '', imageSize: 0, imageMinSize: 0, imagePosition: 'above', imageOpacity: 100, spotlight: false, enabled: true };
            title.textContent = 'Add Threshold';
        }

        document.getElementById('threshold-min-sats').value = t.minSats || 0;
        document.getElementById('threshold-effect').value = t.effect || 'flash';
        document.getElementById('threshold-color').value = t.color || '#FFD700';
        document.getElementById('threshold-duration').value = t.duration || 5;
        document.getElementById('threshold-text').value = t.text || '';
        document.getElementById('threshold-sound-volume').value = t.soundVolume || 80;
        document.getElementById('threshold-image-size').value = t.imageSize || 0;
        document.getElementById('threshold-image-min-size').value = t.imageMinSize || 0;
        document.getElementById('threshold-image-position').value = t.imagePosition || 'above';
        document.getElementById('threshold-image-opacity').value = t.imageOpacity ?? 100;
        document.getElementById('threshold-spotlight').checked = !!t.spotlight;

        // Reset upload state
        this._thresholdImageData = t.imageData || null;
        this._thresholdSoundData = t.soundData || null;

        // Image: show uploaded file or URL
        document.getElementById('threshold-image-file').value = '';
        if (this._thresholdImageData) {
            document.getElementById('threshold-image-name').textContent = 'Uploaded image';
            document.getElementById('threshold-image-clear').style.display = 'inline-block';
            document.getElementById('threshold-image-url').value = '';
            document.getElementById('threshold-image-url-clear').style.display = 'none';
        } else {
            document.getElementById('threshold-image-name').textContent = 'No file selected';
            document.getElementById('threshold-image-clear').style.display = 'none';
            document.getElementById('threshold-image-url').value = t.imageUrl || '';
            document.getElementById('threshold-image-url-clear').style.display = t.imageUrl ? 'inline-block' : 'none';
        }

        // Sound: show uploaded file or URL
        document.getElementById('threshold-sound-file').value = '';
        if (this._thresholdSoundData) {
            document.getElementById('threshold-sound-name').textContent = 'Uploaded sound';
            document.getElementById('threshold-sound-clear').style.display = 'inline-block';
            document.getElementById('threshold-sound-url').value = '';
            document.getElementById('threshold-sound-url-clear').style.display = 'none';
        } else {
            document.getElementById('threshold-sound-name').textContent = 'No file selected';
            document.getElementById('threshold-sound-clear').style.display = 'none';
            document.getElementById('threshold-sound-url').value = t.soundUrl || '';
            document.getElementById('threshold-sound-url-clear').style.display = t.soundUrl ? 'inline-block' : 'none';
        }

        modal.classList.remove('hidden');
    },

    /**
     * Save threshold from modal
     */
    saveThreshold() {
        // Determine image source: uploaded data takes priority over URL
        const imageUrl = this._thresholdImageData ? '' : document.getElementById('threshold-image-url').value;
        const imageData = this._thresholdImageData || null;

        // Determine sound source: uploaded data takes priority over URL
        const soundUrl = this._thresholdSoundData ? '' : document.getElementById('threshold-sound-url').value;
        const soundData = this._thresholdSoundData || null;

        const t = {
            minSats: parseInt(document.getElementById('threshold-min-sats').value) || 0,
            effect: document.getElementById('threshold-effect').value,
            color: document.getElementById('threshold-color').value,
            duration: parseInt(document.getElementById('threshold-duration').value) || 5,
            text: document.getElementById('threshold-text').value,
            soundUrl,
            soundData,
            soundVolume: parseInt(document.getElementById('threshold-sound-volume').value) || 80,
            imageUrl,
            imageData,
            imageSize: parseInt(document.getElementById('threshold-image-size').value) || 0,
            imageMinSize: parseInt(document.getElementById('threshold-image-min-size').value) || 0,
            imagePosition: document.getElementById('threshold-image-position').value,
            imageOpacity: parseInt(document.getElementById('threshold-image-opacity').value) ?? 100,
            spotlight: document.getElementById('threshold-spotlight').checked
        };

        if (!this.settings.widgets.takeover) this.settings.widgets.takeover = {};
        if (!this.settings.widgets.takeover.thresholds) this.settings.widgets.takeover.thresholds = [];

        if (this._editingThresholdIndex >= 0) {
            // Preserve enabled state from existing threshold
            const existing = this.settings.widgets.takeover.thresholds[this._editingThresholdIndex];
            if (existing && existing.enabled !== undefined) {
                t.enabled = existing.enabled;
            }
            this.settings.widgets.takeover.thresholds[this._editingThresholdIndex] = t;
        } else {
            t.enabled = true;
            this.settings.widgets.takeover.thresholds.push(t);
        }

        // Sort by minSats ascending
        this.settings.widgets.takeover.thresholds.sort((a, b) => a.minSats - b.minSats);

        this.save();
        this.renderTakeoverThresholds();
        document.getElementById('threshold-modal').classList.add('hidden');
    },

    /**
     * Render hype effect summary text
     */
    renderHypeEffectSummary() {
        const el = document.getElementById('hype-effect-summary');
        if (!el) return;
        const hype = this.settings.widgets?.takeover?.hypeEffect || {};
        const effectName = (hype.effect || 'confetti').charAt(0).toUpperCase() + (hype.effect || 'confetti').slice(1);
        const parts = [`${effectName} effect`, `${hype.duration || 5}s`];
        if (hype.text) parts.push(`"${hype.text}"`);
        if (hype.soundUrl) parts.push('+ sound');
        if (hype.imageUrl) parts.push('+ image');
        el.textContent = parts.join(' \u00B7 ');
    },

    /**
     * Open hype effect edit modal
     */
    openHypeEffectModal() {
        const modal = document.getElementById('hype-effect-modal');
        const hype = this.settings.widgets?.takeover?.hypeEffect || {};

        document.getElementById('hype-effect-type').value = hype.effect || 'confetti';
        document.getElementById('hype-effect-color').value = hype.color || '#FFD700';
        document.getElementById('hype-effect-duration').value = hype.duration || 5;
        document.getElementById('hype-effect-text').value = hype.text || '';
        document.getElementById('hype-effect-sound-url').value = hype.soundUrl || '';
        document.getElementById('hype-effect-sound-volume').value = hype.soundVolume || 80;
        document.getElementById('hype-effect-image-url').value = hype.imageUrl || '';
        document.getElementById('hype-effect-image-size').value = hype.imageSize || 0;

        modal.classList.remove('hidden');
    },

    /**
     * Save hype effect from modal
     */
    saveHypeEffect() {
        const hype = {
            effect: document.getElementById('hype-effect-type').value,
            color: document.getElementById('hype-effect-color').value,
            duration: parseInt(document.getElementById('hype-effect-duration').value) || 5,
            text: document.getElementById('hype-effect-text').value,
            soundUrl: document.getElementById('hype-effect-sound-url').value,
            soundVolume: parseInt(document.getElementById('hype-effect-sound-volume').value) || 80,
            imageUrl: document.getElementById('hype-effect-image-url').value,
            imageSize: parseInt(document.getElementById('hype-effect-image-size').value) || 0
        };

        if (!this.settings.widgets.takeover) this.settings.widgets.takeover = {};
        this.settings.widgets.takeover.hypeEffect = hype;

        this.save();
        this.renderHypeEffectSummary();
        document.getElementById('hype-effect-modal').classList.add('hidden');
    },

    /**
     * Handle poll start button
     */
    handlePollStart() {
        const title = document.getElementById('poll-title-input')?.value || 'Poll';
        const duration = this.settings.widgets?.poll?.defaultDuration || 0;

        // Gather options from the dynamic list
        const optionRows = document.querySelectorAll('.poll-option-row');
        const options = [];
        optionRows.forEach(row => {
            const nameInput = row.querySelector('.poll-option-name');
            const keywordInput = row.querySelector('.poll-option-keyword');
            if (nameInput && keywordInput && nameInput.value.trim() && keywordInput.value.trim()) {
                options.push({
                    name: nameInput.value.trim(),
                    keyword: keywordInput.value.trim()
                });
            }
        });

        if (options.length < 2) {
            this.showToast('Please add at least 2 options with names and keywords.', 'error');
            return;
        }

        Poll.start({
            title,
            options,
            duration: duration > 0 ? duration : null
        });
    },

    /**
     * Handle poll end button (manual early end)
     */
    handlePollEnd() {
        Poll.end();
    },

    /**
     * Handle poll reset button
     */
    handlePollReset() {
        Poll.reset();
    },

    /**
     * Render poll state in the settings panel
     */
    renderPollState() {
        const state = Poll.getState();
        const status = state.status;

        const startBtn = document.getElementById('poll-start-btn');
        const endBtn = document.getElementById('poll-end-btn');
        const resetBtn = document.getElementById('poll-reset-btn');
        const statusText = document.getElementById('poll-status-text');

        if (startBtn) startBtn.classList.toggle('hidden', status === 'running');
        if (endBtn) endBtn.classList.toggle('hidden', status !== 'running');
        if (resetBtn) resetBtn.classList.toggle('hidden', status === 'idle');

        if (statusText) {
            if (status === 'running') {
                statusText.textContent = 'Poll running';
                statusText.style.color = '#4FC3F7';
            } else if (status === 'ended') {
                statusText.textContent = 'Poll ended';
                statusText.style.color = '#FFD700';
            } else {
                statusText.textContent = 'No active poll';
                statusText.style.color = '';
            }
        }
    },

    /**
     * Render poll options list (editable)
     */
    renderPollOptions() {
        const container = document.getElementById('poll-options-list');
        if (!container) return;

        // Start with 2 default option rows if empty
        const existing = container.querySelectorAll('.poll-option-row');
        if (existing.length === 0) {
            this.addPollOption('Option A', '!a');
            this.addPollOption('Option B', '!b');
        }
    },

    /**
     * Add a poll option row
     */
    addPollOption(defaultName, defaultKeyword) {
        const container = document.getElementById('poll-options-list');
        if (!container) return;

        const row = document.createElement('div');
        row.className = 'poll-option-row';
        row.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:6px';

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'setting-input poll-option-name';
        nameInput.placeholder = 'Option name';
        nameInput.value = defaultName || '';
        nameInput.style.flex = '1';

        const keywordInput = document.createElement('input');
        keywordInput.type = 'text';
        keywordInput.className = 'setting-input poll-option-keyword';
        keywordInput.placeholder = 'Keyword (e.g. !a)';
        keywordInput.value = defaultKeyword || '';
        keywordInput.style.width = '120px';

        const removeBtn = document.createElement('button');
        removeBtn.className = 'btn btn-small';
        removeBtn.textContent = 'X';
        removeBtn.style.padding = '4px 8px';
        removeBtn.addEventListener('click', () => {
            row.remove();
        });

        row.appendChild(nameInput);
        row.appendChild(keywordInput);
        row.appendChild(removeBtn);
        container.appendChild(row);
    },

    save() {
        Storage.save(this.settings);
        // Update other modules with new settings
        Queue.updateSettings(this.settings);
        Filter.updateSettings(this.settings);
        Alerts.updateSettings(this.settings);
    },

    /**
     * Show a generic confirm modal
     */
    showConfirm(title, message, onConfirm, confirmLabel) {
        document.getElementById('generic-confirm-title').textContent = title;
        document.getElementById('generic-confirm-message').textContent = message;
        document.getElementById('generic-confirm-ok').textContent = confirmLabel || 'Confirm';
        this._genericConfirmCallback = onConfirm;
        ModalManager.show('generic-confirm-modal');
    },

    /**
     * Show a toast notification
     */
    showToast(message, type) {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast toast-${type || 'info'}`;
        toast.textContent = message;
        container.appendChild(toast);
        setTimeout(() => {
            toast.classList.add('fade-out');
            toast.addEventListener('animationend', () => toast.remove());
        }, 3000);
    },

    /**
     * Get current settings
     */
    getSettings() {
        return this.settings;
    }
};

// Make available globally
window.Settings = Settings;
