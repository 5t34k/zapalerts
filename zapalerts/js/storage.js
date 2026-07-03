/**
 * Storage management for settings (localStorage)
 */

const Storage = {
    STORAGE_KEY: CONSTANTS.STORAGE_KEYS.SETTINGS,
    _settingsSyncTimer: null,

    /**
     * Default settings
     */
    defaults: {
        version: 1,
        relays: [
            { url: 'wss://relay.primal.net', enabled: true },
            { url: 'wss://relay.damus.io', enabled: true },
            { url: 'wss://nos.lol', enabled: true }
        ],

        monitoringMode: 'accounts', // 'accounts' or 'events'

        monitoredPubkeys: [],

        monitoredEvents: [],

        alertTiers: [
            {
                id: 'tier-default',
                name: 'Default',
                minSats: 0,
                maxSats: Infinity,
                enabled: true,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 38,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    senderColor: '#00BFFF',
                    amountColor: '#FFD700',
                    messageColor: '#FFFFFF',
                    messageFontSize: 20,
                    textShadow: '2px 2px 4px rgba(0,0,0,0.8)',
                    position: 'top-left',
                    customPosition: { x: 50, y: 50 },
                    textTemplate: '{sender} zapped {amount}!',
                    messageTemplate: '"{message}"'
                },
                sender: {
                    showProfilePicture: true,
                    pictureSize: 52,
                    picturePosition: 'above'
                },
                animation: {
                    entrance: 'bounceIn',
                    exit: 'fadeOut',
                    entranceDuration: 500,
                    exitDuration: 500,
                    easing: 'ease-out'
                },
                timing: {
                    displayDuration: 5000,
                    textDelay: 0
                },
                media: {
                    image: null,
                    imageUrl: null,
                    imagePosition: 'above',
                    sound: null,
                    soundUrl: null,
                    soundVolume: 80
                },
                tts: {
                    enabled: false,
                    textTemplate: '{sender} zapped {amount}. {message}'
                }
            }
        ],

        specialConditions: {
            palindrome: {
                enabled: false,
                mode: 'override',
                minSats: 100,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 44,
                    fontWeight: 'bold',
                    fontColor: '#FFD700',
                    senderColor: '#FF6B6B',
                    amountColor: '#4ECDC4',
                    messageColor: '#FFFFFF',
                    messageFontSize: 22,
                    textShadow: '0 0 10px #FFD700, 2px 2px 4px rgba(0,0,0,0.8)',
                    position: 'top-left',
                    customPosition: { x: 50, y: 50 },
                    textTemplate: 'PALINDROME! {sender} zapped {amount}!',
                    messageTemplate: '"{message}"'
                },
                sender: {
                    showProfilePicture: true,
                    pictureSize: 64,
                    picturePosition: 'above'
                },
                animation: {
                    entrance: 'zoomIn',
                    exit: 'zoomOut',
                    entranceDuration: 600,
                    exitDuration: 600,
                    easing: 'ease-out'
                },
                timing: {
                    displayDuration: 7000,
                    textDelay: 0
                },
                media: {
                    image: null,
                    imageUrl: null,
                    imagePosition: 'background',
                    sound: null,
                    soundUrl: null,
                    soundVolume: 100
                },
                tts: {
                    enabled: false,
                    textTemplate: 'Palindrome! {sender} zapped {amount}. {message}'
                }
            },
            milestones: {
                enabled: false,
                amounts: [10000, 50000, 100000, 500000, 1000000],
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 48,
                    fontWeight: 'bold',
                    fontColor: '#FFD700',
                    senderColor: '#FF6B6B',
                    amountColor: '#4ECDC4',
                    messageColor: '#FFFFFF',
                    messageFontSize: 24,
                    textShadow: '0 0 15px #FFD700, 2px 2px 4px rgba(0,0,0,0.8)',
                    position: 'top-left',
                    customPosition: { x: 50, y: 50 },
                    textTemplate: 'MILESTONE! {amount} reached!',
                    messageTemplate: ''
                },
                sender: {
                    showProfilePicture: false,
                    pictureSize: 64,
                    picturePosition: 'above'
                },
                animation: {
                    entrance: 'zoomIn',
                    exit: 'zoomOut',
                    entranceDuration: 800,
                    exitDuration: 600,
                    easing: 'ease-out'
                },
                timing: {
                    displayDuration: 8000,
                    textDelay: 0
                },
                media: {
                    image: null,
                    imageUrl: null,
                    imagePosition: 'background',
                    sound: null,
                    soundUrl: null,
                    soundVolume: 100
                },
                tts: {
                    enabled: false,
                    textTemplate: 'Milestone reached! {amount} total!'
                }
            },
            newTopZap: {
                enabled: false,
                mode: 'override',
                minSats: 1000,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 48,
                    fontWeight: 'bold',
                    fontColor: '#FFD700',
                    senderColor: '#FF6B6B',
                    amountColor: '#4ECDC4',
                    messageColor: '#FFFFFF',
                    messageFontSize: 24,
                    textShadow: '0 0 15px #FFD700, 2px 2px 4px rgba(0,0,0,0.8)',
                    position: 'top-left',
                    customPosition: { x: 50, y: 50 },
                    textTemplate: 'NEW TOP ZAP! {sender} zapped {amount}!',
                    messageTemplate: '"{message}"'
                },
                sender: {
                    showProfilePicture: true,
                    pictureSize: 72,
                    picturePosition: 'above'
                },
                animation: {
                    entrance: 'zoomIn',
                    exit: 'zoomOut',
                    entranceDuration: 700,
                    exitDuration: 600,
                    easing: 'ease-out'
                },
                timing: {
                    displayDuration: 8000,
                    textDelay: 0
                },
                media: {
                    image: null,
                    imageUrl: null,
                    imagePosition: 'background',
                    sound: null,
                    soundUrl: null,
                    soundVolume: 100
                },
                tts: {
                    enabled: false,
                    textTemplate: 'New top zap! {sender} zapped {amount}! {message}'
                }
            }
        },

        filter: {
            enabled: false,
            bannedWords: [],
            action: 'asterisks',
            muteTTSOnProfanity: true,
            bannedProfiles: [],
            bannedProfileAction: 'block', // 'block' or 'anonymize'
            bannedProfileReplacementName: 'Blocked'
        },

        globalSettings: {
            minimumZapSats: 0,
            chromaKeyColor: '#00FF00',
            transparentBackground: true,
            replayMode: 'full',
            tts: {
                engine: 'piper',     // 'piper' or 'browser' (speechSynthesis)
                voice: 'default',
                volume: 100,
                rate: 1,             // speechSynthesis only
                pitch: 1,            // speechSynthesis only
                maxDuration: 10,
                maxCharacters: 0   // 0 = unlimited
            }
        },

        queue: {
            delayBetweenAlerts: 500,
            maxQueueSize: 5000,
            sortMode: 'fifo' // 'fifo' (oldest first) or 'value' (highest value first)
        },

        testMode: {
            listenToAllZaps: false,
            logTestZaps: false
        },

        currency: {
            displayCurrency: 'sats',
            fiatTolerance: 5,
            quickAmountsSats: [1000, 10000, 21000, 50000, 100000],
            quickAmountsFiat: [1, 5, 10, 25, 50],
        },

        widgets: {
            counter: {
                textTemplate: 'Total: {amount}',
                showZapCount: false,
                countTemplate: '{amount} ({count} zaps)',
                countAnimation: true,
                animationDuration: 1000,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 48,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    amountColor: '#FFD700',
                    textShadow: '2px 2px 4px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 200,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            ticker: {
                scrollSpeed: 50,
                scrollDirection: 'right-to-left',
                entryTemplate: '{sender} zapped {amount}',
                separator: ' \u26A1 ',
                maxEntries: 20,
                minSats: 0,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 24,
                    fontWeight: 'normal',
                    fontColor: '#FFFFFF',
                    senderColor: '#00BFFF',
                    amountColor: '#FFD700',
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 600,
                    fixedHeight: 60,
                    padding: 10,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            topZap: {
                minSats: 0,
                textTemplate: 'Top Zap: {sender} - {amount}',
                showProfilePicture: true,
                pictureSize: 48,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 32,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    senderColor: '#00BFFF',
                    amountColor: '#FFD700',
                    textShadow: '2px 2px 4px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 100,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            topZapper: {
                minSats: 0,
                textTemplate: 'Top Zapper: {sender} - {amount}',
                showProfilePicture: true,
                pictureSize: 48,
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 32,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    senderColor: '#00BFFF',
                    amountColor: '#FFD700',
                    textShadow: '2px 2px 4px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 100,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            leaderboard: {
                positions: 5,
                showProfilePictures: true,
                showAmounts: true,
                showRankNumbers: true,
                headerText: 'Zap Leaderboard',
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 20,
                    fontWeight: 'normal',
                    fontColor: '#FFFFFF',
                    nameColor: '#00BFFF',
                    amountColor: '#FFD700',
                    rankColor: '#AAAAAA',
                    headerFontSize: 28,
                    headerColor: '#FFFFFF',
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent',
                    rowBackground: 'rgba(0,0,0,0.3)',
                    rowSpacing: 4,
                    pictureSize: 36
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 300,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            allZappers: {
                showProfilePictures: true,
                pictureSize: 36,
                layout: 'flow',
                // Grid-specific settings
                grid: {
                    maxColumns: 3,
                    maxRows: 5,
                    fillDirection: 'rows', // 'rows' (left to right) or 'columns' (top to bottom)
                    sizeMode: 'grow' // 'grow' or 'fixed'
                },
                // Title settings
                title: {
                    enabled: false,
                    text: 'All Zappers',
                    fontSize: 24,
                    fontColor: '#FFFFFF',
                    fontFamily: 'Arial, sans-serif',
                    alignment: 'center',
                    bold: true,
                    italic: false,
                    textShadow: true,
                    marginBottom: 16
                },
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 16,
                    fontWeight: 'normal',
                    fontColor: '#FFFFFF',
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                tiers: [
                    { minSats: 0, maxSats: 999, color: '#FFFFFF', fontSize: 14, fontWeight: 'normal', glow: false },
                    { minSats: 1000, maxSats: 9999, color: '#FFD700', fontSize: 16, fontWeight: 'bold', glow: false },
                    { minSats: 10000, maxSats: Infinity, color: '#FF6B6B', fontSize: 18, fontWeight: 'bold', glow: true }
                ],
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 500,
                    fixedHeight: 300,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            target: {
                goalAmount: 100000,
                startingAmount: 0,
                showValues: true,
                showPercentage: true,
                textTemplate: '{current} / {goal}',
                barStyle: 'rounded',
                barHeight: 40,
                fillColor: '#FFD700',
                backgroundColor: '#333333',
                borderColor: '#555555',
                afterReached: 'overshoot',
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 24,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    amountColor: '#FFD700',
                    percentColor: '#FFFFFF',
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 120,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            takeover: {
                thresholds: [
                    { minSats: 10000, effect: 'flash', color: '#FFD700', duration: 3, text: '', soundUrl: '', soundVolume: 80, imageUrl: '', imageSize: 0, spotlight: false },
                    { minSats: 50000, effect: 'confetti', color: '#FF6B6B', duration: 5, text: '', soundUrl: '', soundVolume: 80, imageUrl: '', imageSize: 0, spotlight: true }
                ],
                hypeEffect: {
                    effect: 'confetti',
                    color: '#FFD700',
                    duration: 5,
                    text: '',
                    soundUrl: '',
                    soundVolume: 80,
                    imageUrl: '',
                    imageSize: 0
                }
            },
            hypemeter: {
                enabled: true,
                goalSats: 100000,
                resetOnFill: true,
                titleText: '',
                textTemplate: '{current} / {goal}',
                barHeight: 40,
                barRadius: 4,
                fillColor: '#FFD700',
                fillGradient: true,
                fillGradientEnd: '#FF6B6B',
                trackColor: '#333333',
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 20,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    titleFontFamily: 'Arial, sans-serif',
                    titleFontSize: 24,
                    titleFontWeight: 'bold',
                    titleColor: '#FFFFFF',
                    titleTextShadow: '1px 1px 2px rgba(0,0,0,0.8)'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 80,
                    padding: 10,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            poll: {
                defaultDuration: 120,
                instructionsText: 'Send a zap with a keyword in the message to vote!',
                showVoters: false,
                showVoterNames: true,
                showVoterPictures: true,
                maxVotersPerOption: 50,
                barHeight: 40,
                barStyle: 'rounded',
                barColors: ['#4FC3F7', '#FF7043', '#66BB6A', '#AB47BC', '#FFD54F', '#EF5350', '#26C6DA', '#EC407A'],
                winnerTemplate: '{option} wins with {votes}!',
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 20,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    optionNameColor: '#FFFFFF',
                    voteColor: '#FFFFFF',
                    timerColor: '#FF4444',
                    headerColor: '#FFFFFF',
                    headerFontSize: 32,
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent'
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 500,
                    fixedHeight: 400,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            },
            auction: {
                defaultDuration: 120,
                mode: 'cumulative',
                leaderboardPositions: 5,
                showAmounts: true,
                winnerTemplate: '{winner} wins with {amount}!',
                headerText: 'Zap Auction',
                style: {
                    fontFamily: 'Arial, sans-serif',
                    fontSize: 24,
                    fontWeight: 'bold',
                    fontColor: '#FFFFFF',
                    nameColor: '#00BFFF',
                    amountColor: '#FFD700',
                    timerColor: '#FF4444',
                    headerColor: '#FFFFFF',
                    headerFontSize: 28,
                    textShadow: '1px 1px 2px rgba(0,0,0,0.8)',
                    background: 'transparent',
                    rowBackground: 'rgba(0,0,0,0.3)',
                    rowSpacing: 4
                },
                backgroundBox: {
                    enabled: false,
                    sizeMode: 'auto',
                    fixedWidth: 400,
                    fixedHeight: 300,
                    padding: 20,
                    backgroundColor: '#000000',
                    backgroundImage: null,
                    backgroundImageUrl: '',
                    borderEnabled: false,
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: '#FFFFFF',
                    borderRadius: 8
                }
            }
        }
    },

    /**
     * Load settings from localStorage
     */
    load() {
        try {
            const stored = localStorage.getItem(this.STORAGE_KEY);
            if (stored) {
                // Parse with Infinity handling
                const parsed = JSON.parse(stored, (key, value) => {
                    if (value === 'Infinity') return Infinity;
                    return value;
                });
                // Merge with defaults to ensure all fields exist
                // Saved values take priority over defaults
                const settings = Utils.deepMerge(this.defaults, parsed);

                // Migration: move per-tier TTS settings to global
                this._migrateTTSToGlobal(settings);

                // Migration: remove hardcoded " sats" from templates
                this._migrateTemplates(settings);

                return settings;
            }
        } catch (error) {
            console.error('Failed to load settings:', error);
        }
        return Utils.deepClone(this.defaults);
    },

    /**
     * Migrate per-tier TTS settings (voice, rate, pitch, volume, maxDuration)
     * to globalSettings.tts. Only runs once — detects old format by checking
     * if any tier still has the 'voice' key in its tts config.
     */
    _migrateTTSToGlobal(settings) {
        // Check if migration is needed: old format has 'voice' key in per-tier tts
        const firstTier = settings.alertTiers?.[0];
        if (!firstTier?.tts?.voice) return; // Already migrated or fresh install

        console.log('TTS settings migrated to global configuration');

        // Copy first tier's TTS settings to global (as the most likely actively configured one)
        const tierTts = firstTier.tts;
        const globalTts = settings.globalSettings.tts;

        if (tierTts.voice && tierTts.voice !== 'default') globalTts.voice = tierTts.voice;
        if (tierTts.rate !== undefined && tierTts.rate !== 1) globalTts.rate = tierTts.rate;
        if (tierTts.pitch !== undefined && tierTts.pitch !== 1) globalTts.pitch = tierTts.pitch;
        if (tierTts.volume !== undefined && tierTts.volume !== 100) globalTts.volume = tierTts.volume;
        if (tierTts.maxDuration !== undefined && tierTts.maxDuration !== 10) globalTts.maxDuration = tierTts.maxDuration;

        // Strip old per-tier TTS fields (keep only enabled + textTemplate)
        const stripOldTtsFields = (tts) => {
            if (!tts) return;
            delete tts.voice;
            delete tts.rate;
            delete tts.pitch;
            delete tts.volume;
            delete tts.maxDuration;
        };

        for (const tier of settings.alertTiers || []) {
            stripOldTtsFields(tier.tts);
        }
        const sc = settings.specialConditions;
        if (sc) {
            stripOldTtsFields(sc.palindrome?.tts);
            stripOldTtsFields(sc.milestones?.tts);
            stripOldTtsFields(sc.newTopZap?.tts);
        }

        // Save migrated settings
        this.save(settings);
    },

    /**
     * Migrate templates to remove hardcoded " sats" — the {amount} token
     * now includes the unit via Utils.formatAmount(). Runs once per settings blob.
     */
    _migrateTemplates(settings) {
        if (settings._templatesMigrated) return;

        const pattern = /\{amount\}\s+sats|\{current\}(.*?)\{goal\}\s+sats|\{votes\}\s+sats/gi;

        const migrate = (str) => {
            if (!str || typeof str !== 'string') return str;
            return str
                .replace(/\{amount\}\s+sats/gi, '{amount}')
                .replace(/(\{current\}.*?\{goal\})\s+sats/gi, '$1')
                .replace(/\{votes\}\s+sats/gi, '{votes}');
        };

        // Migrate alert tier templates
        for (const tier of settings.alertTiers || []) {
            if (tier.style) tier.style.textTemplate = migrate(tier.style.textTemplate);
            if (tier.tts) tier.tts.textTemplate = migrate(tier.tts.textTemplate);
        }

        // Migrate special condition templates
        const sc = settings.specialConditions;
        if (sc) {
            for (const key of ['palindrome', 'milestones', 'newTopZap']) {
                const cond = sc[key];
                if (cond?.style) cond.style.textTemplate = migrate(cond.style.textTemplate);
                if (cond?.tts) cond.tts.textTemplate = migrate(cond.tts.textTemplate);
            }
        }

        // Migrate widget templates
        const w = settings.widgets;
        if (w) {
            if (w.counter) {
                w.counter.textTemplate = migrate(w.counter.textTemplate);
                w.counter.countTemplate = migrate(w.counter.countTemplate);
            }
            if (w.ticker) w.ticker.entryTemplate = migrate(w.ticker.entryTemplate);
            if (w.topZap) w.topZap.textTemplate = migrate(w.topZap.textTemplate);
            if (w.topZapper) w.topZapper.textTemplate = migrate(w.topZapper.textTemplate);
            if (w.target) w.target.textTemplate = migrate(w.target.textTemplate);
            if (w.hypemeter) w.hypemeter.textTemplate = migrate(w.hypemeter.textTemplate);
            if (w.poll) w.poll.winnerTemplate = migrate(w.poll.winnerTemplate);
            if (w.auction) w.auction.winnerTemplate = migrate(w.auction.winnerTemplate);
        }

        settings._templatesMigrated = true;
        this.save(settings);
    },

    /**
     * Save settings to localStorage
     */
    save(settings) {
        try {
            // Handle Infinity serialization for maxSats
            const toSave = JSON.stringify(settings, (key, value) => {
                if (value === Infinity) return 'Infinity';
                return value;
            });
            localStorage.setItem(this.STORAGE_KEY, toSave);

            // Signal other instances (debounced so rapid saves coalesce)
            clearTimeout(this._settingsSyncTimer);
            this._settingsSyncTimer = setTimeout(() => {
                SyncBus.publish('settings-sync', Date.now());
            }, CONSTANTS.STORAGE_SYNC_DEBOUNCE);

            return true;
        } catch (error) {
            console.error('Failed to save settings:', error);
            return false;
        }
    },

    /**
     * Reset settings to defaults
     */
    reset() {
        localStorage.removeItem(this.STORAGE_KEY);
        return Utils.deepClone(this.defaults);
    },

    /**
     * Export settings as JSON string
     */
    export(settings) {
        return JSON.stringify(settings, (key, value) => {
            if (value === Infinity) return 'Infinity';
            return value;
        }, 2);
    },

    /**
     * Import settings from JSON string
     */
    import(jsonString) {
        try {
            const parsed = JSON.parse(jsonString, (key, value) => {
                if (value === 'Infinity') return Infinity;
                return value;
            });
            // Validate basic structure
            if (!parsed.relays || !parsed.alertTiers) {
                throw new Error('Invalid settings format');
            }
            return Utils.deepMerge(this.defaults, parsed);
        } catch (error) {
            console.error('Failed to import settings:', error);
            return null;
        }
    }
};

// Make available globally
window.Storage = Storage;
