/**
 * Welcome Modal Management
 *
 * Displays a welcome modal for first-time visitors and after updates.
 * The modal content can be customized for each version.
 */

const Welcome = {
    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.WELCOME,
    modal: null,

    /**
     * Version-specific content for the welcome modal.
     *
     * To add content for a new version:
     * 1. Update Config.APP_VERSION in config.js
     * 2. Add an entry here with the same version string
     * 3. Set isUpdate: true for update announcements, false for initial welcome
     *
     * The most recent version's content will be shown to users who haven't seen it.
     */
    versionContent: {
        '1.0.0': {
            isUpdate: false,
            title: 'ZAP ALERTS',
            description: 'Customizable alert overlays, widgets, and text-to-speech for Bitcoin Lightning zaps on your stream.'
        },
        '1.1.0': {
            isUpdate: true,
            title: "What's New in v1.1.0",
            sections: [
                {
                    heading: 'Piper TTS Engine',
                    content: 'Added Piper as a local text-to-speech engine that runs entirely in-browser with no external service required. Choose from multiple downloadable voices.'
                },
                {
                    heading: 'TTS Max Characters',
                    content: 'Added a max character limit setting for TTS messages to keep alert readouts concise.'
                },
                {
                    heading: 'OBS Mode Improvements',
                    content: 'Native browser dialogs have been replaced with custom modals that work reliably inside OBS browser sources on all operating systems.'
                },
                {
                    heading: 'Settings Reorganization',
                    content: 'The settings menu has been restructured for a cleaner workflow.'
                },
                {
                    heading: 'Hype Meter Tab',
                    content: 'Hype Meter settings have been moved out of Screen Takeover into their own dedicated tab under Widgets.'
                },
                {
                    heading: 'Getting Started Guide',
                    content: 'Updated the Getting Started tab with clearer OBS setup instructions including Export/Import steps and how to use the Interact window.'
                },
                {
                    heading: 'Bug Fixes UX improvements',
                    content: 'Many bugs fixed. Lots of UX changes.'
                }
            ]
        },
        '1.2.0': {
            isUpdate: true,
            title: "What's New in v1.2.0",
            sections: [
                {
                    heading: 'Local Currency Support',
                    content: 'Display zap amounts in USD, EUR, GBP, and more across all alerts, widgets, and donation pages. Exchange rates update automatically.'
                },
                {
                    heading: 'Cross-Tab Sync Overhaul',
                    content: 'Unified pub/sub system replaces scattered localStorage polling. Settings, queue commands, and zap events now sync reliably across all browser sources.'
                },
                {
                    heading: 'Architecture Refactor',
                    content: 'Major internal rewrite — centralized constants, unified zap data flow, widget base class, settings decomposition, and session lifecycle management. Everything is faster and more stable.'
                },
                {
                    heading: 'Alert Display Moved',
                    content: 'The main alert display now runs from its own dedicated page (alerts.html) instead of sharing the app page. Update your alert browser source URL from Widget Links if you set up manually.'
                }
            ]
        }
    },

    /**
     * Initialize the welcome modal system
     */
    init() {
        this.modal = document.getElementById('welcome-modal');
        if (!this.modal) {
            console.error('Welcome modal element not found');
            return;
        }

        this.bindEvents();
        this.checkAndShow();
    },

    /**
     * Bind modal events
     */
    bindEvents() {
        const getStartedBtn = document.getElementById('welcome-get-started');

        if (getStartedBtn) {
            getStartedBtn.addEventListener('click', () => this.close());
        }

        // Close on backdrop click
        this.modal.addEventListener('click', (e) => {
            if (e.target === this.modal) {
                this.close();
            }
        });

        // Close on Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !this.modal.classList.contains('hidden')) {
                this.close();
            }
        });
    },

    /**
     * Check if the welcome modal should be shown and display it
     */
    checkAndShow() {
        const currentVersion = Config.APP_VERSION;
        const seenVersion = localStorage.getItem(this.STORAGE_KEY);

        if (seenVersion === null) {
            // First visit — mark as seen without showing (no settings cog on app page)
            this.markAsSeen(currentVersion);
        } else if (seenVersion !== currentVersion) {
            // Returning user with outdated version — silently update
            this.markAsSeen(currentVersion);
        }
    },

    /**
     * Show the welcome modal with version-specific content
     * @param {string} version - The version to show content for
     * @param {boolean} isFirstVisit - Whether this is the user's first visit ever
     */
    show(version, isFirstVisit) {
        const content = this.versionContent[version];
        if (!content) {
            console.warn(`No welcome content defined for version ${version}`);
            // Mark as seen anyway to prevent repeated checks
            this.markAsSeen(version);
            return;
        }

        // Render the content
        this.renderContent(content, version, isFirstVisit);

        // Show the modal
        this.modal.classList.remove('hidden');
    },

    /**
     * Render the modal content
     * @param {object} content - The version content object
     * @param {string} version - The version string
     * @param {boolean} isFirstVisit - Whether this is the user's first visit
     */
    renderContent(content, version, isFirstVisit) {
        const titleEl = document.getElementById('welcome-title');
        const bodyEl = document.getElementById('welcome-body');
        const buttonEl = document.getElementById('welcome-get-started');

        if (titleEl) {
            if (!content.isUpdate) {
                titleEl.innerHTML = '<div class="welcome-brand">' +
                    '<div class="brand-title" data-text="' + this.escapeHtml(content.title) + '">' + this.escapeHtml(content.title) + '</div>' +
                    '<div class="brand-slogan">ZAPS ON STREAM</div>' +
                    '</div>';
            } else {
                titleEl.innerHTML = '<h3>' + this.escapeHtml(content.title) + '</h3>';
            }
        }

        if (buttonEl) {
            buttonEl.textContent = content.isUpdate ? 'Got It!' : 'Get Started';
        }

        // Hide "Learn more" link on update modals (only relevant for first-visit welcome)
        const learnMoreEl = this.modal.querySelector('.welcome-learn-more');
        if (learnMoreEl) {
            learnMoreEl.style.display = content.isUpdate ? 'none' : '';
        }

        if (bodyEl) {
            if (content.isUpdate && content.sections) {
                let html = '';
                for (const section of content.sections) {
                    html += '<div class="welcome-section">';
                    if (section.heading) html += `<h4>${this.escapeHtml(section.heading)}</h4>`;
                    if (section.content) html += `<p>${this.escapeHtml(section.content)}</p>`;
                    if (section.list && section.list.length > 0) {
                        html += '<ul>';
                        for (const item of section.list) html += `<li>${item}</li>`;
                        html += '</ul>';
                    }
                    html += '</div>';
                }
                bodyEl.innerHTML = html;
            } else {
                bodyEl.innerHTML =
                    '<p class="welcome-description">' + this.escapeHtml(content.description) + '</p>' +
                    '<div class="welcome-cog-hint">' +
                        '<div class="welcome-cog-icon">' +
                            '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
                                '<circle cx="12" cy="12" r="3"></circle>' +
                                '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
                            '</svg>' +
                        '</div>' +
                        '<p>Click the <strong>settings cog</strong> in the top-right corner to set up your accounts, customize alerts, and configure widgets.</p>' +
                    '</div>';
            }
        }
    },

    /**
     * Close the modal and mark current version as seen
     */
    close() {
        this.modal.classList.add('hidden');
        this.markAsSeen(Config.APP_VERSION);
    },

    /**
     * Mark a version as seen in localStorage
     * @param {string} version - The version to mark as seen
     */
    markAsSeen(version) {
        localStorage.setItem(this.STORAGE_KEY, version);
    },

    /**
     * Reset the seen version (useful for testing)
     */
    reset() {
        localStorage.removeItem(this.STORAGE_KEY);
    },

    /**
     * Force show the welcome modal (useful for "What's New" menu item)
     */
    forceShow() {
        this.show(Config.APP_VERSION, false);
    },

    /**
     * Escape HTML to prevent XSS
     * @param {string} text - Text to escape
     * @returns {string} Escaped text
     */
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
};

// Make available globally
window.Welcome = Welcome;
