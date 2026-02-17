/**
 * Settings UI management
 */

const Settings = {
    settings: null,
    panel: null,
    isOpen: false,
    editingTier: null,
    editingSpecialCondition: null,
    tierModal: null,
    azTierModal: null,
    editingAzTierIndex: null,
    donationModal: null,
    helpModal: null,
    paymentCheckInterval: null,
    modalPaymentCheckInterval: null,
    authorLightningAddress: null,
    authorLightningAddressFetching: false,
    _remoteQueueState: null,

    /**
     * Initialize settings UI
     */
    init(settings) {
        this.settings = settings;
        this.panel = document.getElementById('settings-panel');

        // Populate author npub from config with highlighted username
        if (window.Config) {
            const npub = Config.AUTHOR_NPUB;
            const highlighted = npub.replace(
                'x5t34kx',
                '<span class="npub-highlight">x5t34kx</span>'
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

        this.bindEvents();
        this.renderAll();
    },

    /**
     * Fetch the author's lightning address from their Nostr profile.
     * This uses the AUTHOR_NPUB from config.js and fetches their lud16 field.
     * Called lazily when generating donation invoices to avoid concurrent relay requests.
     */
    async fetchAuthorLightningAddress() {
        if (this.authorLightningAddressFetching) {
            // Wait for existing fetch to complete
            return new Promise((resolve) => {
                const checkInterval = setInterval(() => {
                    if (!this.authorLightningAddressFetching) {
                        clearInterval(checkInterval);
                        resolve(this.authorLightningAddress);
                    }
                }, 100);
            });
        }

        if (!window.Config || !Config.AUTHOR_NPUB) {
            console.error('Config.AUTHOR_NPUB not defined');
            return null;
        }

        this.authorLightningAddressFetching = true;

        try {
            const authorHex = Config.getAuthorHexPubkey();
            if (!authorHex) {
                console.error('Failed to get author hex pubkey');
                return null;
            }

            // Use the existing Nostr pool (should be available by the time invoices are generated)
            const pool = window.Nostr?.getPool();
            if (!pool) {
                console.error('Nostr pool not available');
                return null;
            }

            // Get enabled relays, limit to first 2 to avoid too many concurrent requests
            const relaySettings = this.settings?.relays || [];
            let relays = relaySettings.filter(r => r.enabled).map(r => r.url);
            if (relays.length === 0) {
                relays = Config.DEFAULT_PROFILE_RELAYS.slice(0, 2);
            } else {
                relays = relays.slice(0, 2);
            }

            // Fetch author's profile
            const profile = await new Promise((resolve) => {
                const timeout = setTimeout(() => {
                    resolve(null);
                }, 5000);

                try {
                    const sub = pool.subscribeMany(
                        relays,
                        [{
                            kinds: [0],
                            authors: [authorHex],
                            limit: 1
                        }],
                        {
                            onevent: (event) => {
                                clearTimeout(timeout);
                                sub.close();
                                try {
                                    const content = JSON.parse(event.content);
                                    resolve(content);
                                } catch (e) {
                                    resolve(null);
                                }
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
                    console.error('Error fetching author profile:', error);
                    resolve(null);
                }
            });

            if (profile && profile.lud16) {
                this.authorLightningAddress = profile.lud16;
                console.log('Fetched author lightning address:', this.authorLightningAddress);
                return this.authorLightningAddress;
            } else {
                console.warn('Author profile does not have a lud16 lightning address');
                return null;
            }
        } catch (error) {
            console.error('Failed to fetch author lightning address:', error);
            return null;
        } finally {
            this.authorLightningAddressFetching = false;
        }
    },

    /**
     * Get the author's lightning address, fetching if not cached
     */
    async getAuthorLightningAddress() {
        if (this.authorLightningAddress) {
            return this.authorLightningAddress;
        }
        return this.fetchAuthorLightningAddress();
    },

    /**
     * Bind UI events
     */
    bindEvents() {
        // Settings toggle
        document.getElementById('settings-toggle').addEventListener('click', () => {
            this.toggle();
        });

        document.getElementById('settings-close').addEventListener('click', () => {
            this.close();
        });

        // Sidebar navigation
        document.querySelectorAll('.sidebar-item').forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.switchTab(e.target.dataset.tab);
            });
        });

        // Sidebar section collapse/expand
        document.querySelectorAll('.sidebar-section-header').forEach(header => {
            header.addEventListener('click', () => {
                header.parentElement.classList.toggle('collapsed');
            });
        });

        // Reset stats controls — show confirmation modal
        const confirmResetModal = document.getElementById('confirm-reset-modal');
        const showResetModal = () => confirmResetModal.classList.remove('hidden');
        const hideResetModal = () => confirmResetModal.classList.add('hidden');

        document.getElementById('reset-stats-btn').addEventListener('click', showResetModal);
        document.getElementById('reset-stats-btn-tab').addEventListener('click', showResetModal);

        document.getElementById('confirm-reset-confirm').addEventListener('click', () => {
            hideResetModal();
            Stream.reset();
        });
        document.getElementById('confirm-reset-cancel').addEventListener('click', hideResetModal);
        document.getElementById('confirm-reset-close').addEventListener('click', hideResetModal);
        confirmResetModal.addEventListener('click', (e) => {
            if (e.target === confirmResetModal) hideResetModal();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !confirmResetModal.classList.contains('hidden')) hideResetModal();
        });

        // OBS resize modal
        const obsResizeModal = document.getElementById('obs-resize-modal');
        const hideObsResizeModal = () => obsResizeModal.classList.add('hidden');
        document.getElementById('obs-resize-modal-continue').addEventListener('click', hideObsResizeModal);
        document.getElementById('obs-resize-modal-dismiss').addEventListener('click', () => {
            hideObsResizeModal();
            this.close();
        });

        // Export modal (OBS mode)
        const exportModal = document.getElementById('export-modal');
        const hideExportModal = () => exportModal.classList.add('hidden');
        document.getElementById('export-modal-close').addEventListener('click', hideExportModal);
        exportModal.addEventListener('click', (e) => {
            if (e.target === exportModal) hideExportModal();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !exportModal.classList.contains('hidden')) hideExportModal();
        });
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
        const genericConfirmModal = document.getElementById('generic-confirm-modal');
        const hideGenericConfirm = () => {
            genericConfirmModal.classList.add('hidden');
            this._genericConfirmCallback = null;
        };

        document.getElementById('generic-confirm-ok').addEventListener('click', () => {
            const cb = this._genericConfirmCallback;
            hideGenericConfirm();
            if (cb) cb();
        });
        document.getElementById('generic-confirm-cancel').addEventListener('click', hideGenericConfirm);
        document.getElementById('generic-confirm-close').addEventListener('click', hideGenericConfirm);
        genericConfirmModal.addEventListener('click', (e) => {
            if (e.target === genericConfirmModal) hideGenericConfirm();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !genericConfirmModal.classList.contains('hidden')) hideGenericConfirm();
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
        document.getElementById('threshold-image-file').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                this._thresholdImageData = ev.target.result;
                document.getElementById('threshold-image-name').textContent = file.name;
                document.getElementById('threshold-image-clear').style.display = 'inline-block';
                document.getElementById('threshold-image-url').value = '';
            };
            reader.readAsDataURL(file);
        });
        document.getElementById('threshold-image-clear').addEventListener('click', () => {
            this._thresholdImageData = null;
            document.getElementById('threshold-image-name').textContent = 'No file selected';
            document.getElementById('threshold-image-clear').style.display = 'none';
            document.getElementById('threshold-image-file').value = '';
        });

        // Threshold sound upload
        document.getElementById('threshold-sound-upload-btn').addEventListener('click', () => {
            document.getElementById('threshold-sound-file').click();
        });
        document.getElementById('threshold-sound-file').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                this._thresholdSoundData = ev.target.result;
                document.getElementById('threshold-sound-name').textContent = file.name;
                document.getElementById('threshold-sound-clear').style.display = 'inline-block';
                document.getElementById('threshold-sound-url').value = '';
            };
            reader.readAsDataURL(file);
        });
        document.getElementById('threshold-sound-clear').addEventListener('click', () => {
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

        // Open on Primal.net button
        document.getElementById('open-primal-btn').addEventListener('click', () => {
            const npub = Config.AUTHOR_NPUB;
            window.open(`https://primal.net/p/${npub}`, '_blank');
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

        // Donation modal
        this.donationModal = document.getElementById('donation-modal');

        document.getElementById('donation-toggle').addEventListener('click', () => {
            this.openDonationModal();
        });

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
            if (this.modalPaymentCheckInterval) {
                clearInterval(this.modalPaymentCheckInterval);
                this.modalPaymentCheckInterval = null;
            }
            document.getElementById('modal-invoice-section').classList.add('hidden');
            document.getElementById('modal-invoice-error').classList.add('hidden');
            document.getElementById('modal-invoice-loading').classList.add('hidden');
            document.getElementById('modal-payment-success').classList.add('hidden');
            document.getElementById('modal-donation-amount').value = '5000';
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

        document.getElementById('modal-open-primal-btn').addEventListener('click', () => {
            window.open(`https://primal.net/p/${Config.AUTHOR_NPUB}`, '_blank');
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
            if (this.paymentCheckInterval) {
                clearInterval(this.paymentCheckInterval);
                this.paymentCheckInterval = null;
            }
            document.getElementById('invoice-section').classList.add('hidden');
            document.getElementById('payment-success').classList.remove('hidden');
        });

        document.getElementById('modal-mark-paid-btn').addEventListener('click', () => {
            if (this.modalPaymentCheckInterval) {
                clearInterval(this.modalPaymentCheckInterval);
                this.modalPaymentCheckInterval = null;
            }
            document.getElementById('modal-invoice-section').classList.add('hidden');
            document.getElementById('modal-payment-success').classList.remove('hidden');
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

        // Getting Started — Copy URL
        document.getElementById('guide-copy-url-btn').addEventListener('click', () => {
            const url = new URL('./', window.location.href).href;
            navigator.clipboard.writeText(url).then(() => {
                const status = document.getElementById('guide-copy-url-status');
                status.textContent = 'Copied!';
                setTimeout(() => status.textContent = '', 2000);
            });
        });

        // Tier management
        document.getElementById('add-tier-btn').addEventListener('click', () => {
            this.addTier();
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
            this.editSpecialCondition('palindrome');
        });

        document.getElementById('palindrome-test-btn').addEventListener('click', () => {
            this.testSpecialCondition('palindrome');
        });

        // Milestones special condition
        document.getElementById('milestones-enabled').addEventListener('change', (e) => {
            this.settings.specialConditions.milestones.enabled = e.target.checked;
            document.getElementById('milestones-settings').classList.toggle('hidden', !e.target.checked);
            this.save();
        });

        document.getElementById('add-milestone-btn').addEventListener('click', () => {
            this.addMilestoneAmount();
        });

        document.getElementById('new-milestone-amount').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.addMilestoneAmount();
        });

        document.getElementById('milestones-edit-btn').addEventListener('click', () => {
            this.editSpecialCondition('milestones');
        });

        document.getElementById('milestones-test-btn').addEventListener('click', () => {
            this.testSpecialCondition('milestones');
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
            this.editSpecialCondition('newTopZap');
        });

        document.getElementById('newtopzap-test-btn').addEventListener('click', () => {
            this.testSpecialCondition('newTopZap');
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

        // Queue controls — in obsMode these send commands to the main display
        document.getElementById('queue-pause-btn').addEventListener('click', () => {
            if (App.obsMode) {
                this._sendQueueCommand('pause');
            } else {
                Queue.pause();
            }
            this.updateQueueControlButtons();
        });

        document.getElementById('queue-next-btn').addEventListener('click', () => {
            if (App.obsMode) {
                this._sendQueueCommand('next');
            } else {
                Queue.processOne();
            }
        });

        document.getElementById('queue-resume-btn').addEventListener('click', () => {
            if (App.obsMode) {
                this._sendQueueCommand('resume');
            } else {
                Queue.resume();
            }
            this.updateQueueControlButtons();
        });

        document.getElementById('queue-clear-btn').addEventListener('click', () => {
            this.showConfirm('Clear Queue', 'Clear all queued zaps?', () => {
                if (App.obsMode) {
                    this._sendQueueCommand('clear');
                } else {
                    Queue.clear();
                }
            });
        });

        // Set up queue change listener.
        // In obsMode, the remote state listener handles UI updates.
        // On the main display, App._broadcastQueueState() sets a comprehensive callback.
        if (!App.obsMode) {
            Queue.setOnQueueChange((data) => {
                this.renderQueueList(data);
                this.updateQueueControlButtons();
                // Refresh recent alerts history after an alert is displayed
                this.renderQueueHistory();
            });
        }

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
                } else if (this.tierModal && !this.tierModal.classList.contains('hidden')) {
                    this.closeTierModal();
                } else if (this.isOpen && !App.obsMode) {
                    this.close();
                }
            }
            if (e.key === 's' && e.ctrlKey) {
                e.preventDefault();
                this.toggle();
            }
        });

        // Tier modal events
        this.tierModal = document.getElementById('tier-modal');

        document.getElementById('tier-modal-close').addEventListener('click', () => {
            this.closeTierModal();
        });

        document.getElementById('tier-modal-cancel').addEventListener('click', () => {
            this.closeTierModal();
        });

        document.getElementById('tier-modal-save').addEventListener('click', () => {
            this.saveTierFromModal();
        });

        // Position toggle
        document.getElementById('tier-position').addEventListener('change', (e) => {
            document.getElementById('custom-position-row').style.display =
                e.target.value === 'custom' ? 'grid' : 'none';
        });

        // Profile picture toggle
        document.getElementById('tier-show-picture').addEventListener('change', (e) => {
            document.getElementById('picture-options').style.display =
                e.target.checked ? 'grid' : 'none';
        });

        // Volume slider display
        document.getElementById('tier-sound-volume').addEventListener('input', (e) => {
            document.getElementById('tier-volume-display').textContent = e.target.value + '%';
        });

        // Image upload
        document.getElementById('tier-image-upload-btn').addEventListener('click', () => {
            document.getElementById('tier-image-file').click();
        });

        document.getElementById('tier-image-file').addEventListener('change', (e) => {
            this.handleFileUpload(e.target.files[0], 'image');
        });

        document.getElementById('tier-image-clear').addEventListener('click', () => {
            this.clearUploadedFile('image');
        });

        // Image URL clear button
        document.getElementById('tier-image-url-clear').addEventListener('click', () => {
            document.getElementById('tier-image-url').value = '';
            document.getElementById('tier-image-url-clear').style.display = 'none';
            if (this.editingTier?.media) {
                this.editingTier.media.imageUrl = null;
            }
        });

        document.getElementById('tier-image-url').addEventListener('input', (e) => {
            document.getElementById('tier-image-url-clear').style.display = e.target.value.trim() ? 'inline-block' : 'none';
        });

        // Sound upload
        document.getElementById('tier-sound-upload-btn').addEventListener('click', () => {
            document.getElementById('tier-sound-file').click();
        });

        document.getElementById('tier-sound-file').addEventListener('change', (e) => {
            this.handleFileUpload(e.target.files[0], 'sound');
        });

        document.getElementById('tier-sound-clear').addEventListener('click', () => {
            this.clearUploadedFile('sound');
        });

        // Sound URL clear button
        document.getElementById('tier-sound-url-clear').addEventListener('click', () => {
            document.getElementById('tier-sound-url').value = '';
            document.getElementById('tier-sound-url-clear').style.display = 'none';
            if (this.editingTier?.media) {
                this.editingTier.media.soundUrl = null;
            }
        });

        document.getElementById('tier-sound-url').addEventListener('input', (e) => {
            document.getElementById('tier-sound-url-clear').style.display = e.target.value.trim() ? 'inline-block' : 'none';
        });

        // TTS controls (tier modal)
        document.getElementById('tier-tts-enabled').addEventListener('change', (e) => {
            document.getElementById('tts-options').style.display = e.target.checked ? 'block' : 'none';
        });

        // TTS settings tab controls
        this.bindTTSEvents();

        // Close modal when clicking outside
        this.tierModal.addEventListener('click', (e) => {
            if (e.target === this.tierModal) {
                this.closeTierModal();
            }
        });

        // Counter widget settings
        this.bindWidgetSettings('counter', [
            { id: 'counter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'counter-show-zap-count', key: 'showZapCount', type: 'checkbox', onChange: (val) => {
                document.getElementById('counter-count-template-group').style.display = val ? '' : 'none';
            }},
            { id: 'counter-count-template', key: 'countTemplate', type: 'text' },
            { id: 'counter-count-animation', key: 'countAnimation', type: 'checkbox' },
            { id: 'counter-animation-duration', key: 'animationDuration', type: 'number' },
            { id: 'counter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'counter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'counter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'counter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'counter-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'counter-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('counter', 'counter');

        // Ticker widget settings
        this.bindWidgetSettings('ticker', [
            { id: 'ticker-scroll-speed', key: 'scrollSpeed', type: 'number' },
            { id: 'ticker-scroll-direction', key: 'scrollDirection', type: 'text' },
            { id: 'ticker-entry-template', key: 'entryTemplate', type: 'text' },
            { id: 'ticker-separator', key: 'separator', type: 'text' },
            { id: 'ticker-max-entries', key: 'maxEntries', type: 'number' },
            { id: 'ticker-min-sats', key: 'minSats', type: 'number' },
            { id: 'ticker-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'ticker-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'ticker-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'ticker-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'ticker-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'ticker-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'ticker-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('ticker', 'ticker');

        // Top Zap widget settings
        this.bindWidgetSettings('topZap', [
            { id: 'topzap-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzap-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzap-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzap-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzap-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzap-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzap-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzap-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzap-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzap-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzap-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('topzap', 'topZap');

        // Top Zapper widget settings
        this.bindWidgetSettings('topZapper', [
            { id: 'topzapper-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzapper-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzapper-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzapper-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzapper-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzapper-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzapper-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzapper-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzapper-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzapper-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzapper-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('topzapper', 'topZapper');

        // Leaderboard widget settings
        this.bindWidgetSettings('leaderboard', [
            { id: 'leaderboard-header-text', key: 'headerText', type: 'text' },
            { id: 'leaderboard-positions', key: 'positions', type: 'number' },
            { id: 'leaderboard-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'leaderboard-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'leaderboard-show-ranks', key: 'showRankNumbers', type: 'checkbox' },
            { id: 'leaderboard-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'leaderboard-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'leaderboard-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'leaderboard-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'leaderboard-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'leaderboard-rank-color', key: 'style.rankColor', type: 'color' },
            { id: 'leaderboard-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'leaderboard-picture-size', key: 'style.pictureSize', type: 'number' },
            { id: 'leaderboard-row-spacing', key: 'style.rowSpacing', type: 'number' },
            { id: 'leaderboard-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'leaderboard-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('leaderboard', 'leaderboard');

        // All Zappers widget settings
        this.bindWidgetSettings('allZappers', [
            { id: 'allzappers-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'allzappers-layout', key: 'layout', type: 'text' },
            { id: 'allzappers-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'allzappers-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'allzappers-background', key: 'style.background', type: 'text' },
            // Grid settings
            { id: 'allzappers-grid-columns', key: 'grid.maxColumns', type: 'number' },
            { id: 'allzappers-grid-rows', key: 'grid.maxRows', type: 'number' },
            { id: 'allzappers-grid-fill', key: 'grid.fillDirection', type: 'text' },
            { id: 'allzappers-grid-size-mode', key: 'grid.sizeMode', type: 'text' },
            // Title settings
            { id: 'allzappers-title-enabled', key: 'title.enabled', type: 'checkbox' },
            { id: 'allzappers-title-text', key: 'title.text', type: 'text' },
            { id: 'allzappers-title-font-size', key: 'title.fontSize', type: 'number' },
            { id: 'allzappers-title-font-color', key: 'title.fontColor', type: 'color' },
            { id: 'allzappers-title-font-family', key: 'title.fontFamily', type: 'text' },
            { id: 'allzappers-title-alignment', key: 'title.alignment', type: 'text' },
            { id: 'allzappers-title-bold', key: 'title.bold', type: 'checkbox' },
            { id: 'allzappers-title-italic', key: 'title.italic', type: 'checkbox' },
            { id: 'allzappers-title-shadow', key: 'title.textShadow', type: 'checkbox' },
            { id: 'allzappers-title-margin', key: 'title.marginBottom', type: 'number' }
        ]);
        this.bindBackgroundBoxSettings('allzappers', 'allZappers');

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

        // Target widget settings
        this.bindWidgetSettings('target', [
            { id: 'target-goal-amount', key: 'goalAmount', type: 'number' },
            { id: 'target-starting-amount', key: 'startingAmount', type: 'number' },
            { id: 'target-show-values', key: 'showValues', type: 'checkbox' },
            { id: 'target-show-percentage', key: 'showPercentage', type: 'checkbox' },
            { id: 'target-text-template', key: 'textTemplate', type: 'text' },
            { id: 'target-bar-style', key: 'barStyle', type: 'text' },
            { id: 'target-bar-height', key: 'barHeight', type: 'number' },
            { id: 'target-fill-color', key: 'fillColor', type: 'color' },
            { id: 'target-bg-color', key: 'backgroundColor', type: 'color' },
            { id: 'target-border-color', key: 'borderColor', type: 'color' },
            { id: 'target-after-reached', key: 'afterReached', type: 'text' },
            { id: 'target-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'target-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'target-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'target-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'target-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'target-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('target', 'target');

        // Auction widget settings
        this.bindWidgetSettings('auction', [
            { id: 'auction-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'auction-mode', key: 'mode', type: 'text' },
            { id: 'auction-header-text', key: 'headerText', type: 'text' },
            { id: 'auction-leaderboard-positions', key: 'leaderboardPositions', type: 'number' },
            { id: 'auction-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'auction-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'auction-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'auction-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'auction-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'auction-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'auction-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'auction-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'auction-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'auction-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'auction-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'auction-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'auction-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('auction', 'auction');

        // Poll widget settings
        this.bindWidgetSettings('poll', [
            { id: 'poll-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'poll-instructions-text', key: 'instructionsText', type: 'text' },
            { id: 'poll-show-voters', key: 'showVoters', type: 'checkbox' },
            { id: 'poll-show-voter-names', key: 'showVoterNames', type: 'checkbox' },
            { id: 'poll-show-voter-pictures', key: 'showVoterPictures', type: 'checkbox' },
            { id: 'poll-max-voters', key: 'maxVotersPerOption', type: 'number' },
            { id: 'poll-bar-height', key: 'barHeight', type: 'number' },
            { id: 'poll-bar-style', key: 'barStyle', type: 'text' },
            { id: 'poll-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'poll-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'poll-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'poll-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'poll-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'poll-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'poll-option-name-color', key: 'style.optionNameColor', type: 'color' },
            { id: 'poll-vote-color', key: 'style.voteColor', type: 'color' },
            { id: 'poll-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'poll-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'poll-background', key: 'style.background', type: 'text' }
        ]);
        this.bindBackgroundBoxSettings('poll', 'poll');

        // Hype meter widget settings
        this.bindWidgetSettings('hypemeter', [
            { id: 'hypemeter-enabled', key: 'enabled', type: 'checkbox' },
            { id: 'hypemeter-goal-sats', key: 'goalSats', type: 'number' },
            { id: 'hypemeter-reset-on-fill', key: 'resetOnFill', type: 'checkbox' },
            { id: 'hypemeter-title-text', key: 'titleText', type: 'text' },
            { id: 'hypemeter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'hypemeter-bar-height', key: 'barHeight', type: 'number' },
            { id: 'hypemeter-bar-radius', key: 'barRadius', type: 'number' },
            { id: 'hypemeter-fill-color', key: 'fillColor', type: 'color' },
            { id: 'hypemeter-track-color', key: 'trackColor', type: 'color' },
            { id: 'hypemeter-fill-gradient', key: 'fillGradient', type: 'checkbox' },
            { id: 'hypemeter-fill-gradient-end', key: 'fillGradientEnd', type: 'color' },
            { id: 'hypemeter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'hypemeter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'hypemeter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'hypemeter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'hypemeter-title-font-family', key: 'style.titleFontFamily', type: 'text' },
            { id: 'hypemeter-title-font-size', key: 'style.titleFontSize', type: 'number' },
            { id: 'hypemeter-title-font-weight', key: 'style.titleFontWeight', type: 'text' },
            { id: 'hypemeter-title-color', key: 'style.titleColor', type: 'color' }
        ]);
        this.bindBackgroundBoxSettings('hypemeter', 'hypemeter');
    },

    /**
     * Toggle settings panel
     */
    toggle() {
        if (App.obsMode && this.isOpen) return; // Cannot close in OBS mode
        if (App.isOBS && !App.obsMode) {
            document.getElementById('obs-resize-modal').classList.remove('hidden');
        }
        if (this.isOpen) {
            this.close();
        } else {
            this.open();
        }
    },

    /**
     * Open settings panel
     */
    open() {
        this.panel.classList.remove('hidden');
        this.isOpen = true;
    },

    /**
     * Apply OBS mode UI changes (called once during init when 600x600 viewport detected)
     */
    applyObsMode() {
        // Power CSS rules that hide elements useless in OBS (e.g. Open Widget buttons)
        document.body.classList.add('obs-mode');

        // Open settings panel immediately
        this.open();

        // Hide close button
        document.getElementById('settings-close').style.display = 'none';

        // Add OBS badge inline in the header (after the title link, before stream-controls)
        const header = document.querySelector('.settings-header');
        const streamControlsEl = document.querySelector('.stream-controls');
        if (header && streamControlsEl) {
            const badge = document.createElement('span');
            badge.className = 'obs-badge';
            badge.textContent = 'OBS Mode';
            header.insertBefore(badge, streamControlsEl);
        }

        // Add Import Settings button next to Reset Stats
        const streamControls = document.querySelector('.stream-controls');
        if (streamControls) {
            const importBtn = document.createElement('button');
            importBtn.className = 'btn btn-import-settings';
            importBtn.textContent = 'Import Settings';
            importBtn.addEventListener('click', () => {
                document.getElementById('import-file').click();
            });
            streamControls.appendChild(importBtn);
        }

        // Replace Info tab heading and description for OBS context
        const infoTab = document.getElementById('tab-info');
        if (infoTab) {
            const heading = infoTab.querySelector('h3');
            if (heading) heading.textContent = 'OBS Mode Detected';

            const desc = infoTab.querySelector('.tab-description');
            if (desc) desc.textContent = 'It looks like you\'re viewing Zap Alerts through an OBS Browser Source. The settings panel will stay open so you can always access your configuration. Use the Import Settings button at the top to quickly load your exported settings file.';

            // Hide the Features info-section (first .info-section that isn't .support-section)
            const sections = infoTab.querySelectorAll('.info-section');
            for (const section of sections) {
                if (!section.classList.contains('support-section')) {
                    section.style.display = 'none';
                    break;
                }
            }

            // Hide Primal/App buttons (not useful inside OBS)
            const npubButtons = infoTab.querySelector('.support-npub-buttons');
            if (npubButtons) npubButtons.style.display = 'none';
        }

        // Convert external links to copy-to-clipboard (links can't open in OBS)
        document.querySelectorAll('a[href*="/obs-guide"]').forEach(link => {
            const url = link.href;
            link.href = '#';
            link.removeAttribute('target');
            link.addEventListener('click', (e) => {
                e.preventDefault();
                navigator.clipboard.writeText(url).then(() => {
                    const original = link.textContent;
                    link.textContent = 'Link copied!';
                    setTimeout(() => link.textContent = original, 2000);
                });
            });
        });

        // Convert "Open on Primal.net" button to copy-to-clipboard in donation modal
        const primalBtn = document.getElementById('modal-open-primal-btn');
        if (primalBtn) {
            const url = `https://primal.net/p/${Config.AUTHOR_NPUB}`;
            const clone = primalBtn.cloneNode(true);
            primalBtn.replaceWith(clone);
            clone.addEventListener('click', () => {
                navigator.clipboard.writeText(url).then(() => {
                    const original = clone.textContent;
                    clone.textContent = 'Link copied!';
                    setTimeout(() => clone.textContent = original, 2000);
                });
            });
        }

        // Convert help email link to copy-to-clipboard
        const emailLink = document.querySelector('a.help-email-link');
        if (emailLink) {
            const email = emailLink.textContent;
            emailLink.href = '#';
            emailLink.addEventListener('click', (e) => {
                e.preventDefault();
                navigator.clipboard.writeText(email).then(() => {
                    const original = emailLink.textContent;
                    emailLink.textContent = 'Email copied!';
                    setTimeout(() => emailLink.textContent = original, 2000);
                });
            });
        }

        // Convert footer 5t34k link to copy-to-clipboard
        const steakLink = document.querySelector('a[href*="5t34k.com"]');
        if (steakLink) {
            const url = steakLink.href;
            steakLink.href = '#';
            steakLink.removeAttribute('target');
            steakLink.addEventListener('click', (e) => {
                e.preventDefault();
                navigator.clipboard.writeText(url).then(() => {
                    const original = steakLink.textContent;
                    steakLink.textContent = 'Link copied!';
                    setTimeout(() => steakLink.textContent = original, 2000);
                });
            });
        }
    },

    /**
     * Close settings panel
     */
    close() {
        if (App.obsMode) return; // Cannot close in OBS mode
        this.panel.classList.add('hidden');
        this.isOpen = false;
        this.hideMonitoringChangedNotice();
        // Trigger activity to reset auto-hide timer
        document.dispatchEvent(new Event('mousemove'));
    },

    /**
     * Switch to a tab
     */
    switchTab(tabId) {
        this.hideMonitoringChangedNotice();

        // Update sidebar items
        document.querySelectorAll('.sidebar-item').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });

        // Update tab content
        document.querySelectorAll('.tab-content').forEach(content => {
            content.classList.toggle('active', content.id === `tab-${tabId}`);
        });

        // Scroll settings content to top
        const settingsContent = document.querySelector('.settings-content');
        if (settingsContent) {
            settingsContent.scrollTop = 0;
        }

        // Refresh recent alerts when switching to queue tab
        if (tabId === 'queue') {
            this.renderQueueHistory();
        }

        // Refresh TTS voices when switching to TTS tab (voices may load async)
        if (tabId === 'tts') {
            this.renderTTSSettings();
        }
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
        this.renderTiers();
        this.renderSpecialConditions();
        this.renderFilter();
        this.renderQueueSettings();
        this.renderGlobalSettings();
        this.renderTestSettings();
        this.renderWidgetLinks();
        this.renderWidgetTabActions();
        this.renderCounterSettings();
        this.renderTickerSettings();
        this.renderTopZapSettings();
        this.renderTopZapperSettings();
        this.renderLeaderboardSettings();
        this.renderAllZappersSettings();
        this.renderTargetSettings();
        this.renderAuctionSettings();
        this.renderAuctionState();
        this.renderPollSettings();
        this.renderPollState();
        this.renderPollOptions();
        this.renderTakeoverSettings();
        this.renderTakeoverThresholds();
        this.renderHypeMeterSettings();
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

    hideMonitoringChangedNotice() {
        const notice = document.getElementById('monitoring-changed-notice');
        if (notice) {
            notice.classList.add('hidden');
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

    /**
     * Render tier list
     */
    renderTiers() {
        const list = document.getElementById('tier-list');
        list.innerHTML = '';

        for (const tier of this.settings.alertTiers) {
            const item = document.createElement('div');
            item.className = 'tier-item';

            const maxDisplay = tier.maxSats === Infinity || tier.maxSats === 'Infinity'
                ? '∞'
                : Utils.formatSats(tier.maxSats);

            const animInfo = `${tier.animation?.entrance || 'bounceIn'} / ${tier.animation?.exit || 'fadeOut'}`;

            item.innerHTML = `
                <div class="tier-header">
                    <div>
                        <div class="tier-name">${Utils.escapeHtml(tier.name)}</div>
                        <div class="tier-range">${Utils.formatSats(tier.minSats)} - ${maxDisplay} sats</div>
                        <div class="tier-info">${animInfo} · ${tier.timing?.displayDuration || 5000}ms</div>
                    </div>
                    <div class="tier-actions">
                        <label class="toggle-label">
                            <input type="checkbox" ${tier.enabled ? 'checked' : ''}>
                            <span>On</span>
                        </label>
                        <button class="btn btn-small" data-action="test" title="Test this tier">Test</button>
                        <button class="btn btn-small" data-action="duplicate" title="Duplicate tier">Copy</button>
                        <button class="btn btn-small" data-action="edit" title="Edit tier">Edit</button>
                        <button class="delete-btn" data-action="delete" title="Delete tier">&times;</button>
                    </div>
                </div>
            `;

            // Bind events
            item.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
                tier.enabled = e.target.checked;
                this.save();
            });

            item.querySelector('[data-action="test"]').addEventListener('click', () => {
                // Test with amount in the middle of the tier's range
                const testAmount = tier.minSats + Math.floor((Math.min(tier.maxSats, 100000) - tier.minSats) / 2);
                Alerts.sendTestAlert(testAmount || tier.minSats + 1, 'TierTest', 'Testing this tier!');
            });

            item.querySelector('[data-action="duplicate"]').addEventListener('click', () => {
                this.duplicateTier(tier);
            });

            item.querySelector('[data-action="edit"]').addEventListener('click', () => {
                this.editTier(tier);
            });

            item.querySelector('[data-action="delete"]').addEventListener('click', () => {
                this.deleteTier(tier.id);
            });

            list.appendChild(item);
        }
    },

    /**
     * Duplicate a tier
     */
    duplicateTier(tier) {
        const newTier = Utils.deepClone(tier);
        newTier.id = 'tier-' + Utils.generateId();
        newTier.name = tier.name + ' (Copy)';

        this.settings.alertTiers.push(newTier);
        this.save();
        this.renderTiers();
    },

    /**
     * Add a new tier
     */
    addTier() {
        const newTier = Utils.deepClone(Storage.defaults.alertTiers[0]);
        newTier.id = 'tier-' + Utils.generateId();
        newTier.name = 'New Tier';
        newTier.minSats = 0;
        newTier.maxSats = 999;

        this.settings.alertTiers.push(newTier);
        this.save();
        this.renderTiers();

        // Open the modal for editing
        document.getElementById('tier-modal-title').textContent = 'Create Alert Tier';
        this.editTier(newTier);
    },

    /**
     * Open tier editor modal
     */
    editTier(tier) {
        this.editingTier = tier;
        document.getElementById('tier-modal-title').textContent = 'Edit Alert Tier';

        // Restore fields that may have been hidden by milestone editing
        document.querySelector('#tier-modal .modal-section:first-child').style.display = '';
        document.getElementById('tier-message-settings-row').style.display = '';
        document.getElementById('tier-message-template-row').style.display = '';
        document.getElementById('tier-sender-section').style.display = '';

        this.populateTierModal(tier);
        this.tierModal.classList.remove('hidden');
        this.tierModal.querySelector('.modal-body').scrollTop = 0;
    },

    /**
     * Populate the tier modal with tier data
     */
    populateTierModal(tier) {
        const style = tier.style || {};
        const sender = tier.sender || {};
        const animation = tier.animation || {};
        const timing = tier.timing || {};
        const media = tier.media || {};

        // Basic settings
        document.getElementById('tier-name').value = tier.name || '';
        document.getElementById('tier-min-sats').value = tier.minSats || 0;
        document.getElementById('tier-max-sats').value =
            tier.maxSats === Infinity || tier.maxSats === 'Infinity' ? 'infinity' : tier.maxSats;

        // Text style
        document.getElementById('tier-font-family').value = style.fontFamily || 'Arial, sans-serif';
        document.getElementById('tier-font-size').value = style.fontSize || 48;
        document.getElementById('tier-font-weight').value = style.fontWeight || 'bold';
        document.getElementById('tier-font-color').value = style.fontColor || '#FFFFFF';
        document.getElementById('tier-sender-color').value = style.senderColor || '#00BFFF';
        document.getElementById('tier-amount-color').value = style.amountColor || '#FFD700';
        document.getElementById('tier-text-shadow').value = style.textShadow || '2px 2px 4px rgba(0,0,0,0.8)';
        document.getElementById('tier-text-template').value = style.textTemplate || '{sender} zapped {amount} sats!';
        document.getElementById('tier-message-color').value = style.messageColor || '#FFFFFF';
        document.getElementById('tier-message-font-size').value = style.messageFontSize || 20;
        document.getElementById('tier-message-template').value = style.messageTemplate || '"{message}"';

        // Position
        document.getElementById('tier-position').value = style.position || 'center';
        document.getElementById('custom-position-row').style.display =
            style.position === 'custom' ? 'grid' : 'none';
        document.getElementById('tier-pos-x').value = style.customPosition?.x || 50;
        document.getElementById('tier-pos-y').value = style.customPosition?.y || 50;

        // Sender display
        document.getElementById('tier-show-picture').checked = sender.showProfilePicture !== false;
        document.getElementById('picture-options').style.display =
            sender.showProfilePicture !== false ? 'grid' : 'none';
        document.getElementById('tier-picture-size').value = sender.pictureSize || 64;
        document.getElementById('tier-picture-position').value = sender.picturePosition || 'above';

        // Animation
        document.getElementById('tier-anim-entrance').value = animation.entrance || 'bounceIn';
        document.getElementById('tier-anim-exit').value = animation.exit || 'fadeOut';
        document.getElementById('tier-anim-entrance-duration').value = animation.entranceDuration || 500;
        document.getElementById('tier-anim-exit-duration').value = animation.exitDuration || 500;

        // Timing
        document.getElementById('tier-display-duration').value = timing.displayDuration || 5000;
        document.getElementById('tier-text-delay').value = timing.textDelay || 0;

        // Media
        document.getElementById('tier-image-url').value = media.imageUrl || '';
        document.getElementById('tier-image-url-clear').style.display = media.imageUrl ? 'inline-block' : 'none';
        document.getElementById('tier-image-position').value = media.imagePosition || 'above';
        document.getElementById('tier-sound-url').value = media.soundUrl || '';
        document.getElementById('tier-sound-url-clear').style.display = media.soundUrl ? 'inline-block' : 'none';
        document.getElementById('tier-sound-volume').value = media.soundVolume || 80;
        document.getElementById('tier-volume-display').textContent = (media.soundVolume || 80) + '%';

        // File upload states
        if (media.image) {
            document.getElementById('tier-image-name').textContent = 'Uploaded image';
            document.getElementById('tier-image-clear').style.display = 'inline-block';
        } else {
            document.getElementById('tier-image-name').textContent = 'No file selected';
            document.getElementById('tier-image-clear').style.display = 'none';
        }

        if (media.sound) {
            document.getElementById('tier-sound-name').textContent = 'Uploaded sound';
            document.getElementById('tier-sound-clear').style.display = 'inline-block';
        } else {
            document.getElementById('tier-sound-name').textContent = 'No file selected';
            document.getElementById('tier-sound-clear').style.display = 'none';
        }

        // TTS settings (simplified — voice/rate/pitch/volume/maxDuration are now global)
        const tts = tier.tts || {};
        document.getElementById('tier-tts-enabled').checked = tts.enabled || false;
        document.getElementById('tts-options').style.display = tts.enabled ? 'block' : 'none';
        document.getElementById('tier-tts-template').value = tts.textTemplate || '{sender} zapped {amount} sats. {message}';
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
            this.renderTTSSettings();
        });

        // Voice change
        document.getElementById('tts-global-voice').addEventListener('change', async (e) => {
            const voiceId = e.target.value;
            this.settings.globalSettings.tts.voice = voiceId;
            this.save();

            // If Piper voice selected, check if cached and auto-download if needed
            if (TTS.engine === 'piper' && voiceId) {
                const cached = await TTS.isVoiceCached(voiceId);
                if (!cached) {
                    const statusEl = document.getElementById('tts-voice-download-status');
                    const progressEl = document.getElementById('tts-voice-download-progress');
                    const textEl = document.getElementById('tts-voice-download-text');
                    statusEl.classList.remove('hidden');
                    textEl.textContent = 'Downloading voice...';
                    progressEl.style.width = '0%';

                    const success = await TTS.downloadVoice(voiceId, (pct) => {
                        progressEl.style.width = pct + '%';
                        textEl.textContent = `Downloading voice... ${pct}%`;
                    });

                    if (success) {
                        textEl.textContent = 'Downloaded!';
                        setTimeout(() => statusEl.classList.add('hidden'), 2000);
                    } else {
                        textEl.textContent = 'Download failed';
                        setTimeout(() => statusEl.classList.add('hidden'), 3000);
                    }
                    this.renderVoiceManager();
                }

                // Show refresh notice for Piper voice changes
                const notice = document.getElementById('tts-voice-changed-notice');
                if (notice) notice.classList.remove('hidden');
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

        // Hide voice-changed notice on render (fresh load or engine switch)
        const voiceNotice = document.getElementById('tts-voice-changed-notice');
        if (voiceNotice) voiceNotice.classList.add('hidden');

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
     * Populate the global TTS voice dropdown
     */
    populateTTSVoiceDropdown(selectedVoice) {
        const select = document.getElementById('tts-global-voice');
        select.innerHTML = '';

        if (TTS.engine === 'piper') {
            select.innerHTML = '<option value="">None — Please select a voice</option>';
            for (const voice of TTS.PIPER_VOICES) {
                const option = document.createElement('option');
                option.value = voice.id;
                option.textContent = `${voice.name} — ${voice.quality} (${voice.size})`;
                if (voice.id === selectedVoice) option.selected = true;
                select.appendChild(option);
            }
        } else {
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
                } else {
                    e.target.textContent = 'Failed';
                    e.target.disabled = false;
                }
            });
        });

        listEl.querySelectorAll('.tts-delete-voice').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const voiceId = e.target.dataset.voice;
                await TTS.deleteVoice(voiceId);
                this.renderVoiceManager();
            });
        });
    },

    /**
     * Close the tier modal
     */
    closeTierModal() {
        this.tierModal.classList.add('hidden');
        this.editingTier = null;
        this.editingSpecialCondition = null;
        // Reset file inputs
        document.getElementById('tier-image-file').value = '';
        document.getElementById('tier-sound-file').value = '';
        // Show the basic settings section again (hidden for special conditions)
        document.querySelector('#tier-modal .modal-section:first-child').style.display = 'block';
    },

    /**
     * Save tier from modal
     */
    saveTierFromModal() {
        if (!this.editingTier) return;

        const tier = this.editingTier;
        const isSpecialCondition = !!this.editingSpecialCondition;

        // Basic settings (only for tiers, not special conditions)
        if (!isSpecialCondition) {
            tier.name = document.getElementById('tier-name').value || 'Unnamed Tier';
            tier.minSats = parseInt(document.getElementById('tier-min-sats').value) || 0;

            const maxSatsValue = document.getElementById('tier-max-sats').value.toLowerCase();
            tier.maxSats = maxSatsValue === 'infinity' || maxSatsValue === '' ?
                Infinity : parseInt(maxSatsValue) || 999;
        }

        // Text style
        tier.style = tier.style || {};
        tier.style.fontFamily = document.getElementById('tier-font-family').value;
        tier.style.fontSize = parseInt(document.getElementById('tier-font-size').value) || 48;
        tier.style.fontWeight = document.getElementById('tier-font-weight').value;
        tier.style.fontColor = document.getElementById('tier-font-color').value;
        tier.style.senderColor = document.getElementById('tier-sender-color').value;
        tier.style.amountColor = document.getElementById('tier-amount-color').value;
        tier.style.textShadow = document.getElementById('tier-text-shadow').value;
        tier.style.textTemplate = document.getElementById('tier-text-template').value;
        tier.style.messageColor = document.getElementById('tier-message-color').value;
        tier.style.messageFontSize = parseInt(document.getElementById('tier-message-font-size').value) || 20;
        tier.style.messageTemplate = document.getElementById('tier-message-template').value;

        // Position
        tier.style.position = document.getElementById('tier-position').value;
        tier.style.customPosition = {
            x: parseInt(document.getElementById('tier-pos-x').value) || 50,
            y: parseInt(document.getElementById('tier-pos-y').value) || 50
        };

        // Sender display
        tier.sender = tier.sender || {};
        tier.sender.showProfilePicture = document.getElementById('tier-show-picture').checked;
        tier.sender.pictureSize = parseInt(document.getElementById('tier-picture-size').value) || 64;
        tier.sender.picturePosition = document.getElementById('tier-picture-position').value;

        // Animation
        tier.animation = tier.animation || {};
        tier.animation.entrance = document.getElementById('tier-anim-entrance').value;
        tier.animation.exit = document.getElementById('tier-anim-exit').value;
        tier.animation.entranceDuration = parseInt(document.getElementById('tier-anim-entrance-duration').value) || 500;
        tier.animation.exitDuration = parseInt(document.getElementById('tier-anim-exit-duration').value) || 500;

        // Timing
        tier.timing = tier.timing || {};
        tier.timing.displayDuration = parseInt(document.getElementById('tier-display-duration').value) || 5000;
        tier.timing.textDelay = parseInt(document.getElementById('tier-text-delay').value) || 0;

        // Media - URL takes precedence if both uploaded and URL provided
        tier.media = tier.media || {};
        const imageUrl = document.getElementById('tier-image-url').value.trim();
        if (imageUrl) {
            tier.media.imageUrl = imageUrl;
            tier.media.image = null;
        }
        tier.media.imagePosition = document.getElementById('tier-image-position').value;

        const soundUrl = document.getElementById('tier-sound-url').value.trim();
        if (soundUrl) {
            tier.media.soundUrl = soundUrl;
            tier.media.sound = null;
        }
        tier.media.soundVolume = parseInt(document.getElementById('tier-sound-volume').value) || 80;

        // TTS settings (simplified — only enabled + template per tier)
        tier.tts = tier.tts || {};
        tier.tts.enabled = document.getElementById('tier-tts-enabled').checked;
        tier.tts.textTemplate = document.getElementById('tier-tts-template').value || '{sender} zapped {amount} sats. {message}';

        this.save();

        // Render the appropriate list
        if (this.editingSpecialCondition) {
            this.renderSpecialConditions();
        } else {
            this.renderTiers();
        }

        this.closeTierModal();
    },

    /**
     * Handle file upload for images/sounds
     */
    handleFileUpload(file, type) {
        if (!file || !this.editingTier) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            const dataUrl = e.target.result;

            if (type === 'image') {
                this.editingTier.media = this.editingTier.media || {};
                this.editingTier.media.image = dataUrl;
                this.editingTier.media.imageUrl = null;
                document.getElementById('tier-image-name').textContent = file.name;
                document.getElementById('tier-image-clear').style.display = 'inline-block';
                document.getElementById('tier-image-url').value = '';
            } else if (type === 'sound') {
                this.editingTier.media = this.editingTier.media || {};
                this.editingTier.media.sound = dataUrl;
                this.editingTier.media.soundUrl = null;
                document.getElementById('tier-sound-name').textContent = file.name;
                document.getElementById('tier-sound-clear').style.display = 'inline-block';
                document.getElementById('tier-sound-url').value = '';
            }
        };
        reader.readAsDataURL(file);
    },

    /**
     * Clear uploaded file
     */
    clearUploadedFile(type) {
        if (!this.editingTier) return;

        if (type === 'image') {
            if (this.editingTier.media) {
                this.editingTier.media.image = null;
            }
            document.getElementById('tier-image-name').textContent = 'No file selected';
            document.getElementById('tier-image-clear').style.display = 'none';
            document.getElementById('tier-image-file').value = '';
        } else if (type === 'sound') {
            if (this.editingTier.media) {
                this.editingTier.media.sound = null;
            }
            document.getElementById('tier-sound-name').textContent = 'No file selected';
            document.getElementById('tier-sound-clear').style.display = 'none';
            document.getElementById('tier-sound-file').value = '';
        }
    },

    /**
     * Preview the current tier alert
     */
    /**
     * Edit a special condition's appearance
     */
    editSpecialCondition(conditionName) {
        const condition = this.settings.specialConditions[conditionName];
        if (!condition) return;

        this.editingSpecialCondition = conditionName;
        this.editingTier = condition; // Reuse tier editing for the config

        const titles = {
            palindrome: 'Edit Palindrome Alert',
            milestones: 'Edit Milestone Alert',
            newTopZap: 'Edit New Top Zap Alert'
        };

        document.getElementById('tier-modal-title').textContent = titles[conditionName] || 'Edit Special Alert';

        // Hide min/max sats fields for special conditions
        document.querySelector('#tier-modal .modal-section:first-child').style.display = 'none';

        // Hide message and sender fields for milestones (no sender message or profile)
        if (conditionName === 'milestones') {
            document.getElementById('tier-message-settings-row').style.display = 'none';
            document.getElementById('tier-message-template-row').style.display = 'none';
            document.getElementById('tier-sender-section').style.display = 'none';
        }

        this.populateTierModal(condition);
        this.tierModal.classList.remove('hidden');
        this.tierModal.querySelector('.modal-body').scrollTop = 0;
    },

    /**
     * Test a special condition alert
     */
    testSpecialCondition(conditionName) {
        if (conditionName === 'milestones') {
            // Queue a milestone alert directly (bypasses normal zap flow)
            const amounts = this.settings.specialConditions.milestones.amounts || [];
            const testAmount = amounts[0] || 10000;
            const milestoneAlertData = {
                eventId: 'milestone-test-' + Date.now(),
                amountSats: testAmount,
                isMilestone: true,
                milestoneAmount: testAmount,
                senderProfile: null,
                filteredSenderName: '',
                message: '',
                filteredMessage: '',
                hasProfanity: false,
                timestamp: Math.floor(Date.now() / 1000)
            };

            // Broadcast milestone test alert to main display
            try {
                localStorage.setItem('zap-alerts-test-alert', JSON.stringify({
                    data: milestoneAlertData,
                    nonce: Date.now() + '-' + Math.random().toString(36).substr(2, 9)
                }));
            } catch (e) {}

            if (Queue.isEnabled) {
                Queue.add(milestoneAlertData);
            } else {
                Alerts.display(milestoneAlertData);
            }
            return;
        }

        const testAmounts = {
            palindrome: 1221,
            newTopZap: Math.max(Alerts.currentTopZap + 1000, this.settings.specialConditions.newTopZap?.minSats || 1000)
        };
        const amount = testAmounts[conditionName] || 1001;
        Alerts.sendTestAlert(amount, 'TestUser', 'Testing special alert!');
    },

    /**
     * Delete a tier
     */
    deleteTier(tierId) {
        if (this.settings.alertTiers.length <= 1) {
            this.showToast('Cannot delete the last tier', 'error');
            return;
        }

        this.showConfirm('Delete Tier', 'Delete this tier?', () => {
            this.settings.alertTiers = this.settings.alertTiers.filter(t => t.id !== tierId);
            this.save();
            this.renderTiers();
        });
    },

    /**
     * Render special conditions
     */
    renderSpecialConditions() {
        const palindrome = this.settings.specialConditions.palindrome;
        document.getElementById('palindrome-enabled').checked = palindrome.enabled;
        document.getElementById('palindrome-min-sats').value = palindrome.minSats;
        document.getElementById('palindrome-settings').classList.toggle('hidden', !palindrome.enabled);

        // Milestones
        const milestones = this.settings.specialConditions.milestones;
        document.getElementById('milestones-enabled').checked = milestones.enabled;
        document.getElementById('milestones-settings').classList.toggle('hidden', !milestones.enabled);
        this.renderMilestoneAmounts();

        // New Top Zap
        const newTopZap = this.settings.specialConditions.newTopZap;
        document.getElementById('newtopzap-enabled').checked = newTopZap.enabled;
        document.getElementById('newtopzap-min-sats').value = newTopZap.minSats;
        document.getElementById('newtopzap-settings').classList.toggle('hidden', !newTopZap.enabled);
    },

    /**
     * Render milestone amounts as tags
     */
    renderMilestoneAmounts() {
        const list = document.getElementById('milestone-amount-list');
        if (!list) return;
        list.innerHTML = '';

        const amounts = this.settings.specialConditions.milestones.amounts || [];
        for (const amount of amounts) {
            const tag = document.createElement('span');
            tag.className = 'milestone-tag';
            tag.innerHTML = `${Utils.formatSats(amount)} <button data-amount="${amount}">&times;</button>`;
            tag.querySelector('button').addEventListener('click', () => {
                this.removeMilestoneAmount(amount);
            });
            list.appendChild(tag);
        }
    },

    /**
     * Add a milestone amount
     */
    addMilestoneAmount() {
        const input = document.getElementById('new-milestone-amount');
        const amount = parseInt(input.value);
        if (!amount || amount <= 0) return;

        const amounts = this.settings.specialConditions.milestones.amounts || [];
        if (amounts.includes(amount)) {
            input.value = '';
            return;
        }

        amounts.push(amount);
        amounts.sort((a, b) => a - b);
        this.settings.specialConditions.milestones.amounts = amounts;
        input.value = '';
        this.save();
        this.renderMilestoneAmounts();
    },

    /**
     * Remove a milestone amount
     */
    removeMilestoneAmount(amount) {
        this.settings.specialConditions.milestones.amounts =
            (this.settings.specialConditions.milestones.amounts || []).filter(a => a !== amount);
        this.save();
        this.renderMilestoneAmounts();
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

        // Initialize queue controls state
        if (App.obsMode) {
            // In obsMode, try loading last known remote state
            try {
                const stored = localStorage.getItem('zap-alerts-queue-state');
                if (stored) this._remoteQueueState = JSON.parse(stored);
            } catch (e) {}
        }
        this.updateQueueControlButtons();
        this.renderQueueList(App.obsMode && this._remoteQueueState
            ? { items: this._remoteQueueState.items || [], length: this._remoteQueueState.length }
            : { items: Queue.getItems(), length: Queue.length, isPaused: Queue.isPaused, isProcessing: Queue.isProcessing });

        // Render recent alerts history
        this.renderQueueHistory();
    },

    /**
     * Update queue control buttons based on current state.
     * In obsMode, reads from _remoteQueueState instead of local Queue.
     */
    updateQueueControlButtons() {
        const pauseBtn = document.getElementById('queue-pause-btn');
        const nextBtn = document.getElementById('queue-next-btn');
        const resumeBtn = document.getElementById('queue-resume-btn');
        const statusText = document.getElementById('queue-status-text');
        const queueCount = document.getElementById('queue-count');

        const isPaused = App.obsMode ? (this._remoteQueueState?.isPaused ?? false) : Queue.isPaused;
        const isProcessing = App.obsMode ? (this._remoteQueueState?.isProcessing ?? false) : Queue.isProcessing;
        const length = App.obsMode ? (this._remoteQueueState?.length ?? 0) : Queue.length;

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
            const senderHtml = (pubkey && pubkey !== 'test')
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
     * In obsMode, reads from _remoteQueueState.recentAlerts instead of local Alerts.recentAlerts.
     */
    renderQueueHistory() {
        const container = document.getElementById('queue-history-list');
        if (!container) return;

        const alerts = App.obsMode
            ? (this._remoteQueueState?.recentAlerts || [])
            : (Alerts.recentAlerts || []);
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
            const senderHtml = (pubkey && pubkey !== 'test')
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
     * Send a queue command to the main display via localStorage (obsMode only)
     */
    _sendQueueCommand(command) {
        try {
            localStorage.setItem('zap-alerts-queue-command', JSON.stringify({
                command,
                nonce: Date.now() + '-' + Math.random().toString(36).substr(2, 9)
            }));
        } catch (e) {}
    },

    /**
     * Apply remote queue state received from the main display instance
     */
    applyRemoteQueueState(state) {
        this._remoteQueueState = state;
        this.updateQueueControlButtons();
        this.renderQueueList({ items: state.items || [], length: state.length });
        this.renderQueueHistory();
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
        uploadEl?.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    getSettings().backgroundImage = ev.target.result;
                    getSettings().backgroundImageUrl = '';
                    this.save();
                    this.updateBgBoxImagePreview(prefix, widgetName);
                };
                reader.readAsDataURL(file);
            }
        });

        // Clear image
        clearImageBtn?.addEventListener('click', () => {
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
    updateBgBoxImagePreview(prefix, widgetName) {
        const bgBox = this.settings.widgets?.[widgetName]?.backgroundBox || {};
        const previewEl = document.getElementById(`${prefix}-bgbox-image-preview`);
        const imgEl = previewEl?.querySelector('img');

        const imageSrc = bgBox.backgroundImage || bgBox.backgroundImageUrl;
        if (imageSrc && previewEl && imgEl) {
            imgEl.src = imageSrc;
            previewEl.style.display = '';
        } else if (previewEl) {
            previewEl.style.display = 'none';
        }
    },

    /**
     * Render counter widget settings
     */
    renderCounterSettings() {
        this.populateWidgetSettings('counter', [
            { id: 'counter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'counter-show-zap-count', key: 'showZapCount', type: 'checkbox', onChange: (val) => {
                document.getElementById('counter-count-template-group').style.display = val ? '' : 'none';
            }},
            { id: 'counter-count-template', key: 'countTemplate', type: 'text' },
            { id: 'counter-count-animation', key: 'countAnimation', type: 'checkbox' },
            { id: 'counter-animation-duration', key: 'animationDuration', type: 'number' },
            { id: 'counter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'counter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'counter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'counter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'counter-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'counter-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('counter', 'counter');
    },

    /**
     * Render ticker widget settings
     */
    renderTickerSettings() {
        this.populateWidgetSettings('ticker', [
            { id: 'ticker-scroll-speed', key: 'scrollSpeed', type: 'number' },
            { id: 'ticker-scroll-direction', key: 'scrollDirection', type: 'text' },
            { id: 'ticker-entry-template', key: 'entryTemplate', type: 'text' },
            { id: 'ticker-separator', key: 'separator', type: 'text' },
            { id: 'ticker-max-entries', key: 'maxEntries', type: 'number' },
            { id: 'ticker-min-sats', key: 'minSats', type: 'number' },
            { id: 'ticker-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'ticker-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'ticker-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'ticker-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'ticker-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'ticker-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'ticker-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('ticker', 'ticker');
    },

    /**
     * Render top zap widget settings
     */
    renderTopZapSettings() {
        this.populateWidgetSettings('topZap', [
            { id: 'topzap-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzap-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzap-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzap-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzap-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzap-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzap-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzap-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzap-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzap-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzap-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('topzap', 'topZap');
    },

    /**
     * Render top zapper widget settings
     */
    renderTopZapperSettings() {
        this.populateWidgetSettings('topZapper', [
            { id: 'topzapper-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzapper-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzapper-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzapper-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzapper-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzapper-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzapper-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzapper-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzapper-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzapper-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzapper-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('topzapper', 'topZapper');
    },

    /**
     * Render leaderboard widget settings
     */
    renderLeaderboardSettings() {
        this.populateWidgetSettings('leaderboard', [
            { id: 'leaderboard-header-text', key: 'headerText', type: 'text' },
            { id: 'leaderboard-positions', key: 'positions', type: 'number' },
            { id: 'leaderboard-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'leaderboard-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'leaderboard-show-ranks', key: 'showRankNumbers', type: 'checkbox' },
            { id: 'leaderboard-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'leaderboard-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'leaderboard-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'leaderboard-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'leaderboard-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'leaderboard-rank-color', key: 'style.rankColor', type: 'color' },
            { id: 'leaderboard-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'leaderboard-picture-size', key: 'style.pictureSize', type: 'number' },
            { id: 'leaderboard-row-spacing', key: 'style.rowSpacing', type: 'number' },
            { id: 'leaderboard-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'leaderboard-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('leaderboard', 'leaderboard');
    },

    /**
     * Render all zappers widget settings
     */
    renderTargetSettings() {
        this.populateWidgetSettings('target', [
            { id: 'target-goal-amount', key: 'goalAmount', type: 'number' },
            { id: 'target-starting-amount', key: 'startingAmount', type: 'number' },
            { id: 'target-show-values', key: 'showValues', type: 'checkbox' },
            { id: 'target-show-percentage', key: 'showPercentage', type: 'checkbox' },
            { id: 'target-text-template', key: 'textTemplate', type: 'text' },
            { id: 'target-bar-style', key: 'barStyle', type: 'text' },
            { id: 'target-bar-height', key: 'barHeight', type: 'number' },
            { id: 'target-fill-color', key: 'fillColor', type: 'color' },
            { id: 'target-bg-color', key: 'backgroundColor', type: 'color' },
            { id: 'target-border-color', key: 'borderColor', type: 'color' },
            { id: 'target-after-reached', key: 'afterReached', type: 'text' },
            { id: 'target-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'target-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'target-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'target-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'target-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'target-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('target', 'target');
    },

    /**
     * Render auction widget settings
     */
    renderAuctionSettings() {
        this.populateWidgetSettings('auction', [
            { id: 'auction-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'auction-mode', key: 'mode', type: 'text' },
            { id: 'auction-header-text', key: 'headerText', type: 'text' },
            { id: 'auction-leaderboard-positions', key: 'leaderboardPositions', type: 'number' },
            { id: 'auction-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'auction-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'auction-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'auction-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'auction-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'auction-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'auction-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'auction-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'auction-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'auction-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'auction-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'auction-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'auction-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('auction', 'auction');
    },

    renderAllZappersSettings() {
        this.populateWidgetSettings('allZappers', [
            { id: 'allzappers-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'allzappers-layout', key: 'layout', type: 'text' },
            { id: 'allzappers-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'allzappers-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'allzappers-background', key: 'style.background', type: 'text' },
            // Grid settings
            { id: 'allzappers-grid-columns', key: 'grid.maxColumns', type: 'number' },
            { id: 'allzappers-grid-rows', key: 'grid.maxRows', type: 'number' },
            { id: 'allzappers-grid-fill', key: 'grid.fillDirection', type: 'text' },
            { id: 'allzappers-grid-size-mode', key: 'grid.sizeMode', type: 'text' },
            // Title settings
            { id: 'allzappers-title-enabled', key: 'title.enabled', type: 'checkbox' },
            { id: 'allzappers-title-text', key: 'title.text', type: 'text' },
            { id: 'allzappers-title-font-size', key: 'title.fontSize', type: 'number' },
            { id: 'allzappers-title-font-color', key: 'title.fontColor', type: 'color' },
            { id: 'allzappers-title-font-family', key: 'title.fontFamily', type: 'text' },
            { id: 'allzappers-title-alignment', key: 'title.alignment', type: 'text' },
            { id: 'allzappers-title-bold', key: 'title.bold', type: 'checkbox' },
            { id: 'allzappers-title-italic', key: 'title.italic', type: 'checkbox' },
            { id: 'allzappers-title-shadow', key: 'title.textShadow', type: 'checkbox' },
            { id: 'allzappers-title-margin', key: 'title.marginBottom', type: 'number' }
        ]);
        this.populateBackgroundBoxSettings('allzappers', 'allZappers');

        // Update visibility of conditional sections
        const layout = this.settings.widgets?.allZappers?.layout || 'flow';
        document.getElementById('allzappers-grid-settings').style.display = layout === 'grid' ? 'block' : 'none';

        const titleEnabled = this.settings.widgets?.allZappers?.title?.enabled || false;
        document.getElementById('allzappers-title-settings').style.display = titleEnabled ? 'block' : 'none';

        this.renderAllZappersTiers();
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
        qrDiv.appendChild(qrImg);

        resultDiv.classList.remove('hidden');
    },

    /**
     * Reset donation panel state
     */
    resetDonationPanel() {
        // Clear any existing payment check
        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
            this.paymentCheckInterval = null;
        }

        document.getElementById('invoice-section').classList.add('hidden');
        document.getElementById('invoice-error').classList.add('hidden');
        document.getElementById('invoice-loading').classList.add('hidden');
        document.getElementById('payment-success').classList.add('hidden');
        document.getElementById('donation-amount').value = '5000';
    },

    /**
     * Generate a donation invoice from Lightning address
     * The lightning address is fetched from the author's Nostr profile (lud16 field)
     */
    async generateDonationInvoice() {
        const amount = parseInt(document.getElementById('donation-amount').value) || 5000;
        const amountMsats = amount * 1000;

        const invoiceSection = document.getElementById('invoice-section');
        const invoiceError = document.getElementById('invoice-error');
        const invoiceLoading = document.getElementById('invoice-loading');
        const invoiceQr = document.getElementById('invoice-qr');
        const invoiceText = document.getElementById('invoice-text');
        const paymentSuccess = document.getElementById('payment-success');

        // Clear any existing payment check
        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
            this.paymentCheckInterval = null;
        }

        // Reset state
        invoiceSection.classList.add('hidden');
        invoiceError.classList.add('hidden');
        paymentSuccess.classList.add('hidden');
        invoiceLoading.classList.remove('hidden');

        try {
            // Fetch author's lightning address from Nostr profile
            const lightningAddress = await this.getAuthorLightningAddress();
            if (!lightningAddress) {
                throw new Error('Could not fetch lightning address from author\'s Nostr profile. Make sure the author has a lud16 address set.');
            }
            // Parse Lightning address
            const [username, domain] = lightningAddress.split('@');
            const lnurlpUrl = `https://${domain}/.well-known/lnurlp/${username}`;

            // Fetch LNURL-pay endpoint
            const lnurlResponse = await fetch(lnurlpUrl);
            if (!lnurlResponse.ok) {
                throw new Error('Failed to fetch Lightning address info');
            }
            const lnurlData = await lnurlResponse.json();

            // Check amount bounds
            if (amountMsats < lnurlData.minSendable || amountMsats > lnurlData.maxSendable) {
                const minSats = Math.ceil(lnurlData.minSendable / 1000);
                const maxSats = Math.floor(lnurlData.maxSendable / 1000);
                throw new Error(`Amount must be between ${minSats} and ${maxSats} sats`);
            }

            // Request invoice
            const callbackUrl = new URL(lnurlData.callback);
            callbackUrl.searchParams.set('amount', amountMsats.toString());

            // Add comment if supported by the endpoint
            const comment = 'Zap Alerts - App';
            if (lnurlData.commentAllowed && lnurlData.commentAllowed >= comment.length) {
                callbackUrl.searchParams.set('comment', comment);
            }

            const invoiceResponse = await fetch(callbackUrl.toString());
            if (!invoiceResponse.ok) {
                throw new Error('Failed to generate invoice');
            }
            const invoiceData = await invoiceResponse.json();

            if (invoiceData.status === 'ERROR') {
                throw new Error(invoiceData.reason || 'Failed to generate invoice');
            }

            const invoice = invoiceData.pr;
            const verifyUrl = invoiceData.verify;

            // Generate QR code (using createElement for security - avoids innerHTML)
            const qr = qrcode(0, 'M');
            qr.addData(invoice.toUpperCase());
            qr.make();
            invoiceQr.innerHTML = '';
            const qrImg = document.createElement('img');
            qrImg.src = qr.createDataURL(4, 8);
            qrImg.alt = 'Invoice QR Code';
            invoiceQr.appendChild(qrImg);

            // Store invoice for copy button
            invoiceText.value = invoice;

            // Show invoice section
            invoiceLoading.classList.add('hidden');
            invoiceSection.classList.remove('hidden');

            // Scroll to show the invoice
            setTimeout(() => {
                invoiceSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);

            // Start polling for payment verification
            if (verifyUrl) {
                this.startPaymentVerification(verifyUrl);
            }

        } catch (error) {
            console.error('Failed to generate invoice:', error);
            invoiceLoading.classList.add('hidden');
            invoiceError.textContent = error.message || 'Failed to generate invoice';
            invoiceError.classList.remove('hidden');
        }
    },

    /**
     * Start polling for payment verification
     */
    startPaymentVerification(verifyUrl) {
        const invoiceSection = document.getElementById('invoice-section');
        const paymentSuccess = document.getElementById('payment-success');

        let attempts = 0;
        const maxAttempts = 60; // 5 minutes at 5 second intervals

        this.paymentCheckInterval = setInterval(async () => {
            attempts++;

            try {
                const response = await fetch(verifyUrl);
                if (response.ok) {
                    const data = await response.json();

                    if (data.settled || data.paid) {
                        clearInterval(this.paymentCheckInterval);
                        this.paymentCheckInterval = null;

                        invoiceSection.classList.add('hidden');
                        paymentSuccess.classList.remove('hidden');
                        return;
                    }
                }
            } catch (error) {
                console.error('Payment verification error:', error);
            }

            if (attempts >= maxAttempts) {
                clearInterval(this.paymentCheckInterval);
                this.paymentCheckInterval = null;
            }
        }, 5000); // Check every 5 seconds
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

    /**
     * Reset modal donation panel state
     */
    resetModalDonationPanel() {
        if (this.modalPaymentCheckInterval) {
            clearInterval(this.modalPaymentCheckInterval);
            this.modalPaymentCheckInterval = null;
        }

        document.getElementById('modal-invoice-section').classList.add('hidden');
        document.getElementById('modal-invoice-error').classList.add('hidden');
        document.getElementById('modal-invoice-loading').classList.add('hidden');
        document.getElementById('modal-payment-success').classList.add('hidden');
        document.getElementById('modal-donation-amount').value = '5000';
        document.getElementById('modal-donation-panel').classList.add('hidden');
    },

    /**
     * Generate donation invoice for modal
     * The lightning address is fetched from the author's Nostr profile (lud16 field)
     */
    async generateModalDonationInvoice() {
        const amount = parseInt(document.getElementById('modal-donation-amount').value) || 5000;
        const amountMsats = amount * 1000;

        const invoiceSection = document.getElementById('modal-invoice-section');
        const invoiceError = document.getElementById('modal-invoice-error');
        const invoiceLoading = document.getElementById('modal-invoice-loading');
        const invoiceQr = document.getElementById('modal-invoice-qr');
        const invoiceText = document.getElementById('modal-invoice-text');
        const paymentSuccess = document.getElementById('modal-payment-success');

        // Clear any existing payment check
        if (this.modalPaymentCheckInterval) {
            clearInterval(this.modalPaymentCheckInterval);
            this.modalPaymentCheckInterval = null;
        }

        // Reset state
        invoiceSection.classList.add('hidden');
        invoiceError.classList.add('hidden');
        paymentSuccess.classList.add('hidden');
        invoiceLoading.classList.remove('hidden');

        try {
            // Fetch author's lightning address from Nostr profile
            const lightningAddress = await this.getAuthorLightningAddress();
            if (!lightningAddress) {
                throw new Error('Could not fetch lightning address from author\'s Nostr profile. Make sure the author has a lud16 address set.');
            }

            // Parse Lightning address
            const [username, domain] = lightningAddress.split('@');
            const lnurlpUrl = `https://${domain}/.well-known/lnurlp/${username}`;

            // Fetch LNURL-pay endpoint
            const lnurlResponse = await fetch(lnurlpUrl);
            if (!lnurlResponse.ok) {
                throw new Error('Failed to fetch Lightning address info');
            }
            const lnurlData = await lnurlResponse.json();

            // Check amount bounds
            if (amountMsats < lnurlData.minSendable || amountMsats > lnurlData.maxSendable) {
                const minSats = Math.ceil(lnurlData.minSendable / 1000);
                const maxSats = Math.floor(lnurlData.maxSendable / 1000);
                throw new Error(`Amount must be between ${minSats} and ${maxSats} sats`);
            }

            // Request invoice
            const callbackUrl = new URL(lnurlData.callback);
            callbackUrl.searchParams.set('amount', amountMsats.toString());

            // Add comment if supported by the endpoint
            const comment = 'I Love Zap Alerts';
            if (lnurlData.commentAllowed && lnurlData.commentAllowed >= comment.length) {
                callbackUrl.searchParams.set('comment', comment);
            }

            const invoiceResponse = await fetch(callbackUrl.toString());
            if (!invoiceResponse.ok) {
                throw new Error('Failed to generate invoice');
            }
            const invoiceData = await invoiceResponse.json();

            if (invoiceData.status === 'ERROR') {
                throw new Error(invoiceData.reason || 'Failed to generate invoice');
            }

            const invoice = invoiceData.pr;
            const verifyUrl = invoiceData.verify;

            // Generate QR code (using createElement for security - avoids innerHTML)
            const qr = qrcode(0, 'M');
            qr.addData(invoice.toUpperCase());
            qr.make();
            invoiceQr.innerHTML = '';
            const qrImg = document.createElement('img');
            qrImg.src = qr.createDataURL(4, 8);
            qrImg.alt = 'Invoice QR Code';
            invoiceQr.appendChild(qrImg);

            // Store invoice for copy button
            invoiceText.value = invoice;

            // Show invoice section
            invoiceLoading.classList.add('hidden');
            invoiceSection.classList.remove('hidden');

            // Scroll to show the invoice
            setTimeout(() => {
                invoiceSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);

            // Start polling for payment verification
            if (verifyUrl) {
                this.startModalPaymentVerification(verifyUrl);
            }

        } catch (error) {
            console.error('Failed to generate invoice:', error);
            invoiceLoading.classList.add('hidden');
            invoiceError.textContent = error.message || 'Failed to generate invoice';
            invoiceError.classList.remove('hidden');
        }
    },

    /**
     * Start polling for modal payment verification
     */
    startModalPaymentVerification(verifyUrl) {
        const invoiceSection = document.getElementById('modal-invoice-section');
        const paymentSuccess = document.getElementById('modal-payment-success');

        let attempts = 0;
        const maxAttempts = 60;

        this.modalPaymentCheckInterval = setInterval(async () => {
            attempts++;

            try {
                const response = await fetch(verifyUrl);
                if (response.ok) {
                    const data = await response.json();

                    if (data.settled || data.paid) {
                        clearInterval(this.modalPaymentCheckInterval);
                        this.modalPaymentCheckInterval = null;

                        invoiceSection.classList.add('hidden');
                        paymentSuccess.classList.remove('hidden');
                        return;
                    }
                }
            } catch (error) {
                console.error('Payment verification error:', error);
            }

            if (attempts >= maxAttempts) {
                clearInterval(this.modalPaymentCheckInterval);
                this.modalPaymentCheckInterval = null;
            }
        }, 5000);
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

    /**
     * Export settings
     */
    exportSettings() {
        const json = Storage.export(this.settings);

        if (App.isOBS) {
            document.getElementById('export-modal-text').value = json;
            document.getElementById('export-modal').classList.remove('hidden');
            return;
        }

        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        const date = new Date().toISOString().slice(0, 10);
        a.download = `zap-alerts-settings-${date}.json`;
        a.click();

        URL.revokeObjectURL(url);
    },

    /**
     * Reset all settings to defaults
     */
    resetAllSettings() {
        this.showConfirm(
            'Reset All Settings',
            'This will delete all your tiers, monitored accounts, and customizations. This action cannot be undone.',
            () => {
                this.settings = Storage.reset();
                App.updateAllSettings(this.settings);
                this.renderAll();
                console.log('All settings reset to defaults');
            },
            'Reset'
        );
    },

    /**
     * Validate and sanitize imported settings to prevent XSS
     * @param {object} imported - Raw imported settings object
     * @returns {object} Sanitized settings object
     */
    validateImportedSettings(imported) {
        const MAX_LABEL_LENGTH = 100;
        const MAX_TEMPLATE_LENGTH = 500;

        // Validate monitoredPubkeys
        if (imported.monitoredPubkeys && Array.isArray(imported.monitoredPubkeys)) {
            imported.monitoredPubkeys = imported.monitoredPubkeys
                .filter(pk => pk && typeof pk === 'object')
                .map(pk => ({
                    ...pk,
                    label: String(pk.label || '').substring(0, MAX_LABEL_LENGTH),
                    hex: Sanitize.isValidHex(pk.hex, 64) ? pk.hex : null,
                    npub: typeof pk.npub === 'string' ? pk.npub.substring(0, 100) : ''
                }))
                .filter(pk => pk.hex);
        }

        // Validate monitoredEvents
        if (imported.monitoredEvents && Array.isArray(imported.monitoredEvents)) {
            imported.monitoredEvents = imported.monitoredEvents
                .filter(ev => ev && typeof ev === 'object')
                .map(ev => ({
                    ...ev,
                    label: String(ev.label || '').substring(0, MAX_LABEL_LENGTH),
                    id: ev.type === 'naddr' ? undefined : (Sanitize.isValidHex(ev.id, 64) ? ev.id : null),
                    aTag: ev.type === 'naddr' ? (typeof ev.aTag === 'string' ? ev.aTag : null) : undefined
                }))
                .filter(ev => ev.type === 'naddr' ? ev.aTag : ev.id);
        }

        // Validate alert tiers
        if (imported.alertTiers && Array.isArray(imported.alertTiers)) {
            imported.alertTiers = imported.alertTiers
                .filter(tier => tier && typeof tier === 'object')
                .map(tier => ({
                    ...tier,
                    name: String(tier.name || '').substring(0, MAX_LABEL_LENGTH),
                    style: tier.style ? {
                        ...tier.style,
                        textTemplate: Sanitize.template(String(tier.style.textTemplate || '').substring(0, MAX_TEMPLATE_LENGTH)),
                        messageTemplate: Sanitize.template(String(tier.style.messageTemplate || '').substring(0, MAX_TEMPLATE_LENGTH)),
                        senderColor: Sanitize.color(tier.style.senderColor, '#00BFFF'),
                        amountColor: Sanitize.color(tier.style.amountColor, '#FFD700'),
                        messageColor: Sanitize.color(tier.style.messageColor, '#ffffff'),
                        fontColor: Sanitize.color(tier.style.fontColor, '#ffffff')
                    } : tier.style
                }));
        }

        // Validate filter settings
        if (imported.filter && typeof imported.filter === 'object') {
            if (imported.filter.bannedWords && Array.isArray(imported.filter.bannedWords)) {
                imported.filter.bannedWords = imported.filter.bannedWords
                    .filter(w => typeof w === 'string')
                    .map(w => w.substring(0, 50))
                    .filter(w => w.length > 0);
            }
        }

        // Validate relay URLs
        if (imported.relays && Array.isArray(imported.relays)) {
            imported.relays = imported.relays
                .filter(r => r && typeof r === 'object' && typeof r.url === 'string')
                .map(r => ({
                    ...r,
                    url: r.url.substring(0, 200)
                }))
                .filter(r => r.url.startsWith('wss://') || r.url.startsWith('ws://'));
        }

        return imported;
    },

    /**
     * Import settings
     */
    async importSettings(file) {
        if (!file) return;

        try {
            const text = await file.text();
            let imported = Storage.import(text);

            if (imported) {
                // Security: Validate and sanitize imported settings
                imported = this.validateImportedSettings(imported);
                this.settings = imported;
                this.save();
                this.renderAll();
                App.updateAllSettings(this.settings);
                this.showToast('Settings imported successfully', 'success');
            } else {
                this.showToast('Invalid settings file', 'error');
            }
        } catch (error) {
            console.error('Import failed:', error);
            this.showToast('Failed to import settings', 'error');
        }
    },

    /**
     * Save settings
     */
    /**
     * Send a test trigger to the takeover widget via localStorage
     */
    testTakeoverEffect(threshold) {
        try {
            localStorage.setItem('zap-alerts-takeover-test', JSON.stringify(threshold));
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
                    <span style="color:${t.color || '#FFD700'};font-weight:bold;min-width:80px">${Utils.formatSats(t.minSats)} sats</span>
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
     * Render hype meter widget settings
     */
    renderHypeMeterSettings() {
        this.populateWidgetSettings('hypemeter', [
            { id: 'hypemeter-enabled', key: 'enabled', type: 'checkbox' },
            { id: 'hypemeter-goal-sats', key: 'goalSats', type: 'number' },
            { id: 'hypemeter-reset-on-fill', key: 'resetOnFill', type: 'checkbox' },
            { id: 'hypemeter-title-text', key: 'titleText', type: 'text' },
            { id: 'hypemeter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'hypemeter-bar-height', key: 'barHeight', type: 'number' },
            { id: 'hypemeter-bar-radius', key: 'barRadius', type: 'number' },
            { id: 'hypemeter-fill-color', key: 'fillColor', type: 'color' },
            { id: 'hypemeter-track-color', key: 'trackColor', type: 'color' },
            { id: 'hypemeter-fill-gradient', key: 'fillGradient', type: 'checkbox' },
            { id: 'hypemeter-fill-gradient-end', key: 'fillGradientEnd', type: 'color' },
            { id: 'hypemeter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'hypemeter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'hypemeter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'hypemeter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'hypemeter-title-font-family', key: 'style.titleFontFamily', type: 'text' },
            { id: 'hypemeter-title-font-size', key: 'style.titleFontSize', type: 'number' },
            { id: 'hypemeter-title-font-weight', key: 'style.titleFontWeight', type: 'text' },
            { id: 'hypemeter-title-color', key: 'style.titleColor', type: 'color' }
        ]);
        this.populateBackgroundBoxSettings('hypemeter', 'hypemeter');

        // Update gradient end visibility
        const fillGradient = this.settings.widgets?.hypemeter?.fillGradient !== false;
        const gradientGroup = document.getElementById('hypemeter-gradient-end-group');
        if (gradientGroup) gradientGroup.style.display = fillGradient ? '' : 'none';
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

    /**
     * Render poll widget settings
     */
    renderPollSettings() {
        this.populateWidgetSettings('poll', [
            { id: 'poll-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'poll-instructions-text', key: 'instructionsText', type: 'text' },
            { id: 'poll-show-voters', key: 'showVoters', type: 'checkbox' },
            { id: 'poll-show-voter-names', key: 'showVoterNames', type: 'checkbox' },
            { id: 'poll-show-voter-pictures', key: 'showVoterPictures', type: 'checkbox' },
            { id: 'poll-max-voters', key: 'maxVotersPerOption', type: 'number' },
            { id: 'poll-bar-height', key: 'barHeight', type: 'number' },
            { id: 'poll-bar-style', key: 'barStyle', type: 'text' },
            { id: 'poll-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'poll-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'poll-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'poll-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'poll-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'poll-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'poll-option-name-color', key: 'style.optionNameColor', type: 'color' },
            { id: 'poll-vote-color', key: 'style.voteColor', type: 'color' },
            { id: 'poll-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'poll-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'poll-background', key: 'style.background', type: 'text' }
        ]);
        this.populateBackgroundBoxSettings('poll', 'poll');

        // Update voter settings visibility
        const showVoters = this.settings.widgets?.poll?.showVoters || false;
        const voterSettings = document.getElementById('poll-voter-settings');
        if (voterSettings) voterSettings.style.display = showVoters ? '' : 'none';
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
        document.getElementById('generic-confirm-modal').classList.remove('hidden');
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
