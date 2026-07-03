/**
 * AlertDisplay — standalone alert renderer for alerts.html.
 * Subscribes to SyncBus 'alert-display' commands from the hub (obsMode app.html)
 * and renders alerts with animation, sound, and TTS.
 * Publishes 'alert-status' completion signals back to the hub.
 */

const AlertDisplay = {
    container: null,
    ttsCache: new Map(),

    async init() {
        this.container = document.getElementById('alert-container');
        const settings = Storage.load();

        // Initialize IndexedDB for MediaStore (resolving media keys to blob URLs)
        try { await History.init(); } catch (e) { console.warn('History init failed in alerts:', e); }

        // Apply chroma key background
        const transparent = settings.globalSettings?.transparentBackground;
        const color = transparent ? 'transparent' : (settings.globalSettings?.chromaKeyColor || '#00FF00');
        document.body.style.backgroundColor = color;

        // Load exchange rate from cache (app.html is the sole price source)
        const displayCurrency = settings.currency?.displayCurrency || 'sats';
        if (displayCurrency !== 'sats') {
            ExchangeRate.loadCachedRate(displayCurrency);
        }
        SyncBus.subscribe('currency-config', (data) => {
            if (data.rate && data.currency) {
                ExchangeRate.rate = data.rate;
                ExchangeRate.currency = data.currency;
                ExchangeRate.lastFetched = data.lastFetched;
            }
        }, { includeCurrent: true });

        // Init audio + TTS
        const isOBS = /OBS/i.test(navigator.userAgent);
        AudioEngine.init(isOBS);
        if (typeof TTS !== 'undefined') {
            TTS.init(settings.globalSettings?.tts?.engine);
        }

        // Browser autoplay policy: AudioContext starts suspended without user gesture.
        // Show a click-to-activate overlay so audio (sounds + TTS) works.
        if (!isOBS && AudioEngine.ctx && AudioEngine.ctx.state === 'suspended') {
            this._showAudioActivation();
        }

        // Pre-warm TTS cache
        SyncBus.subscribe('alert-prewarm', (msg) => {
            for (const item of msg.items) {
                if (this.ttsCache.has(item.eventId)) continue;
                TTS.prepareAlertAudio(item.data, item.ttsConfig, item.globalTts)
                    .then(prepared => this.ttsCache.set(item.eventId, prepared))
                    .catch(() => {});
            }
        });

        // Display commands from hub
        SyncBus.subscribe('alert-display', async (msg) => {
            await this.display(msg);
            SyncBus.publish('alert-status', {
                type: 'alert-complete',
                eventId: msg.data.eventId
            });
        });

        // Settings changes — update chroma key, TTS, and exchange rate
        const applySettings = () => {
            const s = Storage.load();
            const t = s.globalSettings?.transparentBackground;
            const c = t ? 'transparent' : (s.globalSettings?.chromaKeyColor || '#00FF00');
            document.body.style.backgroundColor = c;
            if (typeof TTS !== 'undefined') TTS.setEngine(s.globalSettings?.tts?.engine);
            const dc = s.currency?.displayCurrency || 'sats';
            if (dc !== 'sats') ExchangeRate.loadCachedRate(dc);
        };
        window.addEventListener('storage', (e) => {
            if (e.key === Storage.STORAGE_KEY) applySettings();
        });
        SyncBus.subscribe('settings-sync', applySettings);

        // Stream reset → reload (same pattern as widget-base.js)
        let lastStartTime = Stream.startTime;
        const checkReset = () => {
            const t = Stream.startTime;
            if (t !== lastStartTime) location.reload();
        };
        window.addEventListener('storage', (e) => {
            if (e.key === Stream.STORAGE_KEY) checkReset();
        });
        setInterval(checkReset, 1000);
    },

    _showAudioActivation() {
        const overlay = document.createElement('div');
        overlay.id = 'audio-activation';
        overlay.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;' +
            'justify-content:center;background:rgba(0,0,0,0.85);z-index:9999;cursor:pointer;';
        overlay.innerHTML = '<div style="text-align:center;color:#e0e0e0;font-family:sans-serif;">' +
            '<div style="font-size:48px;margin-bottom:16px;">&#128264;</div>' +
            '<div style="font-size:18px;font-weight:bold;margin-bottom:8px;">Click to Enable Audio</div>' +
            '<div style="font-size:13px;opacity:0.7;">Required by browser autoplay policy</div></div>';
        overlay.addEventListener('click', () => {
            if (AudioEngine.ctx && AudioEngine.ctx.state === 'suspended') {
                AudioEngine.ctx.resume();
            }
            overlay.remove();
        });
        document.body.appendChild(overlay);
    },

    async display(msg) {
        const { data: alertData, config } = msg;

        // Check TTS pre-warm cache first, then prepare inline as fallback
        let prepared = this.ttsCache.get(alertData.eventId);
        if (prepared) {
            this.ttsCache.delete(alertData.eventId);
        } else if (msg.shouldSpeak && typeof TTS !== 'undefined') {
            prepared = await TTS.prepareAlertAudio(alertData, config.tts, msg.globalTts);
        }

        await AlertRenderer.runDisplay(this.container, alertData, config, {
            quick: msg.quick,
            prepared
        });
    }
};

// Init on DOM ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => AlertDisplay.init());
} else {
    AlertDisplay.init();
}
window.AlertDisplay = AlertDisplay;
