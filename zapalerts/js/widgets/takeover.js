/**
 * Screen Takeover Widget - Full-viewport overlay effects triggered by large zaps or hype meter
 * Opens as widget.html?type=takeover, transparent by default, triggers effects on matching zaps
 */

const TakeoverWidget = {
    container: null,
    settings: null,
    overlay: null,
    hypeOverlay: null,
    _thresholdCount: 0,
    _hypeActive: false,
    _hypeCheckInterval: null,

    /** isActive is true when any threshold overlay or hype effect is playing */
    get isActive() { return this._thresholdCount > 0 || this._hypeActive; },

    /**
     * Initialize the widget
     */
    async init({ container, settings }) {
        this.container = container;
        this.settings = settings.widgets?.takeover || {};
        this.settings.currency = settings.currency;

        // Override the background box — takeover is full-viewport
        const bgBox = document.getElementById('widget-bgbox');
        if (bgBox) {
            bgBox.style.background = 'none';
            bgBox.style.border = 'none';
            bgBox.style.padding = '0';
            bgBox.style.width = '100%';
            bgBox.style.height = '100%';
        }
        this.container.style.width = '100%';
        this.container.style.height = '100%';

        // Create hype overlay first (renders underneath threshold effects)
        this.hypeOverlay = document.createElement('div');
        this.hypeOverlay.className = 'takeover-overlay';
        document.body.appendChild(this.hypeOverlay);

        // Create threshold overlay on top
        this._thresholdOverlay = document.createElement('div');
        this._thresholdOverlay.className = 'takeover-overlay';
        document.body.appendChild(this._thresholdOverlay);
        this.overlay = this._thresholdOverlay;

        // Monitor hype meter state + test triggers via polling
        this._hypeCheckInterval = setInterval(() => {
            this.checkHypeMeter();
            this.checkTestTrigger();
        }, 250);
    },

    /**
     * Handle incoming zap - check against thresholds
     */
    onZap(zapData, options) {
        // Skip replayed session zaps — only trigger effects for live zaps
        if (options?.replay) return;

        const thresholds = this.settings.thresholds || [];
        if (thresholds.length === 0) return;

        // Use fiat display amount when in fiat mode
        const isFiat = this.settings.currency?.displayCurrency &&
            this.settings.currency.displayCurrency !== 'sats';
        const displayAmount = (isFiat && zapData.fiatAmount != null)
            ? Math.round(zapData.fiatAmount)
            : (zapData.amountSats || 0);

        // Find highest matching enabled threshold
        let bestThreshold = null;
        for (const t of thresholds) {
            if (t.enabled === false) continue;
            if (displayAmount >= (t.minSats || 0)) {
                if (!bestThreshold || t.minSats > bestThreshold.minSats) {
                    bestThreshold = t;
                }
            }
        }

        if (bestThreshold) {
            this.triggerTakeover(bestThreshold, zapData);
        }
    },

    /**
     * Handle settings changes
     */
    onSettingsChanged(settings) {
        this.settings = settings.widgets?.takeover || {};
        this.settings.currency = settings.currency;
    },

    /**
     * Check hype meter for filled state
     */
    checkHypeMeter() {
        try {
            const raw = localStorage.getItem(CONSTANTS.STORAGE_KEYS.HYPE_METER);
            if (!raw) return;
            const state = JSON.parse(raw);
            if (state.filled) {
                // Clear the filled flag
                state.filled = false;
                localStorage.setItem(CONSTANTS.STORAGE_KEYS.HYPE_METER, JSON.stringify(state));

                // Trigger the hype effect on its own overlay (plays simultaneously with thresholds)
                const hypeEffect = this.settings.hypeEffect || { effect: 'confetti', color: '#FFD700', duration: 5 };
                this.executeHypeEffect({
                    effect: hypeEffect.effect || 'confetti',
                    color: hypeEffect.color || '#FFD700',
                    duration: hypeEffect.duration || 5,
                    text: hypeEffect.text ?? '',
                    soundUrl: hypeEffect.soundUrl || '',
                    soundVolume: hypeEffect.soundVolume || 80,
                    imageUrl: hypeEffect.imageUrl || '',
                    imageSize: hypeEffect.imageSize || 0,
                    spotlight: false
                });
            }
        } catch (e) { console.warn('Failed to check hype meter:', e); }
    },

    /**
     * Check for test trigger from settings panel
     */
    checkTestTrigger() {
        try {
            const raw = localStorage.getItem(CONSTANTS.STORAGE_KEYS.TAKEOVER_TEST);
            if (!raw) return;
            // Clear immediately
            localStorage.removeItem(CONSTANTS.STORAGE_KEYS.TAKEOVER_TEST);
            const threshold = JSON.parse(raw);
            // Use mock zap data for spotlight
            const mockZap = {
                senderName: 'TestUser',
                amountSats: threshold.minSats || 10000,
                senderProfile: { picture: 'assets/profile.png' }
            };
            this.executeTakeover(threshold, mockZap);
        } catch (e) { console.warn('Failed to process takeover test:', e); }
    },

    /**
     * Trigger a takeover effect (layers instantly with any active effects)
     */
    triggerTakeover(threshold, zapData) {
        this.executeTakeover(threshold, zapData);
    },

    /**
     * Execute a takeover effect — creates a fresh overlay that self-destructs after duration.
     * Multiple effects layer on top of each other simultaneously.
     */
    async executeTakeover(threshold, zapData) {
        // Resolve media keys to usable URLs
        if (threshold.imageData) threshold.imageData = await MediaStore.resolve(threshold.imageData);
        if (threshold.soundData) threshold.soundData = await MediaStore.resolve(threshold.soundData);

        // Create a new overlay for this effect
        const effectOverlay = document.createElement('div');
        effectOverlay.className = 'takeover-overlay active';
        document.body.appendChild(effectOverlay);
        this._thresholdCount++;

        // Point this.overlay to the new overlay so effect methods render into it
        this.overlay = effectOverlay;

        const duration = (threshold.duration || 5) * 1000;
        const effect = threshold.effect || 'flash';
        const color = threshold.color || '#FFD700';

        // Run the visual effect
        switch (effect) {
            case 'flash':
                this.effectFlash(color);
                break;
            case 'confetti':
                this.effectConfetti(color);
                break;
            case 'lightning':
                this.effectLightning();
                break;
            case 'explosion':
                this.effectExplosion(color);
                break;
            case 'glitch':
                this.effectGlitch();
                break;
            // 'custom' — no built-in effect, just image/sound/text
        }

        // Render content (image, text, spotlight)
        this.renderContent(threshold, zapData);

        // Restore overlay to the base reference
        this.overlay = this._thresholdOverlay;

        // Play sound (uploaded data takes priority over URL)
        const soundSrc = threshold.soundData || threshold.soundUrl;
        if (soundSrc) {
            this.playSound(soundSrc, threshold.soundVolume);
        }

        // Auto-remove this overlay after duration
        setTimeout(() => {
            effectOverlay.remove();
            this._thresholdCount--;
        }, duration);
    },

    /**
     * Execute a hype effect on the dedicated hype overlay (independent of threshold effects).
     * Uses a self-contained approach: builds all effect elements into hypeOverlay directly,
     * without relying on the shared effect methods (which reference this.overlay).
     */
    async executeHypeEffect(threshold) {
        // Resolve media keys to usable URLs
        if (threshold.imageData) threshold.imageData = await MediaStore.resolve(threshold.imageData);
        if (threshold.soundData) threshold.soundData = await MediaStore.resolve(threshold.soundData);

        this.hypeOverlay.innerHTML = '';
        this.hypeOverlay.classList.add('active');
        this._hypeActive = true;

        const duration = (threshold.duration || 5) * 1000;
        const effect = threshold.effect || 'confetti';
        const color = threshold.color || '#FFD700';

        // Point overlay to hypeOverlay so effect methods render into it.
        // executeTakeover() and clearTakeover() always reset this.overlay
        // to _thresholdOverlay, so threshold effects are unaffected.
        this.overlay = this.hypeOverlay;

        switch (effect) {
            case 'flash': this.effectFlash(color); break;
            case 'confetti': this.effectConfetti(color); break;
            case 'lightning': this.effectLightning(); break;
            case 'explosion': this.effectExplosion(color); break;
            case 'glitch': this.effectGlitch(); break;
        }

        this.renderContent(threshold, null);

        // Restore overlay to threshold overlay (delayed callbacks already
        // captured their DOM element references from hypeOverlay)
        this.overlay = this._thresholdOverlay;

        const soundSrc = threshold.soundData || threshold.soundUrl;
        if (soundSrc) {
            this.playSound(soundSrc, threshold.soundVolume);
        }

        // Auto-clear hype overlay after duration
        setTimeout(() => {
            this.hypeOverlay.classList.remove('active');
            this.hypeOverlay.innerHTML = '';
            this._hypeActive = false;
        }, duration);
    },

    /**
     * Effect: Flash - dramatic multi-layered screen flash with radial glow, light rays, and screen shake
     */
    effectFlash(color) {
        const overlay = this.overlay; // Capture for delayed callbacks
        // Parse color for variations
        const rgb = this._hexToRgb(color);
        const lighterColor = `rgba(${Math.min(255, rgb.r + 80)}, ${Math.min(255, rgb.g + 80)}, ${Math.min(255, rgb.b + 80)}, 1)`;
        const glowColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.6)`;

        // Screen shake
        overlay.classList.add('takeover-shake');
        setTimeout(() => overlay.classList.remove('takeover-shake'), 600);

        // 1. Hot white core flash — instant blinding center
        const core = document.createElement('div');
        core.className = 'flash-core';
        overlay.appendChild(core);

        // 2. Initial full-screen color burst
        const burst = document.createElement('div');
        burst.className = 'flash-burst';
        burst.style.background = `linear-gradient(135deg, ${lighterColor}, ${color})`;
        burst.style.animationDuration = '0.6s';
        overlay.appendChild(burst);

        // 3. Radial glow expanding from center
        const radial = document.createElement('div');
        radial.className = 'flash-radial';
        radial.style.background = `radial-gradient(circle, ${lighterColor} 0%, ${glowColor} 30%, transparent 70%)`;
        radial.style.animationDuration = '1.2s';
        overlay.appendChild(radial);

        // 4. Edge vignette in the base color
        const vignette = document.createElement('div');
        vignette.className = 'flash-vignette';
        vignette.style.background = `radial-gradient(ellipse at center, transparent 30%, ${glowColor} 100%)`;
        vignette.style.animationDuration = '1.5s';
        overlay.appendChild(vignette);

        // 5. Secondary strobe flashes
        const strobe = document.createElement('div');
        strobe.className = 'flash-strobe';
        strobe.style.background = `linear-gradient(180deg, ${lighterColor}, transparent 60%)`;
        strobe.style.animationDuration = '1.0s';
        strobe.style.animationDelay = '0.3s';
        overlay.appendChild(strobe);

        // 6. Light rays emanating from center
        const rayCount = 12;
        for (let i = 0; i < rayCount; i++) {
            const ray = document.createElement('div');
            ray.className = 'flash-ray';
            const angle = (360 / rayCount) * i;
            const width = 2 + Math.random() * 3;
            ray.style.width = `${width}px`;
            ray.style.background = `linear-gradient(to top, ${lighterColor}, transparent)`;
            ray.style.transform = `rotate(${angle}deg)`;
            ray.style.animationDuration = `${0.5 + Math.random() * 0.4}s`;
            ray.style.animationDelay = `${Math.random() * 0.15}s`;
            overlay.appendChild(ray);
        }

        // 7. Second radial pulse (delayed, softer)
        setTimeout(() => {
            if (!this.isActive) return;
            const radial2 = document.createElement('div');
            radial2.className = 'flash-radial';
            radial2.style.background = `radial-gradient(circle, ${glowColor} 0%, transparent 60%)`;
            radial2.style.animationDuration = '1.0s';
            overlay.appendChild(radial2);
        }, 400);
    },

    /**
     * Convert hex color to RGB object
     */
    _hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : { r: 255, g: 215, b: 0 };
    },

    /**
     * Effect: Confetti - multi-wave cannon bursts with 3D rotation, streamers, and sparkles
     */
    effectConfetti(baseColor) {
        const overlay = this.overlay; // Capture for delayed callbacks
        const colors = [baseColor, '#FF6B6B', '#4FC3F7', '#66BB6A', '#FFD54F', '#AB47BC', '#FF7043', '#26C6DA', '#E91E63', '#00E5FF'];
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Cannon flash at both bottom corners
        for (const side of ['left', 'right']) {
            const flash = document.createElement('div');
            flash.className = 'confetti-cannon-flash';
            flash.style[side] = '5%';
            flash.style.background = `radial-gradient(circle, rgba(255,255,255,0.6), ${baseColor}, transparent)`;
            overlay.appendChild(flash);
        }

        // Wave 1: Cannon burst from bottom corners (upward arc + gravity fall)
        const cannonCount = 50;
        for (let i = 0; i < cannonCount; i++) {
            const particle = document.createElement('div');
            particle.className = 'confetti-particle';
            const color = colors[Math.floor(Math.random() * colors.length)];
            const fromLeft = i % 2 === 0;
            const startX = fromLeft ? vw * 0.05 : vw * 0.95;
            const startY = vh;
            const size = 6 + Math.random() * 12;
            const isRect = Math.random() > 0.4;
            const w = isRect ? size * (0.4 + Math.random() * 0.6) : size;
            const h = isRect ? size : size;
            const borderRadius = isRect ? '2px' : '50%';

            // Arc trajectory: fly up and outward, then gravity pulls down
            const spreadX = (fromLeft ? 1 : -1) * (100 + Math.random() * (vw * 0.4));
            const peakY = -(200 + Math.random() * (vh * 0.5));
            const endY = vh * 0.3 + Math.random() * vh * 0.7;
            const duration = 2000 + Math.random() * 2500;
            const rotX = Math.random() * 1080 - 540;
            const rotY = Math.random() * 1080 - 540;
            const rotZ = Math.random() * 720 - 360;
            const sway = (Math.random() - 0.5) * 100;

            particle.style.cssText = `
                left: ${startX}px;
                top: ${startY}px;
                width: ${w}px;
                height: ${h}px;
                background: ${color};
                border-radius: ${borderRadius};
            `;

            particle.animate([
                { transform: 'translate(0, 0) rotateX(0deg) rotateY(0deg) rotateZ(0deg)', opacity: 1 },
                { transform: `translate(${spreadX * 0.5 + sway}px, ${peakY}px) rotateX(${rotX * 0.4}deg) rotateY(${rotY * 0.4}deg) rotateZ(${rotZ * 0.3}deg)`, opacity: 1, offset: 0.35 },
                { transform: `translate(${spreadX + sway * 2}px, ${endY}px) rotateX(${rotX}deg) rotateY(${rotY}deg) rotateZ(${rotZ}deg)`, opacity: 0.3 }
            ], { duration, easing: 'cubic-bezier(0.25, 0, 0.5, 1)', fill: 'forwards', delay: Math.random() * 200 });

            overlay.appendChild(particle);
        }

        // Wave 2: Rain from top (delayed, fills the screen)
        setTimeout(() => {
            if (!this.isActive) return;
            const rainCount = 60;
            for (let i = 0; i < rainCount; i++) {
                const particle = document.createElement('div');
                particle.className = 'confetti-particle';
                const color = colors[Math.floor(Math.random() * colors.length)];
                const size = 5 + Math.random() * 11;
                const isRect = Math.random() > 0.35;
                const w = isRect ? size * (0.3 + Math.random() * 0.7) : size;
                const h = isRect ? size : size;
                const borderRadius = isRect ? '2px' : '50%';
                const left = Math.random() * vw;
                const swayDist = (Math.random() - 0.5) * 200;
                const duration = 2500 + Math.random() * 2500;
                const rotX = Math.random() * 1440;
                const rotY = Math.random() * 1440;
                const rotZ = Math.random() * 720 - 360;

                particle.style.cssText = `
                    left: ${left}px;
                    top: -20px;
                    width: ${w}px;
                    height: ${h}px;
                    background: ${color};
                    border-radius: ${borderRadius};
                `;

                particle.animate([
                    { transform: 'translateY(0) translateX(0) rotateX(0deg) rotateY(0deg) rotateZ(0deg)', opacity: 1 },
                    { transform: `translateY(${vh * 0.5}px) translateX(${swayDist * 0.5}px) rotateX(${rotX * 0.5}deg) rotateY(${rotY * 0.5}deg) rotateZ(${rotZ * 0.5}deg)`, opacity: 0.9, offset: 0.5 },
                    { transform: `translateY(${vh + 40}px) translateX(${swayDist}px) rotateX(${rotX}deg) rotateY(${rotY}deg) rotateZ(${rotZ}deg)`, opacity: 0.2 }
                ], { duration, easing: 'cubic-bezier(0.15, 0, 0.5, 1)', fill: 'forwards', delay: Math.random() * 800 });

                overlay.appendChild(particle);
            }
        }, 300);

        // Streamer ribbons — long fluttering pieces
        const streamerCount = 15;
        for (let i = 0; i < streamerCount; i++) {
            setTimeout(() => {
                if (!this.isActive) return;
                const streamer = document.createElement('div');
                streamer.className = 'confetti-streamer';
                const color = colors[Math.floor(Math.random() * colors.length)];
                const width = 4 + Math.random() * 6;
                const height = 25 + Math.random() * 40;
                const left = Math.random() * vw;
                const swayDist = (Math.random() - 0.5) * 300;
                const duration = 3000 + Math.random() * 2000;
                const rotZ = Math.random() * 360;

                streamer.style.cssText = `
                    left: ${left}px;
                    top: -50px;
                    width: ${width}px;
                    height: ${height}px;
                    background: linear-gradient(to bottom, ${color}, transparent);
                `;

                streamer.animate([
                    { transform: `translateY(0) translateX(0) rotateZ(${rotZ}deg) scaleY(1)`, opacity: 0.9 },
                    { transform: `translateY(${vh * 0.3}px) translateX(${swayDist * 0.3}px) rotateZ(${rotZ + 180}deg) scaleY(0.7)`, opacity: 0.8, offset: 0.3 },
                    { transform: `translateY(${vh * 0.6}px) translateX(${swayDist * -0.2}px) rotateZ(${rotZ + 360}deg) scaleY(1.2)`, opacity: 0.6, offset: 0.6 },
                    { transform: `translateY(${vh + 60}px) translateX(${swayDist}px) rotateZ(${rotZ + 540}deg) scaleY(0.5)`, opacity: 0.1 }
                ], { duration, easing: 'linear', fill: 'forwards' });

                overlay.appendChild(streamer);
            }, Math.random() * 500);
        }

        // Glitter sparkles — tiny twinkling dots scattered across the screen
        const sparkleCount = 40;
        for (let i = 0; i < sparkleCount; i++) {
            setTimeout(() => {
                if (!this.isActive) return;
                const sparkle = document.createElement('div');
                sparkle.className = 'confetti-sparkle';
                const size = 2 + Math.random() * 4;
                sparkle.style.cssText = `
                    left: ${Math.random() * 100}%;
                    top: ${Math.random() * 100}%;
                    width: ${size}px;
                    height: ${size}px;
                    background: #FFFFFF;
                    box-shadow: 0 0 ${size * 2}px #FFFFFF;
                    animation-duration: ${0.4 + Math.random() * 0.6}s;
                `;
                overlay.appendChild(sparkle);
            }, Math.random() * 2000);
        }
    },

    /**
     * Effect: Lightning - realistic jagged bolts with branching, ground impact, electric sparks
     */
    effectLightning() {
        const overlay = this.overlay; // Capture for delayed callbacks
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        // Screen shake on each major strike
        overlay.classList.add('takeover-shake');
        setTimeout(() => overlay.classList.remove('takeover-shake'), 600);

        // Ambient electric glow at top
        const ambient = document.createElement('div');
        ambient.className = 'lightning-ambient';
        ambient.style.background = 'linear-gradient(to bottom, rgba(150,180,255,0.4), transparent)';
        ambient.style.animationDuration = '2.5s';
        overlay.appendChild(ambient);

        // Multiple bolt strikes at different times and positions
        const strikes = [
            { delay: 0, x: vw * (0.3 + Math.random() * 0.4), flashIntensity: 0.9 },
            { delay: 300 + Math.random() * 200, x: vw * (0.15 + Math.random() * 0.3), flashIntensity: 0.7 },
            { delay: 800 + Math.random() * 400, x: vw * (0.55 + Math.random() * 0.3), flashIntensity: 0.8 },
            { delay: 1500 + Math.random() * 300, x: vw * (0.2 + Math.random() * 0.6), flashIntensity: 0.6 },
        ];

        for (const strike of strikes) {
            setTimeout(() => {
                if (!this.isActive) return;

                // Screen illumination flash
                const flash = document.createElement('div');
                flash.className = 'lightning-screen-flash';
                flash.style.background = `radial-gradient(ellipse at ${(strike.x / vw) * 100}% 30%, rgba(200,220,255,${strike.flashIntensity}), rgba(100,140,255,${strike.flashIntensity * 0.3}), transparent 70%)`;
                flash.style.animationDuration = `${0.3 + Math.random() * 0.2}s`;
                overlay.appendChild(flash);
                setTimeout(() => flash.remove(), 600);

                // Generate jagged bolt path as SVG
                const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svg.setAttribute('class', 'lightning-bolt-svg');
                svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
                svg.style.position = 'absolute';
                svg.style.top = '0';
                svg.style.left = '0';
                svg.style.width = '100%';
                svg.style.height = '100%';

                // Build main bolt path
                const mainPath = this._generateBoltPath(strike.x, 0, strike.x + (Math.random() - 0.5) * 100, vh * (0.7 + Math.random() * 0.3), 8 + Math.floor(Math.random() * 6));
                const endPoint = mainPath[mainPath.length - 1];

                // Main bolt — bright white core
                const coreLine = this._createSVGBolt(svg, mainPath, 3, 'rgba(255,255,255,0.95)', `0 0 8px rgba(200,220,255,1), 0 0 20px rgba(150,180,255,0.8), 0 0 40px rgba(100,140,255,0.4)`);
                // Wider glow layer
                this._createSVGBolt(svg, mainPath, 8, 'rgba(150,180,255,0.4)', `0 0 30px rgba(100,140,255,0.6)`);

                // Branches off the main bolt
                const branchCount = 2 + Math.floor(Math.random() * 3);
                for (let b = 0; b < branchCount; b++) {
                    const branchStart = mainPath[Math.floor(mainPath.length * (0.2 + Math.random() * 0.5))];
                    const branchEndX = branchStart.x + (Math.random() - 0.5) * vw * 0.3;
                    const branchEndY = branchStart.y + vh * (0.1 + Math.random() * 0.25);
                    const branchPath = this._generateBoltPath(branchStart.x, branchStart.y, branchEndX, branchEndY, 3 + Math.floor(Math.random() * 3));
                    this._createSVGBolt(svg, branchPath, 2, 'rgba(200,220,255,0.7)', `0 0 6px rgba(150,180,255,0.6), 0 0 15px rgba(100,140,255,0.3)`);
                }

                overlay.appendChild(svg);

                // Fade out the bolt
                svg.animate([
                    { opacity: 1 },
                    { opacity: 0.8, offset: 0.3 },
                    { opacity: 0 }
                ], { duration: 400 + Math.random() * 200, easing: 'ease-out', fill: 'forwards' });

                // Ground impact glow
                const groundGlow = document.createElement('div');
                groundGlow.className = 'lightning-ground-glow';
                groundGlow.style.cssText = `
                    left: ${endPoint.x}px;
                    width: 200px;
                    height: 100px;
                    background: radial-gradient(ellipse, rgba(150,180,255,0.6), rgba(100,140,255,0.2), transparent);
                    animation-duration: 0.6s;
                `;
                overlay.appendChild(groundGlow);
                setTimeout(() => groundGlow.remove(), 700);

                // Electric sparks at impact point
                const sparkCount = 6 + Math.floor(Math.random() * 6);
                for (let s = 0; s < sparkCount; s++) {
                    const spark = document.createElement('div');
                    spark.className = 'lightning-spark';
                    const sparkSize = 3 + Math.random() * 5;
                    const angle = Math.random() * Math.PI * 2;
                    const dist = 20 + Math.random() * 60;
                    spark.style.cssText = `
                        left: ${endPoint.x}px;
                        top: ${endPoint.y}px;
                        width: ${sparkSize}px;
                        height: ${sparkSize}px;
                        background: rgba(200,220,255,0.9);
                        box-shadow: 0 0 ${sparkSize * 2}px rgba(150,180,255,0.8);
                        animation-duration: ${0.2 + Math.random() * 0.3}s;
                    `;
                    spark.animate([
                        { transform: 'scale(0) translate(0,0)', opacity: 1 },
                        { transform: `scale(1) translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px)`, opacity: 0 }
                    ], { duration: 200 + Math.random() * 300, easing: 'ease-out', fill: 'forwards' });
                    overlay.appendChild(spark);
                }
            }, strike.delay);
        }
    },

    /**
     * Generate a jagged bolt path between two points
     */
    _generateBoltPath(x1, y1, x2, y2, segments) {
        const points = [{ x: x1, y: y1 }];
        const dx = x2 - x1;
        const dy = y2 - y1;

        for (let i = 1; i < segments; i++) {
            const t = i / segments;
            const jitterX = (Math.random() - 0.5) * Math.abs(dx) * 0.5;
            const jitterY = (Math.random() - 0.5) * Math.abs(dy) * 0.08;
            points.push({
                x: x1 + dx * t + jitterX,
                y: y1 + dy * t + jitterY
            });
        }

        points.push({ x: x2, y: y2 });
        return points;
    },

    /**
     * Create an SVG polyline bolt from a path array
     */
    _createSVGBolt(svg, points, strokeWidth, color, filter) {
        const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        const pointsStr = points.map(p => `${p.x},${p.y}`).join(' ');
        polyline.setAttribute('points', pointsStr);
        polyline.setAttribute('fill', 'none');
        polyline.setAttribute('stroke', color);
        polyline.setAttribute('stroke-width', strokeWidth);
        polyline.setAttribute('stroke-linecap', 'round');
        polyline.setAttribute('stroke-linejoin', 'round');
        polyline.style.filter = `drop-shadow(${filter})`;
        svg.appendChild(polyline);
        return polyline;
    },

    /**
     * Effect: Explosion - dramatic radial burst with shockwaves, debris, embers, and smoke
     */
    effectExplosion(color) {
        const overlay = this.overlay; // Capture for delayed callbacks
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        const rgb = this._hexToRgb(color);
        const hotColor = `rgb(${Math.min(255, rgb.r + 100)}, ${Math.min(255, rgb.g + 60)}, ${Math.min(255, rgb.b + 30)})`;
        const warmColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.8)`;
        const dimColor = `rgba(${Math.max(0, rgb.r - 40)}, ${Math.max(0, rgb.g - 40)}, ${Math.max(0, rgb.b - 40)}, 0.6)`;

        // Screen shake
        overlay.classList.add('takeover-shake');
        setTimeout(() => overlay.classList.remove('takeover-shake'), 600);

        // 1. Blinding screen flash on impact
        const screenFlash = document.createElement('div');
        screenFlash.className = 'explosion-screen-flash';
        screenFlash.style.background = `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.9), ${warmColor})`;
        overlay.appendChild(screenFlash);

        // 2. White-hot center core
        const core = document.createElement('div');
        core.className = 'explosion-core';
        const coreSize = Math.min(window.innerWidth, window.innerHeight) * 0.6;
        core.style.cssText = `
            width: ${coreSize}px;
            height: ${coreSize}px;
            background: radial-gradient(circle, rgba(255,255,255,0.95) 0%, ${hotColor} 30%, ${warmColor} 60%, transparent 80%);
            animation-duration: 0.8s;
        `;
        overlay.appendChild(core);

        // 3. Multiple shockwave rings at staggered times
        const ringConfigs = [
            { delay: 0, size: 100, border: 4, duration: 0.7, color: hotColor, scale: 8 },
            { delay: 100, size: 80, border: 2, duration: 0.9, color: warmColor, scale: 10 },
            { delay: 250, size: 60, border: 3, duration: 1.1, color: dimColor, scale: 12 },
        ];

        for (const rc of ringConfigs) {
            setTimeout(() => {
                if (!this.isActive) return;
                const ring = document.createElement('div');
                ring.className = 'explosion-ring';
                ring.style.cssText = `
                    width: ${rc.size}px;
                    height: ${rc.size}px;
                    border: ${rc.border}px solid ${rc.color};
                    box-shadow: 0 0 20px ${rc.color}, inset 0 0 20px ${rc.color};
                    animation-duration: ${rc.duration}s;
                `;
                // Override scale target via Web Animations API
                ring.animate([
                    { transform: 'translate(-50%, -50%) scale(0)', opacity: 1 },
                    { transform: `translate(-50%, -50%) scale(${rc.scale})`, opacity: 0 }
                ], { duration: rc.duration * 1000, easing: 'ease-out', fill: 'forwards' });
                overlay.appendChild(ring);
            }, rc.delay);
        }

        // 4. Primary debris particles — varied sizes, shapes, and colors
        const debrisCount = 60;
        const debrisColors = [color, hotColor, warmColor, '#FFFFFF', '#FFF8E1'];
        for (let i = 0; i < debrisCount; i++) {
            const particle = document.createElement('div');
            particle.className = 'explosion-particle';
            const angle = (Math.PI * 2 * i) / debrisCount + (Math.random() - 0.5) * 0.3;
            const speed = 200 + Math.random() * 600;
            const tx = Math.cos(angle) * speed;
            const ty = Math.sin(angle) * speed;
            const size = 3 + Math.random() * 12;
            const duration = 0.6 + Math.random() * 1.0;
            const pColor = debrisColors[Math.floor(Math.random() * debrisColors.length)];
            const borderRadius = Math.random() > 0.4 ? '50%' : `${Math.random() * 4}px`;
            const rotation = Math.random() * 720 - 360;

            particle.style.cssText = `
                left: ${cx}px;
                top: ${cy}px;
                width: ${size}px;
                height: ${size * (0.5 + Math.random() * 0.8)}px;
                background: ${pColor};
                border-radius: ${borderRadius};
                box-shadow: 0 0 ${4 + Math.random() * 6}px ${pColor};
            `;

            particle.animate([
                { transform: 'translate(0, 0) scale(1) rotate(0deg)', opacity: 1 },
                { transform: `translate(${tx}px, ${ty}px) scale(0.2) rotate(${rotation}deg)`, opacity: 0 }
            ], { duration: duration * 1000, easing: 'ease-out', fill: 'forwards' });

            overlay.appendChild(particle);
        }

        // 5. Ember trails — small glowing dots that linger and drift with gravity
        const emberCount = 30;
        for (let i = 0; i < emberCount; i++) {
            setTimeout(() => {
                if (!this.isActive) return;
                const ember = document.createElement('div');
                ember.className = 'explosion-ember';
                const angle = Math.random() * Math.PI * 2;
                const speed = 80 + Math.random() * 300;
                const tx = Math.cos(angle) * speed;
                const ty = Math.sin(angle) * speed;
                const gravityDrop = 100 + Math.random() * 200;
                const size = 2 + Math.random() * 5;
                const duration = 1.5 + Math.random() * 2.0;
                const emberColor = Math.random() > 0.5 ? hotColor : color;

                ember.style.cssText = `
                    left: ${cx}px;
                    top: ${cy}px;
                    width: ${size}px;
                    height: ${size}px;
                    background: ${emberColor};
                    box-shadow: 0 0 ${size * 2}px ${emberColor};
                `;

                ember.animate([
                    { transform: 'translate(0, 0)', opacity: 0.9 },
                    { transform: `translate(${tx * 0.4}px, ${ty * 0.4}px)`, opacity: 0.8, offset: 0.3 },
                    { transform: `translate(${tx}px, ${ty + gravityDrop}px)`, opacity: 0 }
                ], { duration: duration * 1000, easing: 'cubic-bezier(0.25, 0, 0.5, 1)', fill: 'forwards' });

                overlay.appendChild(ember);
            }, 100 + Math.random() * 300);
        }

        // 6. Smoke puffs — soft expanding circles
        const smokeCount = 8;
        for (let i = 0; i < smokeCount; i++) {
            setTimeout(() => {
                if (!this.isActive) return;
                const smoke = document.createElement('div');
                smoke.className = 'explosion-smoke';
                const offsetX = (Math.random() - 0.5) * 200;
                const offsetY = (Math.random() - 0.5) * 200;
                const size = 40 + Math.random() * 80;

                smoke.style.cssText = `
                    left: ${cx + offsetX}px;
                    top: ${cy + offsetY}px;
                    width: ${size}px;
                    height: ${size}px;
                    background: radial-gradient(circle, rgba(100,100,100,0.3), transparent);
                    animation-duration: ${1.5 + Math.random() * 1.0}s;
                `;
                overlay.appendChild(smoke);
            }, 200 + Math.random() * 500);
        }
    },

    /**
     * Effect: Glitch - RGB split, scan lines, displacement slices, noise, blackouts, VHS tracking
     */
    effectGlitch() {
        const overlay = this.overlay; // Capture for delayed callbacks
        const vh = window.innerHeight;
        const vw = window.innerWidth;

        // 1. Screen jitter container — everything inside shakes
        const jitter = document.createElement('div');
        jitter.className = 'glitch-jitter';
        overlay.appendChild(jitter);

        // 2. Scan lines overlay
        const scanlines = document.createElement('div');
        scanlines.className = 'glitch-scanlines';
        jitter.appendChild(scanlines);

        // 3. RGB channel split layers — red and cyan offset
        const rgbRed = document.createElement('div');
        rgbRed.className = 'glitch-rgb-layer';
        rgbRed.style.background = 'rgba(255, 0, 0, 0.08)';
        jitter.appendChild(rgbRed);

        const rgbCyan = document.createElement('div');
        rgbCyan.className = 'glitch-rgb-layer';
        rgbCyan.style.background = 'rgba(0, 255, 255, 0.08)';
        jitter.appendChild(rgbCyan);

        // Animate RGB split with random displacement
        let rgbFrame = 0;
        const rgbInterval = setInterval(() => {
            if (!this.isActive) { clearInterval(rgbInterval); return; }
            rgbFrame++;
            const offsetX = (Math.random() - 0.5) * 20;
            const offsetY = (Math.random() - 0.5) * 6;
            rgbRed.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
            rgbCyan.style.transform = `translate(${-offsetX}px, ${-offsetY}px)`;
            // Occasional intensity spike
            if (Math.random() > 0.7) {
                rgbRed.style.background = `rgba(255, 0, 0, ${0.05 + Math.random() * 0.15})`;
                rgbCyan.style.background = `rgba(0, 255, 255, ${0.05 + Math.random() * 0.15})`;
            }
        }, 50);

        // 4. Horizontal displacement slices — random horizontal bands that shift
        const createSlices = () => {
            if (!this.isActive) return;
            // Remove old slices
            jitter.querySelectorAll('.glitch-slice').forEach(s => s.remove());

            const sliceCount = 3 + Math.floor(Math.random() * 5);
            for (let i = 0; i < sliceCount; i++) {
                const slice = document.createElement('div');
                slice.className = 'glitch-slice';
                const top = Math.random() * vh;
                const height = 2 + Math.random() * 40;
                const shiftX = (Math.random() - 0.5) * 60;
                const color = ['rgba(255,0,0,0.12)', 'rgba(0,255,0,0.12)', 'rgba(0,0,255,0.12)', 'rgba(255,0,255,0.10)'][Math.floor(Math.random() * 4)];

                slice.style.cssText = `
                    top: ${top}px;
                    height: ${height}px;
                    transform: translateX(${shiftX}px);
                    background: ${color};
                `;
                jitter.appendChild(slice);
            }
        };

        // Run slices at irregular intervals
        const sliceInterval = setInterval(() => {
            if (!this.isActive) { clearInterval(sliceInterval); return; }
            createSlices();
        }, 80 + Math.random() * 120);
        createSlices();

        // 5. Static noise blocks — random colored rectangles that appear/disappear
        const createNoise = () => {
            if (!this.isActive) return;
            jitter.querySelectorAll('.glitch-noise-block').forEach(n => n.remove());
            const blockCount = 5 + Math.floor(Math.random() * 10);
            for (let i = 0; i < blockCount; i++) {
                const block = document.createElement('div');
                block.className = 'glitch-noise-block';
                const w = 10 + Math.random() * 100;
                const h = 2 + Math.random() * 20;
                const colors = ['rgba(255,255,255,0.15)', 'rgba(0,0,0,0.3)', 'rgba(255,0,0,0.1)', 'rgba(0,255,255,0.1)', 'rgba(255,0,255,0.08)'];
                block.style.cssText = `
                    left: ${Math.random() * vw}px;
                    top: ${Math.random() * vh}px;
                    width: ${w}px;
                    height: ${h}px;
                    background: ${colors[Math.floor(Math.random() * colors.length)]};
                `;
                jitter.appendChild(block);
            }
        };

        const noiseInterval = setInterval(() => {
            if (!this.isActive) { clearInterval(noiseInterval); return; }
            createNoise();
        }, 60);
        createNoise();

        // 6. Horizontal tear lines — bright lines that sweep across
        const tearInterval = setInterval(() => {
            if (!this.isActive) { clearInterval(tearInterval); return; }
            if (Math.random() > 0.5) return;
            const tear = document.createElement('div');
            tear.className = 'glitch-tear';
            const tearColors = ['rgba(255,255,255,0.5)', 'rgba(0,255,255,0.4)', 'rgba(255,0,255,0.4)'];
            tear.style.cssText = `
                top: ${Math.random() * vh}px;
                background: ${tearColors[Math.floor(Math.random() * tearColors.length)]};
                animation-duration: ${0.1 + Math.random() * 0.2}s;
            `;
            jitter.appendChild(tear);
            setTimeout(() => tear.remove(), 400);
        }, 150);

        // 7. Brief blackout flashes — screen goes black for a frame
        const blackoutTimes = [400, 900, 1200, 1800, 2400];
        for (const t of blackoutTimes) {
            setTimeout(() => {
                if (!this.isActive) return;
                if (Math.random() > 0.6) return;
                const blackout = document.createElement('div');
                blackout.className = 'glitch-blackout';
                blackout.style.animationDuration = `${40 + Math.random() * 80}ms`;
                jitter.appendChild(blackout);
                setTimeout(() => blackout.remove(), 150);
            }, t);
        }

        // 8. VHS tracking distortion bands — rolling horizontal interference
        const trackingInterval = setInterval(() => {
            if (!this.isActive) { clearInterval(trackingInterval); return; }
            if (Math.random() > 0.3) return;
            const band = document.createElement('div');
            band.className = 'glitch-tracking';
            const top = Math.random() * vh;
            const height = 10 + Math.random() * 40;
            band.style.cssText = `
                top: ${top}px;
                height: ${height}px;
                background: linear-gradient(to bottom, transparent, rgba(255,255,255,0.1), rgba(200,200,200,0.05), transparent);
                animation-duration: ${0.3 + Math.random() * 0.3}s;
            `;
            jitter.appendChild(band);
            setTimeout(() => band.remove(), 700);
        }, 200);

        // Clean up all intervals after 3.5s
        setTimeout(() => {
            clearInterval(rgbInterval);
            clearInterval(sliceInterval);
            clearInterval(noiseInterval);
            clearInterval(tearInterval);
            clearInterval(trackingInterval);
            jitter.remove();
        }, 3500);
    },

    /**
     * Render overlay content (image, text, spotlight)
     */
    renderContent(threshold, zapData) {
        const content = document.createElement('div');
        content.className = 'takeover-content';

        const imagePosition = threshold.imagePosition || 'above';
        if (imagePosition !== 'background') {
            content.classList.add(`takeover-layout-${imagePosition}`);
        }

        // Build image element (uploaded data takes priority over URL)
        const imageSrc = threshold.imageData || threshold.imageUrl;
        let mediaImg = null;
        if (imageSrc) {
            mediaImg = document.createElement('img');
            mediaImg.className = 'takeover-image';
            mediaImg.src = imageSrc;
            mediaImg.alt = '';
            if (threshold.imageMinSize) {
                mediaImg.style.minWidth = `${threshold.imageMinSize}px`;
            }
            if (threshold.imageSize) {
                mediaImg.style.maxWidth = `${threshold.imageSize}px`;
            }
            const opacity = threshold.imageOpacity ?? 100;
            if (opacity < 100) {
                mediaImg.style.opacity = Math.max(0, Math.min(100, opacity)) / 100;
            }
        }

        // Spotlight: show sender profile large
        if (threshold.spotlight && zapData) {
            const spot = document.createElement('div');
            spot.className = 'takeover-spotlight';

            if (zapData.senderProfile?.picture) {
                const pic = document.createElement('img');
                pic.className = 'takeover-spotlight-pic';
                pic.src = zapData.senderProfile.picture;
                pic.alt = '';
                pic.referrerPolicy = 'no-referrer';
                pic.onerror = () => pic.style.display = 'none';
                if (threshold.color) {
                    const rgb = this._hexToRgb(threshold.color);
                    pic.style.borderColor = threshold.color;
                    pic.style.boxShadow = `0 0 30px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.5)`;
                }
                spot.appendChild(pic);
            }

            const name = document.createElement('div');
            name.className = 'takeover-spotlight-name';
            name.textContent = zapData.senderName || 'Anonymous';
            if (threshold.color) {
                const rgb = this._hexToRgb(threshold.color);
                name.style.color = threshold.color;
                name.style.textShadow = `0 0 10px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.5), 0 0 20px rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.3)`;
            }
            spot.appendChild(name);

            const amount = document.createElement('div');
            amount.className = 'takeover-spotlight-amount';
            amount.textContent = Utils.formatAmount(zapData.amountSats, zapData.fiatAmount, zapData.fiatCurrency || ((window._widgetCurrencySettings || {}).displayCurrency || 'sats'));
            spot.appendChild(amount);

            content.appendChild(spot);
        }

        // Build text element
        let textEl = null;
        if (threshold.text) {
            textEl = document.createElement('div');
            textEl.className = 'takeover-text';
            let text = threshold.text;
            if (zapData) {
                text = text
                    .replace('{sender}', zapData.senderName || 'Anonymous')
                    .replace('{amount}', Utils.formatAmount(zapData.amountSats || 0, zapData.fiatAmount, zapData.fiatCurrency || ((window._widgetCurrencySettings || {}).displayCurrency || 'sats')));
            }
            textEl.textContent = text;
            if (threshold.color) {
                textEl.style.color = threshold.color;
            }
        }

        // Insert image and text — CSS order handles visual positioning
        if (mediaImg && imagePosition === 'background') {
            mediaImg.classList.add('takeover-image-bg');
            this.overlay.appendChild(mediaImg);
        } else if (mediaImg) {
            content.appendChild(mediaImg);
        }
        if (textEl) content.appendChild(textEl);

        if (content.children.length > 0) {
            this.overlay.appendChild(content);
        }
    },

    /**
     * Play a sound via AudioEngine (OBS compatible)
     */
    playSound(url, volume) {
        const vol = Math.min(1, Math.max(0, (volume || 80) / 100));
        AudioEngine.playFireAndForget(url, vol);
    }
};

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(TakeoverWidget);
}

window.TakeoverWidget = TakeoverWidget;
