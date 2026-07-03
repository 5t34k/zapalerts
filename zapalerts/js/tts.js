/**
 * Text-to-Speech module — dual-mode
 *
 * Supports two engines:
 *   1. 'browser' — Web Speech API (speechSynthesis), the default
 *   2. 'piper'   — Piper TTS via WebAssembly (lazy-loaded), for OBS/Linux/quality
 *
 * Global TTS settings live in globalSettings.tts.
 * Per-tier config only has 'enabled' and 'textTemplate'.
 */

const TTS = {
    // Browser engine state
    synth: null,
    voices: [],
    voicesLoaded: false,
    currentUtterance: null,

    // Piper engine state
    piperLoaded: false,
    piperLoading: false,
    piperEngine: null,
    _piperLoadPromise: null,

    // Current engine: 'browser' or 'piper'
    engine: 'piper',

    // Current audio element (for stop functionality)
    currentAudio: null,
    currentBlobUrl: null,

    // Pre-generated audio cache for queue pre-warming (keyed by text)
    _preparedAudio: new Map(),

    // Available Piper voices (US English — only IDs present in PATH_MAP)
    PIPER_VOICES: [
        { id: 'en_US-lessac-medium', name: 'Lessac (Female)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-amy-medium', name: 'Amy (Female)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-joe-medium', name: 'Joe (Male)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-ryan-medium', name: 'Ryan (Male)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-kusal-medium', name: 'Kusal (Male)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-kristin-medium', name: 'Kristin (Female)', quality: 'medium', size: '63 MB' },
        { id: 'en_US-hfc_female-medium', name: 'HFC Female', quality: 'medium', size: '63 MB' },
        { id: 'en_US-hfc_male-medium', name: 'HFC Male', quality: 'medium', size: '63 MB' },
        { id: 'en_US-amy-low', name: 'Amy Low (Female)', quality: 'low', size: '63 MB' },
        { id: 'en_US-kathleen-low', name: 'Kathleen Low (Female)', quality: 'low', size: '63 MB' },
        { id: 'en_US-danny-low', name: 'Danny Low (Male)', quality: 'low', size: '63 MB' },
        { id: 'en_US-ryan-low', name: 'Ryan Low (Male)', quality: 'low', size: '63 MB' }
    ],

    /**
     * Initialize TTS
     * @param {string} engine - 'browser' or 'piper'
     */
    init(engine) {
        this.engine = engine || 'browser';

        // Always init browser speech synthesis (needed for voice list even if not active)
        if ('speechSynthesis' in window) {
            this.synth = window.speechSynthesis;
            this._loadBrowserVoices();
            if (this.synth.onvoiceschanged !== undefined) {
                this.synth.onvoiceschanged = () => this._loadBrowserVoices();
            }
        }

        // If piper engine requested, start lazy loading
        if (this.engine === 'piper') {
            this._loadPiper();
        }

        return true;
    },

    /**
     * Switch TTS engine at runtime
     * @param {string} engine - 'browser' or 'piper'
     */
    async setEngine(engine) {
        this.engine = engine;
        this.stop();
        this._preparedAudio.clear();

        if (engine === 'piper' && !this.piperLoaded) {
            await this._loadPiper();
        }
    },

    // ──────────────────────────────────────────────────────────────
    // Voice listing
    // ──────────────────────────────────────────────────────────────

    /**
     * Get available voices for the current engine
     * @returns {Array} Voice objects
     */
    getVoices() {
        if (this.engine === 'piper') {
            return this.PIPER_VOICES;
        }
        if (!this.synth) return [];
        if (!this.voicesLoaded) this._loadBrowserVoices();
        return this.voices;
    },

    /**
     * Get a browser voice by name or return default
     */
    getBrowserVoice(voiceName) {
        if (!voiceName || voiceName === 'default') {
            return this.voices.find(v => v.default) || this.voices[0];
        }
        return this.voices.find(v => v.name === voiceName) || this.voices[0];
    },

    // ──────────────────────────────────────────────────────────────
    // Speaking
    // ──────────────────────────────────────────────────────────────

    /**
     * Speak text using the current engine and global settings
     * @param {string} text - Text to speak
     * @param {object} globalTts - Global TTS config (from globalSettings.tts)
     * @returns {Promise<void>}
     */
    async speak(text, globalTts = {}) {
        if (!text) return;

        this.stop();

        if (this.engine === 'piper') {
            return this._speakPiper(text, globalTts);
        }
        return this._speakBrowser(text, globalTts);
    },

    /**
     * Speak an alert using global settings + tier config
     * @param {object} alertData - The alert data
     * @param {object} tierTts - Per-tier TTS config (enabled, textTemplate)
     * @param {object} globalTts - Global TTS config (engine, voice, volume, etc.)
     * @returns {Promise<void>}
     */
    async speakAlert(alertData, tierTts, globalTts) {
        if (!tierTts?.enabled) return;

        const template = tierTts.textTemplate || globalTts?.textTemplate ||
                         '{sender} zapped {amount}. {message}';
        const text = this.buildText(template, alertData, globalTts?.maxCharacters);
        if (!text) return;

        // Check if we have pre-generated audio for this text (queue pre-warming)
        const cached = this._preparedAudio.get(text);
        if (cached) {
            this._preparedAudio.delete(text);
            try {
                await AudioEngine.playBlob(cached.blob, (globalTts?.volume ?? 100) / 100);
                return;
            } catch (e) {
                // Fall through to normal speak
            }
        }

        await this.speak(text, globalTts || {});
    },

    /**
     * Pre-generate TTS audio for an alert (queue pre-warming)
     * Only works with Piper engine. Browser speech can't be pre-generated.
     * @param {object} alertData - The alert data
     * @param {object} tierTts - Per-tier TTS config
     * @param {object} globalTts - Global TTS config
     */
    async prepareAlert(alertData, tierTts, globalTts) {
        if (!tierTts?.enabled) return;
        const effectiveEngine = globalTts?.engine || this.engine;
        if (effectiveEngine !== 'piper' || !this.piperLoaded) return;

        const template = tierTts.textTemplate || globalTts?.textTemplate ||
                         '{sender} zapped {amount}. {message}';
        const text = this.buildText(template, alertData, globalTts?.maxCharacters);
        if (!text || this._preparedAudio.has(text)) return;

        try {
            const wav = await this._piperPredict(text, globalTts?.voice);
            if (wav) {
                this._preparedAudio.set(text, { blob: wav, timestamp: Date.now() });
            }
        } catch (e) {
            console.warn('TTS: Failed to pre-generate audio', e);
        }

        // Evict old entries
        if (this._preparedAudio.size > CONSTANTS.MAX_TTS_PREPARED) {
            const oldest = [...this._preparedAudio.entries()]
                .sort((a, b) => a[1].timestamp - b[1].timestamp)[0];
            if (oldest) {
                this._preparedAudio.delete(oldest[0]);
            }
        }
    },

    /**
     * Prepare TTS audio without playing it. Returns a "prepared" object
     * that can be played later via playPreparedAlert().
     * For Piper: runs inference now so playback is instant.
     * For browser: just packages the text + settings.
     * @param {object} alertData - The alert data
     * @param {object} tierTts - Per-tier TTS config (enabled, textTemplate)
     * @param {object} globalTts - Global TTS config
     * @returns {Promise<object|null>} Prepared audio object, or null
     */
    async prepareAlertAudio(alertData, tierTts, globalTts) {
        if (!tierTts?.enabled) return null;

        const template = tierTts.textTemplate || globalTts?.textTemplate ||
                         '{sender} zapped {amount}. {message}';
        const text = this.buildText(template, alertData, globalTts?.maxCharacters);
        if (!text) return null;

        // Check pre-warmed cache first (from queue pre-warming)
        const cached = this._preparedAudio.get(text);
        if (cached) {
            this._preparedAudio.delete(text);
            return { engine: 'piper', blob: cached.blob, volume: (globalTts?.volume ?? 100) / 100, maxDuration: globalTts?.maxDuration };
        }

        const effectiveEngine = globalTts?.engine || this.engine;
        if (effectiveEngine === 'piper') {
            // On-demand Piper load if hub says piper but we never started loading
            if (!this.piperLoaded && !this._piperLoadPromise) {
                console.log('TTS: On-demand Piper load triggered by alert');
                this._loadPiper();
            }
            if (!this.piperLoaded && this._piperLoadPromise) {
                await this._piperLoadPromise;
            }
            if (!this.piperLoaded) {
                console.error('TTS: Piper failed to load — no TTS will play. Check console for import errors.');
                return null;
            }
            try {
                const wav = await this._piperPredict(text, globalTts?.voice);
                if (wav) {
                    return { engine: 'piper', blob: wav, volume: (globalTts?.volume ?? 100) / 100, maxDuration: globalTts?.maxDuration };
                }
                console.error('TTS: Piper predict returned no audio (voice:', globalTts?.voice, ')');
                return null;
            } catch (e) {
                console.error('TTS: Piper predict failed (voice:', globalTts?.voice, ')', e);
                return null;
            }
        }

        // Browser engine — nothing to pre-generate, return text + settings
        return { engine: 'browser', text, globalTts: globalTts || {} };
    },

    /**
     * Play a previously prepared TTS result from prepareAlertAudio().
     * @param {object} prepared - Prepared audio object
     * @returns {Promise<void>}
     */
    async playPreparedAlert(prepared) {
        if (!prepared) return;
        this.stop();

        if (prepared.engine === 'piper' && prepared.blob) {
            let maxDurationTimeout = null;
            const playPromise = AudioEngine.playBlob(prepared.blob, prepared.volume);
            if (prepared.maxDuration && prepared.maxDuration > 0) {
                maxDurationTimeout = setTimeout(() => {
                    console.log(`TTS cut off after ${prepared.maxDuration} seconds`);
                    this.stop();
                }, prepared.maxDuration * 1000);
            }
            await playPromise;
            if (maxDurationTimeout) clearTimeout(maxDurationTimeout);
        } else if (prepared.engine === 'browser') {
            await this._speakBrowser(prepared.text, prepared.globalTts);
        }
    },

    /**
     * Stop current speech / audio playback
     */
    stop() {
        // Stop browser speech
        if (this.synth) {
            this.synth.cancel();
            this.currentUtterance = null;
        }
        // Stop Piper audio playing through AudioEngine
        if (typeof AudioEngine !== 'undefined') {
            AudioEngine.stop();
        }
        // Stop audio playback (HTMLAudioElement fallback)
        if (this.currentAudio) {
            this.currentAudio.pause();
            this.currentAudio.currentTime = 0;
            this.currentAudio = null;
        }
        if (this.currentBlobUrl) {
            URL.revokeObjectURL(this.currentBlobUrl);
            this.currentBlobUrl = null;
        }
    },

    /**
     * Check if TTS is currently speaking
     */
    isSpeaking() {
        if (this.currentAudio && !this.currentAudio.paused) return true;
        return this.synth ? this.synth.speaking : false;
    },

    /**
     * Check if TTS is supported (at least one engine available)
     */
    isSupported() {
        return 'speechSynthesis' in window || this.piperLoaded;
    },

    // ──────────────────────────────────────────────────────────────
    // Text building
    // ──────────────────────────────────────────────────────────────

    /**
     * Build TTS text from template and alert data
     * @param {string} template - Text template with {sender}, {amount}, {message} placeholders
     * @param {object} alertData - Alert data object
     * @param {number} [maxCharacters] - Max characters for the message portion only (0 = unlimited)
     */
    buildText(template, alertData, maxCharacters) {
        if (!template) return '';

        // Use filtered sender name if profanity was detected
        const senderName = alertData.filteredSenderName !== null && alertData.filteredSenderName !== undefined
            ? alertData.filteredSenderName
            : (alertData.senderProfile ? Profiles.getDisplayName(alertData.senderProfile) : 'Anonymous');

        let displayMessage = alertData.filteredMessage !== undefined
            ? alertData.filteredMessage
            : (alertData.message || '');

        // Truncate only the message portion to maxCharacters, breaking at last space
        if (maxCharacters && maxCharacters > 0 && displayMessage.length > maxCharacters) {
            const truncated = displayMessage.slice(0, maxCharacters);
            const lastSpace = truncated.lastIndexOf(' ');
            displayMessage = lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated;
        }

        const amountText = Utils.formatAmount(
            alertData.amountSats,
            alertData.fiatAmount ?? null,
            alertData.fiatCurrency ?? null
        );

        return template
            .replace('{sender}', senderName)
            .replace('{amount}', amountText)
            .replace('{message}', displayMessage);
    },

    // ──────────────────────────────────────────────────────────────
    // Browser (speechSynthesis) engine
    // ──────────────────────────────────────────────────────────────

    _loadBrowserVoices() {
        this.voices = this.synth.getVoices();
        this.voicesLoaded = this.voices.length > 0;
        if (this.voicesLoaded) {
            console.log(`TTS: Loaded ${this.voices.length} browser voices`);
        }
    },

    _speakBrowser(text, globalTts) {
        if (!this.synth) return Promise.resolve();

        return new Promise((resolve) => {
            this.stop();

            const utterance = new SpeechSynthesisUtterance(text);
            utterance.rate = globalTts.rate ?? 1;
            utterance.pitch = globalTts.pitch ?? 1;
            utterance.volume = (globalTts.volume ?? 100) / 100;

            const voice = this.getBrowserVoice(globalTts.voice);
            if (voice) utterance.voice = voice;

            // Max duration timeout
            let maxDurationTimeout = null;
            const maxDuration = globalTts.maxDuration;
            if (maxDuration && maxDuration > 0) {
                maxDurationTimeout = setTimeout(() => {
                    console.log(`TTS cut off after ${maxDuration} seconds`);
                    this.stop();
                }, maxDuration * 1000);
            }

            const cleanup = () => {
                if (maxDurationTimeout) clearTimeout(maxDurationTimeout);
                this.currentUtterance = null;
                resolve();
            };

            utterance.onend = cleanup;
            utterance.onerror = (event) => {
                console.error('TTS error:', event.error);
                cleanup();
            };

            this.currentUtterance = utterance;
            this.synth.speak(utterance);
        });
    },

    // ──────────────────────────────────────────────────────────────
    // Piper (WebAssembly) engine
    // ──────────────────────────────────────────────────────────────

    /**
     * Lazy-load the Piper TTS WebAssembly library from CDN.
     * Uses dynamic import() so the library's internal chunk imports resolve correctly.
     */
    async _loadPiper() {
        if (this.piperLoaded) return;
        // Return existing promise so all callers await the same load
        if (this._piperLoadPromise) return this._piperLoadPromise;

        this.piperLoading = true;
        this._piperLoadPromise = (async () => {
            try {
                const mod = await import('https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web@1.0.4/dist/piper-tts-web.js');
                this.piperEngine = mod;
                this.piperLoaded = true;
                console.log('TTS: Piper engine loaded');
            } catch (e) {
                console.error('TTS: Failed to load Piper engine', e);
            } finally {
                this.piperLoading = false;
                this._piperLoadPromise = null;
            }
        })();

        return this._piperLoadPromise;
    },

    /**
     * Run Piper TTS inference and return WAV blob
     * @param {string} text - Text to speak
     * @param {string} voiceId - Piper voice ID
     * @returns {Promise<Blob|null>}
     */
    async _piperPredict(text, voiceId) {
        if (!this.piperLoaded || !this.piperEngine) return null;

        if (!voiceId) return null;
        const voice = voiceId;
        let cleaned = this._replaceEmojis(text);
        cleaned = this._currencyToSpoken(cleaned);
        cleaned = this._stripNumberCommas(cleaned);
        const wav = await this.piperEngine.predict({
            text: cleaned,
            voiceId: voice
        });
        return wav;
    },

    /**
     * Currency symbol → spoken name map.
     * Each entry: { symbol, regex, major, minor, minorPer }
     */
    CURRENCY_SPOKEN_NAMES: {
        USD: { symbol: '$', major: 'dollars', minor: 'cents', minorPer: 100 },
        EUR: { symbol: '€', major: 'euros', minor: 'cents', minorPer: 100 },
        GBP: { symbol: '£', major: 'pounds', minor: 'pence', minorPer: 100 },
        CAD: { symbol: 'CA$', major: 'Canadian dollars', minor: 'cents', minorPer: 100 },
        AUD: { symbol: 'A$', major: 'Australian dollars', minor: 'cents', minorPer: 100 },
        JPY: { symbol: '¥', major: 'yen', minor: null, minorPer: 1 },
        CHF: { symbol: 'CHF', major: 'Swiss francs', minor: 'centimes', minorPer: 100 },
        BRL: { symbol: 'R$', major: 'reais', minor: 'centavos', minorPer: 100 },
        MXN: { symbol: 'MX$', major: 'Mexican pesos', minor: 'centavos', minorPer: 100 },
        INR: { symbol: '₹', major: 'rupees', minor: 'paise', minorPer: 100 },
        KRW: { symbol: '₩', major: 'won', minor: null, minorPer: 1 },
    },

    /**
     * Convert currency-formatted text like "$10" or "€5.50" to spoken words
     * for Piper TTS which can't handle currency symbols well.
     */
    _currencyToSpoken(text) {
        if (!text) return text;
        // Match patterns like $10, €5.50, ¥1000, £3, ₹500, R$25, etc.
        // Also handles Intl-formatted strings like "US$10.00", "CA$5"
        return text.replace(
            /(?:(?:US|CA|A|MX|R)?\$|€|£|¥|₹|₩|CHF)\s?[\d,]+(?:\.\d{1,2})?/g,
            (match) => {
                // Extract numeric part
                const numMatch = match.match(/([\d,]+(?:\.\d{1,2})?)/);
                if (!numMatch) return match;
                const numStr = numMatch[1].replace(/,/g, '');
                const num = parseFloat(numStr);
                if (isNaN(num)) return match;

                // Determine currency from symbol
                let info = null;
                if (match.includes('€')) info = this.CURRENCY_SPOKEN_NAMES.EUR;
                else if (match.includes('£')) info = this.CURRENCY_SPOKEN_NAMES.GBP;
                else if (match.includes('¥')) info = this.CURRENCY_SPOKEN_NAMES.JPY;
                else if (match.includes('₹')) info = this.CURRENCY_SPOKEN_NAMES.INR;
                else if (match.includes('₩')) info = this.CURRENCY_SPOKEN_NAMES.KRW;
                else if (match.startsWith('R$')) info = this.CURRENCY_SPOKEN_NAMES.BRL;
                else if (match.startsWith('MX$')) info = this.CURRENCY_SPOKEN_NAMES.MXN;
                else if (match.startsWith('CA$')) info = this.CURRENCY_SPOKEN_NAMES.CAD;
                else if (match.startsWith('A$')) info = this.CURRENCY_SPOKEN_NAMES.AUD;
                else if (match.includes('CHF')) info = this.CURRENCY_SPOKEN_NAMES.CHF;
                else if (match.includes('$')) info = this.CURRENCY_SPOKEN_NAMES.USD;

                if (!info) return match;

                // Build spoken form
                const whole = Math.floor(num);
                const frac = Math.round((num - whole) * 100);

                if (frac > 0 && info.minor) {
                    return `${whole} ${info.major} and ${frac} ${info.minor}`;
                }
                return `${whole} ${info.major}`;
            }
        );
    },

    /**
     * Strip commas from numbers for Piper TTS ("1,500" → "1500").
     */
    _stripNumberCommas(text) {
        if (!text) return text;
        return text.replace(/(\d),(\d)/g, '$1$2');
    },

    /**
     * Replace emoji characters with their spoken names for Piper TTS.
     * Covers the most commonly used emojis. Unknown emojis are stripped.
     */
    _replaceEmojis(text) {
        if (!text) return text;
        return text.replace(this._emojiRegex, (match) => {
            const name = this._EMOJI_NAMES[match];
            return name ? ` ${name} ` : ' ';
        }).replace(/\s{2,}/g, ' ').trim();
    },

    _emojiRegex: /(?:\u{1F600}|\u{1F601}|\u{1F602}|\u{1F603}|\u{1F604}|\u{1F605}|\u{1F606}|\u{1F607}|\u{1F608}|\u{1F609}|\u{1F60A}|\u{1F60B}|\u{1F60C}|\u{1F60D}|\u{1F60E}|\u{1F60F}|\u{1F610}|\u{1F611}|\u{1F612}|\u{1F613}|\u{1F614}|\u{1F615}|\u{1F616}|\u{1F617}|\u{1F618}|\u{1F619}|\u{1F61A}|\u{1F61B}|\u{1F61C}|\u{1F61D}|\u{1F61E}|\u{1F61F}|\u{1F620}|\u{1F621}|\u{1F622}|\u{1F623}|\u{1F624}|\u{1F625}|\u{1F626}|\u{1F627}|\u{1F628}|\u{1F629}|\u{1F62A}|\u{1F62B}|\u{1F62C}|\u{1F62D}|\u{1F62E}|\u{1F62F}|\u{1F630}|\u{1F631}|\u{1F632}|\u{1F633}|\u{1F634}|\u{1F635}|\u{1F636}|\u{1F637}|\u{1F641}|\u{1F642}|\u{1F643}|\u{1F644}|\u{1F910}|\u{1F911}|\u{1F912}|\u{1F913}|\u{1F914}|\u{1F915}|\u{1F916}|\u{1F917}|\u{1F920}|\u{1F921}|\u{1F922}|\u{1F923}|\u{1F924}|\u{1F925}|\u{1F927}|\u{1F928}|\u{1F929}|\u{1F92A}|\u{1F92B}|\u{1F92C}|\u{1F92D}|\u{1F92E}|\u{1F92F}|\u{1F970}|\u{1F971}|\u{1F972}|\u{1F973}|\u{1F974}|\u{1F975}|\u{1F976}|\u{1F978}|\u{1F979}|\u{1F97A}|\u{1F9D0}|\u{2764}\u{FE0F}?|\u{1F494}|\u{1F495}|\u{1F496}|\u{1F497}|\u{1F498}|\u{1F499}|\u{1F49A}|\u{1F49B}|\u{1F49C}|\u{1F49D}|\u{1F49E}|\u{1F49F}|\u{1F4AF}|\u{1F525}|\u{1F4A5}|\u{2B50}|\u{1F31F}|\u{1F4AB}|\u{26A1}|\u{1F389}|\u{1F38A}|\u{1F388}|\u{1F381}|\u{1F3C6}|\u{1F3C5}|\u{1F947}|\u{1F948}|\u{1F949}|\u{1F4B0}|\u{1F4B5}|\u{1F4B8}|\u{1F4B2}|\u{1F4B3}|\u{1F4B4}|\u{1F4B6}|\u{1F4B7}|\u{1F4B9}|\u{1F911}|\u{1F44D}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F44E}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F44F}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F64F}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F4AA}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{270C}\u{FE0F}?(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F918}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F919}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F91D}|\u{1F91E}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F91F}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F90C}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F90F}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F44A}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F44B}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F44C}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{261D}\u{FE0F}?(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F446}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F447}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F448}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F449}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{270A}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{270B}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F596}(?:\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF})?|\u{1F440}|\u{1F441}\u{FE0F}?|\u{1F480}|\u{1F383}|\u{1F47B}|\u{1F47D}|\u{1F916}|\u{1F4A9}|\u{1F47F}|\u{1F436}|\u{1F431}|\u{1F42F}|\u{1F981}|\u{1F434}|\u{1F984}|\u{1F42E}|\u{1F437}|\u{1F435}|\u{1F414}|\u{1F427}|\u{1F426}|\u{1F985}|\u{1F989}|\u{1F987}|\u{1F43A}|\u{1F40A}|\u{1F422}|\u{1F40D}|\u{1F432}|\u{1F409}|\u{1F433}|\u{1F42C}|\u{1F41F}|\u{1F420}|\u{1F421}|\u{1F419}|\u{1F41A}|\u{1F40C}|\u{1F41B}|\u{1F41C}|\u{1F41D}|\u{1F41E}|\u{1F577}\u{FE0F}?|\u{1F578}\u{FE0F}?|\u{1F339}|\u{1F33B}|\u{1F337}|\u{1F338}|\u{1F33A}|\u{1F33C}|\u{1F332}|\u{1F333}|\u{1F334}|\u{1F335}|\u{1F340}|\u{1F341}|\u{1F342}|\u{1F343}|\u{1F344}|\u{1F347}|\u{1F348}|\u{1F349}|\u{1F34A}|\u{1F34B}|\u{1F34C}|\u{1F34D}|\u{1F34E}|\u{1F34F}|\u{1F350}|\u{1F351}|\u{1F352}|\u{1F353}|\u{1F95D}|\u{1F345}|\u{1F346}|\u{1F33D}|\u{1F336}\u{FE0F}?|\u{1F955}|\u{1F954}|\u{1F360}|\u{1F35E}|\u{1F950}|\u{1F956}|\u{1F9C0}|\u{1F356}|\u{1F357}|\u{1F354}|\u{1F355}|\u{1F32D}|\u{1F32E}|\u{1F32F}|\u{1F959}|\u{1F373}|\u{1F958}|\u{1F372}|\u{1F35C}|\u{1F35D}|\u{1F35B}|\u{1F363}|\u{1F371}|\u{1F364}|\u{1F365}|\u{1F361}|\u{1F366}|\u{1F367}|\u{1F368}|\u{1F369}|\u{1F36A}|\u{1F382}|\u{1F370}|\u{1F36B}|\u{1F36C}|\u{1F36D}|\u{1F36E}|\u{1F36F}|\u{2615}|\u{1F375}|\u{1F376}|\u{1F37A}|\u{1F37B}|\u{1F37E}|\u{1F377}|\u{1F378}|\u{1F379}|\u{1F37C}|\u{1F95B}|\u{1F3E0}|\u{1F3E1}|\u{1F3E2}|\u{1F3EB}|\u{1F3E5}|\u{1F3EA}|\u{1F3ED}|\u{1F3F0}|\u{1F3E8}|\u{26EA}|\u{1F54C}|\u{1F680}|\u{2708}\u{FE0F}?|\u{1F6A2}|\u{1F697}|\u{1F695}|\u{1F68C}|\u{1F682}|\u{1F6B2}|\u{1F3B5}|\u{1F3B6}|\u{1F3B8}|\u{1F3B9}|\u{1F3BA}|\u{1F3BB}|\u{1F941}|\u{1F3A4}|\u{1F3A7}|\u{1F4F1}|\u{1F4BB}|\u{1F4FA}|\u{1F4F7}|\u{1F4F8}|\u{1F4F9}|\u{1F4FD}\u{FE0F}?|\u{1F4A1}|\u{1F526}|\u{1F4D6}|\u{1F4DA}|\u{1F4DD}|\u{270F}\u{FE0F}?|\u{1F4E7}|\u{1F4E8}|\u{1F4E9}|\u{1F4E6}|\u{1F5D3}\u{FE0F}?|\u{1F4C5}|\u{1F4C6}|\u{1F4C8}|\u{1F4C9}|\u{1F4CA}|\u{1F4CB}|\u{1F4CC}|\u{1F4CD}|\u{1F4CE}|\u{1F4CF}|\u{1F4D0}|\u{2702}\u{FE0F}?|\u{1F5C4}\u{FE0F}?|\u{1F5C3}\u{FE0F}?|\u{1F512}|\u{1F513}|\u{1F511}|\u{1F5DD}\u{FE0F}?|\u{1F528}|\u{1F527}|\u{1F529}|\u{1F6E0}\u{FE0F}?|\u{2699}\u{FE0F}?|\u{1F4A3}|\u{1F52B}|\u{1F52A}|\u{1F6E1}\u{FE0F}?|\u{1F6AC}|\u{26B0}\u{FE0F}?|\u{26B1}\u{FE0F}?|\u{1F3F3}\u{FE0F}?|\u{1F3F4}|\u{1F3C1}|\u{26A0}\u{FE0F}?|\u{2049}\u{FE0F}?|\u{2753}|\u{2754}|\u{2755}|\u{2757}|\u{203C}\u{FE0F}?|\u{1F198}|\u{1F4A4}|\u{1F4A2}|\u{1F4AC}|\u{1F4AD}|\u{1F5E8}\u{FE0F}?|\u{1F5EF}\u{FE0F}?|\u{1F6AB}|\u{2705}|\u{274C}|\u{274E}|\u{2B06}\u{FE0F}?|\u{2B07}\u{FE0F}?|\u{27A1}\u{FE0F}?|\u{2B05}\u{FE0F}?|\u{1F503}|\u{1F504}|\u{1F519}|\u{1F51A}|\u{1F51B}|\u{1F51C}|\u{1F51D}|\u{1F6D1}|\u{26D4}|\u{1F534}|\u{1F535}|\u{26AA}|\u{26AB}|\u{1F7E0}|\u{1F7E1}|\u{1F7E2}|\u{1F7E3}|\u{1F7E4}|\u{1F7E5}|\u{1F7E6}|\u{1F7E7}|\u{1F7E8}|\u{1F7E9}|\u{1F7EA}|\u{1F7EB}|\u{25B6}\u{FE0F}?|\u{23F8}\u{FE0F}?|\u{23F9}\u{FE0F}?|\u{23FA}\u{FE0F}?|\u{23ED}\u{FE0F}?|\u{23EE}\u{FE0F}?|\u{23EF}\u{FE0F}?|\u{25C0}\u{FE0F}?|\u{1F508}|\u{1F509}|\u{1F50A}|\u{1F507}|\u{1F514}|\u{1F515}|\u{1F4E3}|\u{1F4E2}|\u{1F500}|\u{1F501}|\u{1F502}|\u{1F504}|\u{20BF}|\u{26A1}\u{FE0F}?|\u{1FA99}|\u{1F4B1}|\u{1F3AF}|\u{1F4A8}|\u{1F32A}\u{FE0F}?|\u{1F308}|\u{2600}\u{FE0F}?|\u{2601}\u{FE0F}?|\u{26C5}|\u{1F324}\u{FE0F}?|\u{1F325}\u{FE0F}?|\u{1F326}\u{FE0F}?|\u{1F327}\u{FE0F}?|\u{26C8}\u{FE0F}?|\u{1F329}\u{FE0F}?|\u{1F328}\u{FE0F}?|\u{2744}\u{FE0F}?|\u{1F32B}\u{FE0F}?|\u{1F32C}\u{FE0F}?|\u{1F300}|\u{1F30A}|\u{1F30D}|\u{1F30E}|\u{1F30F}|\u{1F310}|\u{1F311}|\u{1F312}|\u{1F313}|\u{1F314}|\u{1F315}|\u{1F316}|\u{1F317}|\u{1F318}|\u{1F319}|\u{1F31A}|\u{1F31B}|\u{1F31C}|\u{1F31D}|\u{1F31E}|\p{Emoji_Presentation}|\p{Extended_Pictographic})/gu,

    _EMOJI_NAMES: {
        // Smileys
        '😀': 'grinning face', '😁': 'beaming face', '😂': 'laughing crying',
        '😃': 'smiley', '😄': 'happy face', '😅': 'sweat smile',
        '😆': 'laughing', '😇': 'angel', '😈': 'devil',
        '😉': 'wink', '😊': 'blushing smile', '😋': 'yummy face',
        '😌': 'relieved', '😍': 'heart eyes', '😎': 'cool',
        '😏': 'smirk', '😐': 'neutral face', '😑': 'expressionless',
        '😒': 'unamused', '😓': 'cold sweat', '😔': 'pensive',
        '😕': 'confused', '😖': 'confounded', '😗': 'kissing face',
        '😘': 'blowing a kiss', '😙': 'kissing smiling', '😚': 'kissing closed eyes',
        '😛': 'tongue out', '😜': 'winking tongue', '😝': 'squinting tongue',
        '😞': 'disappointed', '😟': 'worried', '😠': 'angry',
        '😡': 'rage', '😢': 'crying', '😣': 'persevering',
        '😤': 'huffing', '😥': 'sad relieved', '😦': 'frowning open mouth',
        '😧': 'anguished', '😨': 'fearful', '😩': 'weary',
        '😪': 'sleepy', '😫': 'tired', '😬': 'grimacing',
        '😭': 'sobbing', '😮': 'open mouth', '😯': 'hushed',
        '😰': 'anxious sweat', '😱': 'screaming', '😲': 'astonished',
        '😳': 'flushed', '😴': 'sleeping', '😵': 'dizzy face',
        '😶': 'no mouth', '😷': 'mask face', '🙁': 'slightly frowning',
        '🙂': 'slightly smiling', '🙃': 'upside down face', '🙄': 'eye roll',
        '🤐': 'zipper mouth', '🤑': 'money face', '🤒': 'sick face',
        '🤓': 'nerd face', '🤔': 'thinking', '🤕': 'head bandage',
        '🤖': 'robot', '🤗': 'hugging', '🤠': 'cowboy',
        '🤡': 'clown', '🤢': 'nauseated', '🤣': 'rolling on floor laughing',
        '🤤': 'drooling', '🤥': 'lying face', '🤧': 'sneezing',
        '🤨': 'raised eyebrow', '🤩': 'star struck', '🤪': 'zany face',
        '🤫': 'shushing', '🤬': 'swearing', '🤭': 'hand over mouth',
        '🤮': 'vomiting', '🤯': 'mind blown', '🥰': 'smiling with hearts',
        '🥱': 'yawning', '🥲': 'smiling with tear', '🥳': 'party face',
        '🥴': 'woozy', '🥵': 'hot face', '🥶': 'cold face',
        '🥸': 'disguised face', '🥹': 'holding back tears', '🥺': 'pleading',
        '🧐': 'monocle face',
        // Hearts & love
        '❤️': 'red heart', '❤': 'red heart', '💔': 'broken heart',
        '💕': 'two hearts', '💖': 'sparkling heart', '💗': 'growing heart',
        '💘': 'heart with arrow', '💙': 'blue heart', '💚': 'green heart',
        '💛': 'yellow heart', '💜': 'purple heart', '💝': 'heart with ribbon',
        '💞': 'revolving hearts', '💟': 'heart decoration',
        // Symbols & effects
        '💯': 'one hundred', '🔥': 'fire', '💥': 'explosion',
        '⭐': 'star', '🌟': 'glowing star', '💫': 'dizzy star',
        '⚡': 'lightning', '🎉': 'party popper', '🎊': 'confetti ball',
        '🎈': 'balloon', '🎁': 'gift', '🏆': 'trophy',
        '🏅': 'medal', '🥇': 'gold medal', '🥈': 'silver medal',
        '🥉': 'bronze medal',
        // Money & Bitcoin
        '💰': 'money bag', '💵': 'dollar', '💸': 'money with wings',
        '💲': 'dollar sign', '💳': 'credit card', '💴': 'yen bills',
        '💶': 'euro bills', '💷': 'pound bills', '💹': 'chart increasing with yen',
        '₿': 'bitcoin', '🪙': 'coin', '💱': 'currency exchange',
        // Gestures
        '👍': 'thumbs up', '👎': 'thumbs down', '👏': 'clapping',
        '🙏': 'praying hands', '💪': 'flexed bicep', '✌️': 'peace sign',
        '✌': 'peace sign', '🤘': 'rock on', '🤙': 'call me hand',
        '🤝': 'handshake', '🤞': 'fingers crossed', '🤟': 'love you gesture',
        '🤌': 'pinched fingers', '🤏': 'pinching hand', '👊': 'fist bump',
        '👋': 'waving hand', '👌': 'OK hand', '☝️': 'pointing up',
        '☝': 'pointing up', '👆': 'pointing up', '👇': 'pointing down',
        '👈': 'pointing left', '👉': 'pointing right', '✊': 'raised fist',
        '✋': 'raised hand', '🖖': 'vulcan salute',
        // Eyes & misc
        '👀': 'eyes', '👁️': 'eye', '👁': 'eye', '💀': 'skull',
        '🎃': 'jack o lantern', '👻': 'ghost', '👽': 'alien',
        '💩': 'poop', '👿': 'angry devil',
        // Animals
        '🐶': 'dog', '🐱': 'cat', '🐯': 'tiger', '🦁': 'lion',
        '🐴': 'horse', '🦄': 'unicorn', '🐮': 'cow', '🐷': 'pig',
        '🐵': 'monkey', '🐔': 'chicken', '🐧': 'penguin', '🐦': 'bird',
        '🦅': 'eagle', '🦉': 'owl', '🦇': 'bat', '🐺': 'wolf',
        '🐊': 'crocodile', '🐢': 'turtle', '🐍': 'snake', '🐲': 'dragon face',
        '🐉': 'dragon', '🐳': 'whale', '🐬': 'dolphin', '🐟': 'fish',
        '🐠': 'tropical fish', '🐡': 'blowfish', '🐙': 'octopus',
        '🐚': 'shell', '🐌': 'snail', '🐛': 'bug', '🐜': 'ant',
        '🐝': 'bee', '🐞': 'ladybug', '🕷️': 'spider', '🕷': 'spider',
        // Nature
        '🌹': 'rose', '🌻': 'sunflower', '🌷': 'tulip', '🌸': 'cherry blossom',
        '🌺': 'hibiscus', '🌼': 'blossom', '🌲': 'evergreen tree',
        '🌳': 'deciduous tree', '🌴': 'palm tree', '🌵': 'cactus',
        '🍀': 'four leaf clover', '🍁': 'maple leaf', '🍂': 'fallen leaf',
        '🍃': 'leaf in wind', '🍄': 'mushroom',
        // Food & drink
        '🍇': 'grapes', '🍈': 'melon', '🍉': 'watermelon', '🍊': 'tangerine',
        '🍋': 'lemon', '🍌': 'banana', '🍍': 'pineapple', '🍎': 'red apple',
        '🍏': 'green apple', '🍐': 'pear', '🍑': 'peach', '🍒': 'cherries',
        '🍓': 'strawberry', '🥝': 'kiwi', '🍅': 'tomato', '🍆': 'eggplant',
        '🌽': 'corn', '🌶️': 'hot pepper', '🌶': 'hot pepper',
        '🥕': 'carrot', '🥔': 'potato',
        '🍔': 'hamburger', '🍕': 'pizza', '🌭': 'hot dog', '🌮': 'taco',
        '🌯': 'burrito', '🍟': 'fries', '🍗': 'drumstick', '🍖': 'meat on bone',
        '🍣': 'sushi', '🍦': 'ice cream', '🍩': 'donut', '🍪': 'cookie',
        '🎂': 'birthday cake', '🍰': 'cake', '🍫': 'chocolate',
        '🍬': 'candy', '🍭': 'lollipop',
        '☕': 'coffee', '🍵': 'tea', '🍺': 'beer', '🍻': 'cheers beers',
        '🍾': 'champagne', '🍷': 'wine', '🍸': 'cocktail', '🍹': 'tropical drink',
        // Music & media
        '🎵': 'music note', '🎶': 'music notes', '🎸': 'guitar',
        '🎹': 'piano', '🎺': 'trumpet', '🎻': 'violin', '🥁': 'drum',
        '🎤': 'microphone', '🎧': 'headphones',
        '📱': 'phone', '💻': 'laptop', '📺': 'television',
        '📷': 'camera', '📸': 'camera flash', '📹': 'video camera',
        '💡': 'light bulb', '🔦': 'flashlight',
        // Weather & nature
        '🌈': 'rainbow', '☀️': 'sun', '☀': 'sun', '☁️': 'cloud', '☁': 'cloud',
        '⛅': 'partly cloudy', '❄️': 'snowflake', '❄': 'snowflake',
        '🌊': 'wave', '🌍': 'globe europe', '🌎': 'globe americas',
        '🌏': 'globe asia', '🌐': 'globe', '🌙': 'crescent moon',
        '🌝': 'full moon face', '🌞': 'sun face', '💨': 'wind',
        '🌪️': 'tornado', '🌪': 'tornado', '🌀': 'cyclone',
        // Transport
        '🚀': 'rocket', '✈️': 'airplane', '✈': 'airplane', '🚢': 'ship',
        '🚗': 'car', '🚕': 'taxi', '🚌': 'bus', '🚂': 'locomotive', '🚲': 'bicycle',
        // Actions & UI
        '🚫': 'prohibited', '✅': 'check mark', '❌': 'cross mark', '❎': 'cross mark button',
        '⬆️': 'up arrow', '⬇️': 'down arrow', '➡️': 'right arrow', '⬅️': 'left arrow',
        '🔴': 'red circle', '🔵': 'blue circle', '⚪': 'white circle', '⚫': 'black circle',
        '🟠': 'orange circle', '🟡': 'yellow circle', '🟢': 'green circle',
        '🟣': 'purple circle', '🟤': 'brown circle',
        '🔔': 'bell', '🔕': 'bell off', '📣': 'megaphone', '📢': 'loudspeaker',
        '💤': 'zzz sleeping', '💢': 'anger', '💬': 'speech bubble', '💭': 'thought bubble',
        '🎯': 'bullseye', '🛑': 'stop sign', '⛔': 'no entry',
        '⚠️': 'warning', '⚠': 'warning', '❗': 'exclamation mark',
        '❓': 'question mark', '❔': 'question mark', '❕': 'exclamation mark',
        '🔊': 'loud speaker', '🔇': 'muted speaker',
        // Misc objects
        '🔑': 'key', '🔒': 'locked', '🔓': 'unlocked', '🔨': 'hammer',
        '🔧': 'wrench', '💣': 'bomb', '🔪': 'knife', '🚬': 'cigarette',
        '📖': 'book', '📚': 'books', '📝': 'memo', '✏️': 'pencil', '✏': 'pencil',
        '📧': 'email', '📦': 'package', '📅': 'calendar',
        '🏠': 'house', '🏢': 'office', '🏫': 'school', '🏥': 'hospital',
        '🏰': 'castle', '⛪': 'church', '🕌': 'mosque'
    },

    /**
     * Speak using Piper TTS engine
     * Generates WAV audio and plays through AudioEngine (OBS compatible)
     */
    async _speakPiper(text, globalTts) {
        // Wait for in-progress Piper load before falling back
        if (!this.piperLoaded && this._piperLoadPromise) {
            await this._piperLoadPromise;
        }
        if (!this.piperLoaded) {
            console.warn('TTS: Piper not loaded, falling back to browser');
            return this._speakBrowser(text, globalTts);
        }

        try {
            const wav = await this._piperPredict(text, globalTts.voice);
            if (!wav) {
                console.warn('TTS: Piper returned no audio');
                return;
            }

            const volume = (globalTts.volume ?? 100) / 100;

            // Max duration timeout
            let maxDurationTimeout = null;
            const maxDuration = globalTts.maxDuration;

            const playPromise = AudioEngine.playBlob(wav, volume);

            if (maxDuration && maxDuration > 0) {
                maxDurationTimeout = setTimeout(() => {
                    console.log(`TTS cut off after ${maxDuration} seconds`);
                    this.stop();
                }, maxDuration * 1000);
            }

            await playPromise;

            if (maxDurationTimeout) clearTimeout(maxDurationTimeout);
        } catch (e) {
            console.error('TTS: Piper playback failed', e);
        }
    },

    // ──────────────────────────────────────────────────────────────
    // Piper voice management
    // ──────────────────────────────────────────────────────────────

    /**
     * Check if a Piper voice model is cached in the browser
     * @param {string} voiceId - Piper voice ID
     * @returns {Promise<boolean>}
     */
    async isVoiceCached(voiceId) {
        if (!this.piperLoaded || !this.piperEngine) return false;
        try {
            const stored = await this.piperEngine.stored();
            return stored.some(v => v === voiceId || v.id === voiceId);
        } catch (e) {
            return false;
        }
    },

    /**
     * Download a Piper voice model
     * @param {string} voiceId - Piper voice ID
     * @param {function} onProgress - Progress callback (0-100)
     * @returns {Promise<boolean>}
     */
    async downloadVoice(voiceId, onProgress) {
        if (!this.piperLoaded || !this.piperEngine) {
            console.warn('TTS: Piper not loaded, cannot download voice');
            return false;
        }

        try {
            await this.piperEngine.download(voiceId, (progress) => {
                const pct = progress.total > 0
                    ? Math.round((progress.loaded / progress.total) * 100)
                    : 0;
                if (onProgress) onProgress(pct);
            });
            console.log(`TTS: Voice ${voiceId} downloaded`);
            return true;
        } catch (e) {
            console.error(`TTS: Failed to download voice ${voiceId}`, e);
            return false;
        }
    },

    /**
     * Delete a cached Piper voice model
     * @param {string} voiceId - Piper voice ID
     * @returns {Promise<boolean>}
     */
    async deleteVoice(voiceId) {
        if (!this.piperLoaded || !this.piperEngine) return false;
        try {
            await this.piperEngine.remove(voiceId);
            console.log(`TTS: Voice ${voiceId} deleted`);
            return true;
        } catch (e) {
            console.error(`TTS: Failed to delete voice ${voiceId}`, e);
            return false;
        }
    },

    /**
     * Get storage info for cached Piper voices
     * @returns {Promise<Array>} List of cached voice IDs
     */
    async getStorageInfo() {
        if (!this.piperLoaded || !this.piperEngine) return [];
        try {
            const stored = await this.piperEngine.stored();
            return stored || [];
        } catch (e) {
            return [];
        }
    }
};

// Make available globally
window.TTS = TTS;
