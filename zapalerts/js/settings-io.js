/**
 * SettingsIO — Import, export, validate, and reset settings
 */

const SettingsIO = {
    /**
     * Export settings as JSON file download (or modal in OBS mode).
     * Media keys are inlined back to data URLs for portability.
     */
    async exportSettings(settings) {
        // Deep clone to avoid mutating live settings
        const exportData = Utils.deepClone(settings);

        // Inline media keys → data URLs for portable export
        await MediaStore.walkMediaFields(exportData, async (obj, field, value) => {
            if (!MediaStore.isMediaKey(value)) return value;
            const record = await MediaStore.getBlob(value);
            if (record && record.blob) {
                return await MediaStore.blobToDataUrl(record.blob);
            }
            return null; // Media missing from IDB — drop the reference
        });

        const json = Storage.export(exportData);

        if (App.isOBS) {
            document.getElementById('export-modal-text').value = json;
            ModalManager.show('export-modal');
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
     * Reset all settings to defaults (with confirmation)
     */
    resetAllSettings() {
        Settings.showConfirm(
            'Reset All Settings',
            'This will delete all your tiers, monitored accounts, and customizations. This action cannot be undone.',
            async () => {
                await MediaStore.clear();
                Settings.settings = Storage.reset();
                App.updateAllSettings(Settings.settings);
                Settings.renderAll();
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
     * Import settings from a JSON file.
     * Inline data URLs are migrated to IDB and replaced with media keys.
     */
    async importSettings(file) {
        if (!file) return;

        try {
            const text = await file.text();
            let imported = Storage.import(text);

            if (imported) {
                // Security: Validate and sanitize imported settings
                imported = this.validateImportedSettings(imported);

                // Migrate inline data URLs to IDB
                await MediaStore.walkMediaFields(imported, async (obj, field, value, ownerId) => {
                    if (typeof value === 'string' && value.startsWith('data:')) {
                        try {
                            const blob = MediaStore.dataUrlToBlob(value);
                            const key = MediaStore.makeKey(ownerId, field);
                            await MediaStore.store(key, blob, { type: blob.type, size: blob.size });
                            return key;
                        } catch (e) {
                            console.warn('Failed to migrate imported media:', e);
                            return value; // Keep data URL as fallback
                        }
                    }
                    return value;
                });

                Settings.settings = imported;
                Settings.save();
                Settings.renderAll();
                App.updateAllSettings(Settings.settings);
                Settings.showToast('Settings imported successfully', 'success');
            } else {
                Settings.showToast('Invalid settings file', 'error');
            }
        } catch (error) {
            console.error('Import failed:', error);
            Settings.showToast('Failed to import settings', 'error');
        }
    }
};

window.SettingsIO = SettingsIO;
