/**
 * AudioEngine — shared audio playback module
 * Routes audio through Web Audio API (AudioContext) for OBS browser source compatibility.
 * Falls back to HTMLAudioElement for regular browsers.
 *
 * OBS browser sources use CEF with CefAudioHandler to capture audio.
 * new Audio() elements not in the DOM may not be captured by CEF.
 * Web Audio API (AudioContext.destination) is guaranteed to route through CEF's audio handler.
 */

const AudioEngine = {
    ctx: null,
    isOBS: false,
    _activeSource: null,  // Current BufferSourceNode (for stop)

    /**
     * Initialize the audio engine
     * @param {boolean} isOBS - Whether running in an OBS browser source
     */
    init(isOBS) {
        this.isOBS = isOBS;

        // Create AudioContext eagerly — OBS uses --autoplay-policy=no-user-gesture-required
        try {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
            console.log('AudioEngine: AudioContext created, state:', this.ctx.state);
        } catch (e) {
            console.warn('AudioEngine: AudioContext unavailable', e);
        }

        // Resume on user interaction for non-OBS browsers (autoplay policy)
        document.addEventListener('click', () => {
            if (this.ctx && this.ctx.state === 'suspended') {
                this.ctx.resume().then(() => {
                    console.log('AudioEngine: AudioContext resumed');
                });
            }
        }, { once: true });
    },

    /**
     * Play audio and wait for it to complete
     * Uses Web Audio API when available (required for OBS capture),
     * falls back to HTMLAudioElement otherwise.
     *
     * @param {string} src - Audio source (data: URI, blob: URL, or HTTPS URL)
     * @param {number} volume - Volume 0.0-1.0 (default 0.8)
     * @returns {Promise<void>} Resolves when audio finishes playing
     */
    async play(src, volume = 0.8) {
        if (!src) return;

        // Try Web Audio API first (required for OBS capture)
        if (this.ctx && this.ctx.state === 'running') {
            try {
                const resp = await fetch(src);
                const buf = await resp.arrayBuffer();
                const decoded = await this.ctx.decodeAudioData(buf);
                const source = this.ctx.createBufferSource();
                const gain = this.ctx.createGain();
                source.buffer = decoded;
                gain.gain.value = volume;
                source.connect(gain).connect(this.ctx.destination);
                this._activeSource = source;

                return new Promise((resolve) => {
                    source.onended = () => {
                        if (this._activeSource === source) this._activeSource = null;
                        resolve();
                    };
                    source.start(0);
                });
            } catch (e) {
                console.warn('AudioEngine: Web Audio API failed, falling back to HTMLAudioElement', e);
            }
        }

        // Fallback: standard HTMLAudioElement (works in regular browsers)
        return this._fallbackPlay(src, volume);
    },

    /**
     * Play a Blob directly through Web Audio API (for Piper TTS output).
     * Avoids fetch() issues with blob: URLs and handles WAV decoding.
     *
     * @param {Blob} blob - Audio blob (WAV from Piper)
     * @param {number} volume - Volume 0.0-1.0
     * @returns {Promise<void>}
     */
    async playBlob(blob, volume = 0.8) {
        if (!blob) return;

        const arrayBuffer = await blob.arrayBuffer();

        // Try Web Audio API first (required for OBS capture)
        if (this.ctx) {
            if (this.ctx.state === 'suspended') {
                try { await this.ctx.resume(); } catch (e) {}
            }
            if (this.ctx.state === 'running') {
                try {
                    const decoded = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
                    const source = this.ctx.createBufferSource();
                    const gain = this.ctx.createGain();
                    source.buffer = decoded;
                    gain.gain.value = volume;
                    source.connect(gain).connect(this.ctx.destination);
                    this._activeSource = source;

                    return new Promise((resolve) => {
                        source.onended = () => {
                            if (this._activeSource === source) this._activeSource = null;
                            resolve();
                        };
                        source.start(0);
                    });
                } catch (e) {
                    console.warn('AudioEngine: decodeAudioData failed for blob, using fallback', e);
                }
            }
        }

        // Fallback: blob URL + HTMLAudioElement
        const blobUrl = URL.createObjectURL(blob);
        try {
            await this._fallbackPlay(blobUrl, volume);
        } finally {
            URL.revokeObjectURL(blobUrl);
        }
    },

    /**
     * Play audio without waiting for completion (fire-and-forget)
     * Used by takeover widget for non-blocking sound effects
     *
     * @param {string} src - Audio source
     * @param {number} volume - Volume 0.0-1.0
     */
    playFireAndForget(src, volume = 0.8) {
        if (!src) return;
        this.play(src, volume).catch(() => {});
    },

    /**
     * Stop any currently playing audio (BufferSourceNode)
     */
    stop() {
        if (this._activeSource) {
            try {
                this._activeSource.stop();
            } catch (e) { /* already stopped */ }
            this._activeSource = null;
        }
    },

    /**
     * Fallback: play audio using HTMLAudioElement
     * @private
     */
    _fallbackPlay(src, volume) {
        return new Promise((resolve, reject) => {
            const audio = new Audio(src);
            audio.volume = volume;
            audio.onended = resolve;
            audio.onerror = reject;
            audio.play().catch(reject);
        }).catch(e => {
            console.error('AudioEngine: fallback playback failed', e);
        });
    }
};

// Make available globally
window.AudioEngine = AudioEngine;
