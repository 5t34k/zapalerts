/**
 * Counter Widget - Running total of sats received this stream
 */

class CounterWidget extends WidgetBase {
    constructor() {
        super('counter');
        this.totalSats = 0;
        this.totalFiat = 0;
        this.zapCount = 0;
        this.displayedSats = 0;
        this.displayedFiat = 0;
        this.animationFrame = null;
    }

    buildUI() {
        const style = this.settings.style || {};

        // Note: container positioning is handled by widget-base.js background box wrapper
        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        this.textEl = document.createElement('div');
        this.textEl.className = 'counter-text';
        this.textEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.textEl.style.fontSize = `${style.fontSize || 48}px`;
        this.textEl.style.fontWeight = style.fontWeight || 'bold';
        this.textEl.style.color = style.fontColor || '#FFFFFF';
        if (style.textShadow) {
            this.textEl.style.textShadow = style.textShadow;
        }
        this.textEl.style.whiteSpace = 'nowrap';

        this.container.appendChild(this.textEl);
    }

    processHistoricalData(zaps) {
        this.totalSats = 0;
        this.totalFiat = 0;
        this.zapCount = 0;
        for (const zap of zaps) {
            this.totalSats += zap.amountSats || 0;
            this.totalFiat += this.getZapFiatAmount(zap);
            this.zapCount++;
        }
        this.displayedSats = this.totalSats;
        this.displayedFiat = this.totalFiat;
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;

        this.totalSats += zapData.amountSats || 0;
        this.totalFiat += this.getZapFiatAmount(zapData);
        this.zapCount++;

        if (this.settings.countAnimation) {
            this.animateCount();
        } else {
            this.displayedSats = this.totalSats;
            this.displayedFiat = this.totalFiat;
            this.render();
        }
    }

    /**
     * Animate the counter counting up to the new total
     */
    animateCount() {
        if (this.animationFrame) {
            cancelAnimationFrame(this.animationFrame);
        }

        const startSats = this.displayedSats;
        const endSats = this.totalSats;
        const startFiat = this.displayedFiat;
        const endFiat = this.totalFiat;
        const duration = this.settings.animationDuration || 1000;
        const startTime = performance.now();

        const step = (now) => {
            const elapsed = now - startTime;
            const progress = Math.min(elapsed / duration, 1);
            // Ease out cubic
            const eased = 1 - Math.pow(1 - progress, 3);

            this.displayedSats = Math.round(startSats + (endSats - startSats) * eased);
            this.displayedFiat = startFiat + (endFiat - startFiat) * eased;
            this.render();

            if (progress < 1) {
                this.animationFrame = requestAnimationFrame(step);
            } else {
                this.displayedSats = endSats;
                this.displayedFiat = endFiat;
                this.render();
                this.animationFrame = null;
            }
        };

        this.animationFrame = requestAnimationFrame(step);
    }

    render() {
        const style = this.settings.style || {};
        const amountColor = style.amountColor || '#FFD700';
        const formattedAmount = `<span style="color:${amountColor}">${this.formatDisplayAmount(this.displayedSats, this.displayedFiat)}</span>`;

        let template;
        if (this.settings.showZapCount) {
            template = this.settings.countTemplate || '{amount} ({count} zaps)';
        } else {
            template = this.settings.textTemplate || 'Total: {amount}';
        }

        const text = template
            .replace('{amount}', formattedAmount)
            .replace('{count}', this.zapCount);

        this.textEl.innerHTML = DOMPurify.sanitize(text, {
            ALLOWED_TAGS: ['span'],
            ALLOWED_ATTR: ['style']
        });
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new CounterWidget());
}

window.CounterWidget = CounterWidget;
