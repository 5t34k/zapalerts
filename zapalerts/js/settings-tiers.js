/**
 * TierManager — Alert tier and special condition CRUD
 *
 * Manages: renderTiers, addTier, editTier, duplicateTier, deleteTier,
 * populateTierModal, saveTierFromModal, closeTierModal, handleFileUpload,
 * clearUploadedFile, editSpecialCondition, testSpecialCondition,
 * renderSpecialConditions, renderMilestoneAmounts, addMilestoneAmount,
 * removeMilestoneAmount, and tier modal event bindings.
 */

const TierManager = {
    tierModal: null,
    editingTier: null,
    editingSpecialCondition: null,

    init() {
        this.tierModal = document.getElementById('tier-modal');
    },

    /**
     * Bind tier modal events (called from Settings.bindEvents)
     */
    bindEvents() {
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

        // Close modal when clicking outside
        this.tierModal.addEventListener('click', (e) => {
            if (e.target === this.tierModal) {
                this.closeTierModal();
            }
        });
    },

    /**
     * Render tier list
     */
    renderTiers() {
        const settings = Settings.settings;
        const list = document.getElementById('tier-list');
        list.innerHTML = '';

        for (const tier of settings.alertTiers) {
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
                        <div class="tier-range">${Utils.formatSats(tier.minSats)} - ${maxDisplay} <span class="currency-unit">sats</span></div>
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

            item.querySelector('input[type="checkbox"]').addEventListener('change', (e) => {
                tier.enabled = e.target.checked;
                Settings.save();
            });

            item.querySelector('[data-action="test"]').addEventListener('click', () => {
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

    async duplicateTier(tier) {
        const newTier = Utils.deepClone(tier);
        newTier.id = 'tier-' + Utils.generateId();
        newTier.name = tier.name + ' (Copy)';

        // Copy media blobs to new keys so the clone is independent
        if (newTier.media) {
            for (const field of ['image', 'sound']) {
                const oldKey = newTier.media[field];
                if (MediaStore.isMediaKey(oldKey)) {
                    const record = await MediaStore.getBlob(oldKey);
                    if (record) {
                        const newKey = MediaStore.makeKey(newTier.id, field);
                        await MediaStore.store(newKey, record.blob, { name: record.name, type: record.type, size: record.size });
                        newTier.media[field] = newKey;
                    }
                }
            }
        }

        Settings.settings.alertTiers.push(newTier);
        Settings.save();
        this.renderTiers();
    },

    addTier() {
        const newTier = Utils.deepClone(Storage.defaults.alertTiers[0]);
        newTier.id = 'tier-' + Utils.generateId();
        newTier.name = 'New Tier';
        newTier.minSats = 0;
        newTier.maxSats = Infinity;

        Settings.settings.alertTiers.push(newTier);
        Settings.save();
        this.renderTiers();

        document.getElementById('tier-modal-title').textContent = 'Create Alert Tier';
        this.editTier(newTier);
    },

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
        document.getElementById('tier-text-template').value = style.textTemplate || '{sender} zapped {amount}!';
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

        // TTS settings
        const tts = tier.tts || {};
        document.getElementById('tier-tts-enabled').checked = tts.enabled || false;
        document.getElementById('tts-options').style.display = tts.enabled ? 'block' : 'none';
        document.getElementById('tier-tts-template').value = tts.textTemplate || '{sender} zapped {amount}. {message}';
    },

    closeTierModal() {
        this.tierModal.classList.add('hidden');
        this.editingTier = null;
        this.editingSpecialCondition = null;
        document.getElementById('tier-image-file').value = '';
        document.getElementById('tier-sound-file').value = '';
        document.querySelector('#tier-modal .modal-section:first-child').style.display = 'block';
    },

    saveTierFromModal() {
        if (!this.editingTier) return;

        const tier = this.editingTier;
        const isSpecialCondition = !!this.editingSpecialCondition;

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

        // Media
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

        // TTS settings
        tier.tts = tier.tts || {};
        tier.tts.enabled = document.getElementById('tier-tts-enabled').checked;
        tier.tts.textTemplate = document.getElementById('tier-tts-template').value || '{sender} zapped {amount}. {message}';

        Settings.save();

        if (this.editingSpecialCondition) {
            this.renderSpecialConditions();
        } else {
            this.renderTiers();
        }

        this.closeTierModal();
    },

    async handleFileUpload(file, type) {
        if (!file || !this.editingTier) return;

        const tierId = this.editingTier.id || this.editingSpecialCondition || 'tier';
        const mediaKey = MediaStore.makeKey(tierId, type);

        try {
            await MediaStore.store(mediaKey, file, { name: file.name, type: file.type, size: file.size });

            if (type === 'image') {
                this.editingTier.media = this.editingTier.media || {};
                // Remove old media key if different
                const oldKey = this.editingTier.media.image;
                if (MediaStore.isMediaKey(oldKey) && oldKey !== mediaKey) {
                    MediaStore.remove(oldKey);
                }
                this.editingTier.media.image = mediaKey;
                this.editingTier.media.imageUrl = null;
                document.getElementById('tier-image-name').textContent = file.name;
                document.getElementById('tier-image-clear').style.display = 'inline-block';
                document.getElementById('tier-image-url').value = '';
            } else if (type === 'sound') {
                this.editingTier.media = this.editingTier.media || {};
                const oldKey = this.editingTier.media.sound;
                if (MediaStore.isMediaKey(oldKey) && oldKey !== mediaKey) {
                    MediaStore.remove(oldKey);
                }
                this.editingTier.media.sound = mediaKey;
                this.editingTier.media.soundUrl = null;
                document.getElementById('tier-sound-name').textContent = file.name;
                document.getElementById('tier-sound-clear').style.display = 'inline-block';
                document.getElementById('tier-sound-url').value = '';
            }
        } catch (e) {
            console.error('Failed to store media:', e);
            Settings.showToast('Failed to upload file — storage error', 'error');
        }
    },

    clearUploadedFile(type) {
        if (!this.editingTier) return;

        if (type === 'image') {
            if (this.editingTier.media) {
                const oldKey = this.editingTier.media.image;
                if (MediaStore.isMediaKey(oldKey)) MediaStore.remove(oldKey);
                this.editingTier.media.image = null;
            }
            document.getElementById('tier-image-name').textContent = 'No file selected';
            document.getElementById('tier-image-clear').style.display = 'none';
            document.getElementById('tier-image-file').value = '';
        } else if (type === 'sound') {
            if (this.editingTier.media) {
                const oldKey = this.editingTier.media.sound;
                if (MediaStore.isMediaKey(oldKey)) MediaStore.remove(oldKey);
                this.editingTier.media.sound = null;
            }
            document.getElementById('tier-sound-name').textContent = 'No file selected';
            document.getElementById('tier-sound-clear').style.display = 'none';
            document.getElementById('tier-sound-file').value = '';
        }
    },

    editSpecialCondition(conditionName) {
        const condition = Settings.settings.specialConditions[conditionName];
        if (!condition) return;

        this.editingSpecialCondition = conditionName;
        this.editingTier = condition;

        const titles = {
            palindrome: 'Edit Palindrome Alert',
            milestones: 'Edit Milestone Alert',
            newTopZap: 'Edit New Top Zap Alert'
        };

        document.getElementById('tier-modal-title').textContent = titles[conditionName] || 'Edit Special Alert';

        document.querySelector('#tier-modal .modal-section:first-child').style.display = 'none';

        if (conditionName === 'milestones') {
            document.getElementById('tier-message-settings-row').style.display = 'none';
            document.getElementById('tier-message-template-row').style.display = 'none';
            document.getElementById('tier-sender-section').style.display = 'none';
        }

        this.populateTierModal(condition);
        this.tierModal.classList.remove('hidden');
        this.tierModal.querySelector('.modal-body').scrollTop = 0;
    },

    testSpecialCondition(conditionName) {
        if (conditionName === 'milestones') {
            const amounts = Settings.settings.specialConditions.milestones.amounts || [];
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

            if (Queue.isEnabled) {
                Queue.add(milestoneAlertData);
            } else {
                Alerts.display(milestoneAlertData);
            }
            return;
        }

        const testAmounts = {
            palindrome: 1221,
            newTopZap: Math.max(Alerts.currentTopZap + 1000, Settings.settings.specialConditions.newTopZap?.minSats || 1000)
        };
        const amount = testAmounts[conditionName] || 1001;
        Alerts.sendTestAlert(amount, 'TestUser', 'Testing special alert!');
    },

    deleteTier(tierId) {
        if (Settings.settings.alertTiers.length <= 1) {
            Settings.showToast('Cannot delete the last tier', 'error');
            return;
        }

        Settings.showConfirm('Delete Tier', 'Delete this tier?', () => {
            // Clean up media blobs from IDB
            const tier = Settings.settings.alertTiers.find(t => t.id === tierId);
            if (tier?.media) {
                if (MediaStore.isMediaKey(tier.media.image)) MediaStore.remove(tier.media.image);
                if (MediaStore.isMediaKey(tier.media.sound)) MediaStore.remove(tier.media.sound);
            }

            Settings.settings.alertTiers = Settings.settings.alertTiers.filter(t => t.id !== tierId);
            Settings.save();
            this.renderTiers();
        });
    },

    renderSpecialConditions() {
        const settings = Settings.settings;
        const palindrome = settings.specialConditions.palindrome;
        document.getElementById('palindrome-enabled').checked = palindrome.enabled;
        document.getElementById('palindrome-min-sats').value = palindrome.minSats;
        document.getElementById('palindrome-settings').classList.toggle('hidden', !palindrome.enabled);

        const milestones = settings.specialConditions.milestones;
        document.getElementById('milestones-enabled').checked = milestones.enabled;
        document.getElementById('milestones-settings').classList.toggle('hidden', !milestones.enabled);
        this.renderMilestoneAmounts();

        const newTopZap = settings.specialConditions.newTopZap;
        document.getElementById('newtopzap-enabled').checked = newTopZap.enabled;
        document.getElementById('newtopzap-min-sats').value = newTopZap.minSats;
        document.getElementById('newtopzap-settings').classList.toggle('hidden', !newTopZap.enabled);
    },

    renderMilestoneAmounts() {
        const list = document.getElementById('milestone-amount-list');
        if (!list) return;
        list.innerHTML = '';

        const amounts = Settings.settings.specialConditions.milestones.amounts || [];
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

    addMilestoneAmount() {
        const input = document.getElementById('new-milestone-amount');
        const amount = parseInt(input.value);
        if (!amount || amount <= 0) return;

        const amounts = Settings.settings.specialConditions.milestones.amounts || [];
        if (amounts.includes(amount)) {
            input.value = '';
            return;
        }

        amounts.push(amount);
        amounts.sort((a, b) => a - b);
        Settings.settings.specialConditions.milestones.amounts = amounts;
        input.value = '';
        Settings.save();
        this.renderMilestoneAmounts();
    },

    removeMilestoneAmount(amount) {
        Settings.settings.specialConditions.milestones.amounts =
            (Settings.settings.specialConditions.milestones.amounts || []).filter(a => a !== amount);
        Settings.save();
        this.renderMilestoneAmounts();
    }
};

window.TierManager = TierManager;
