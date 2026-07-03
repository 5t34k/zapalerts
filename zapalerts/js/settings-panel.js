/**
 * SettingsPanel — tab switching, OBS mode UI transforms
 */

const SettingsPanel = {
    panel: null,
    isOpen: true,

    init() {
        this.panel = document.getElementById('settings-panel');
    },

    bindEvents() {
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
    },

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
            Settings.renderQueueHistory();
        }

        // Refresh TTS voices when switching to TTS tab (voices may load async)
        if (tabId === 'tts') {
            Settings.renderTTSSettings();
        }
    },

    hideMonitoringChangedNotice() {
        const notice = document.getElementById('monitoring-changed-notice');
        if (notice) {
            notice.classList.add('hidden');
        }
        const currencyNotice = document.getElementById('currency-changed-notice');
        if (currencyNotice) {
            currencyNotice.classList.add('hidden');
        }
    },

    /**
     * Apply OBS mode UI changes (called once during init when 600x600 viewport detected)
     */
    applyObsMode() {
        // Power CSS rules that hide elements useless in OBS (e.g. Open Widget buttons)
        document.body.classList.add('obs-mode');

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

        // Convert Getting Started callout links to copy-to-clipboard with visible URLs
        document.querySelectorAll('.guide-callout a[href]').forEach(link => {
            const url = 'https://zapsonstream.com' + link.getAttribute('href');
            link.textContent = 'Visit ' + url.replace('https://', '') + ' \u2192';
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

        // Convert "Open on NostrGate" button to copy-to-clipboard in donation modal
        const nostrGateBtn = document.getElementById('modal-open-nostrgate-btn');
        if (nostrGateBtn) {
            const url = 'https://nostrgate.com/#nprofile1qqsr29c6mrxlzaa20qvw8q63pjqjz4n46uaztg2pwsexw79z4hnxywsyrnlz6';
            const clone = nostrGateBtn.cloneNode(true);
            nostrGateBtn.replaceWith(clone);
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

        // Add "Link .txt" buttons next to all media URL inputs (OBS can't paste)
        this._addLinkTxtButtons();
    },

    /**
     * Add "Link .txt" upload buttons next to every media URL input.
     * Reads the first line from a .txt file and populates the adjacent input.
     */
    _addLinkTxtButtons() {
        const widgetPrefixes = [
            'topzap', 'topzapper', 'leaderboard', 'allzappers', 'counter',
            'ticker', 'target', 'auction', 'poll', 'hypemeter'
        ];
        const urlInputIds = [
            'tier-image-url',
            'tier-sound-url',
            'threshold-image-url',
            'threshold-sound-url',
            'hype-effect-image-url',
            'hype-effect-sound-url',
            ...widgetPrefixes.map(w => `${w}-bgbox-bg-image-url`)
        ];

        for (const id of urlInputIds) {
            const input = document.getElementById(id);
            if (!input) continue;

            const isSound = id.includes('sound');
            input.placeholder = isSound
                ? 'Type sound URL or use Link .txt \u2192'
                : 'Type image URL or use Link .txt \u2192';

            const fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = '.txt';
            fileInput.style.display = 'none';

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-small';
            btn.textContent = 'Link .txt';
            btn.style.marginLeft = '4px';
            btn.addEventListener('click', () => fileInput.click());

            fileInput.addEventListener('change', () => {
                const file = fileInput.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                    const url = reader.result.trim().split('\n')[0].trim();
                    if (url.startsWith('http://') || url.startsWith('https://')) {
                        input.value = url;
                        input.dispatchEvent(new Event('change', { bubbles: true }));
                    } else {
                        Settings.showToast('File must contain an http:// or https:// URL', 'error');
                    }
                };
                reader.readAsText(file);
                fileInput.value = '';
            });

            input.parentNode.insertBefore(fileInput, input.nextSibling);
            input.parentNode.insertBefore(btn, fileInput);
        }
    }
};

window.SettingsPanel = SettingsPanel;
