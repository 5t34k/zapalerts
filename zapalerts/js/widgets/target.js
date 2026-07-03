/**
 * Zap Target Widget - Progress bar toward a sat goal
 */

class TargetWidget extends WidgetBase {
    constructor() {
        super('target');
        this.currentSats = 0;
        this.currentFiat = 0;
        this.goalAmount = 100000;
        this.barFillEl = null;
        this.textEl = null;
        this.percentEl = null;
    }

    // Custom init: sets goalAmount/startingAmount before standard lifecycle
    async init(options) {
        this.container = options.container;
        this.streamStartTime = options.streamStartTime;
        this.settings = options.settings.widgets?.[this.settingsKey] || {};
        this.goalAmount = this.settings.goalAmount || 100000;
        this.currentSats = this.settings.startingAmount || 0;

        this.buildUI();
        await this.loadHistoricalData();
        this.render();
    }

    buildUI() {
        const style = this.settings.style || {};
        const barHeight = this.settings.barHeight || 40;
        const isRounded = this.settings.barStyle !== 'square';

        // Container layout for progress bar content
        this.container.style.display = 'flex';
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';
        this.container.style.justifyContent = 'center';
        this.container.style.width = '100%';

        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        // Wrapper for bar + text
        const wrapper = document.createElement('div');
        wrapper.className = 'target-wrapper';
        wrapper.style.width = '100%';
        wrapper.style.maxWidth = '800px';

        // Bar container (background + border)
        const barContainer = document.createElement('div');
        barContainer.className = 'target-bar-container';
        barContainer.style.width = '100%';
        barContainer.style.height = `${barHeight}px`;
        barContainer.style.backgroundColor = this.settings.backgroundColor || '#333333';
        barContainer.style.border = `2px solid ${this.settings.borderColor || '#555555'}`;
        barContainer.style.borderRadius = isRounded ? `${barHeight / 2}px` : '4px';
        barContainer.style.overflow = 'hidden';
        barContainer.style.position = 'relative';

        // Bar fill
        this.barFillEl = document.createElement('div');
        this.barFillEl.className = 'target-bar-fill';
        this.barFillEl.style.height = '100%';
        this.barFillEl.style.width = '0%';
        this.barFillEl.style.backgroundColor = this.settings.fillColor || '#FFD700';
        this.barFillEl.style.borderRadius = isRounded ? `${barHeight / 2}px` : '0';
        this.barFillEl.style.transition = 'width 0.5s ease';

        barContainer.appendChild(this.barFillEl);
        wrapper.appendChild(barContainer);

        // Text element
        this.textEl = document.createElement('div');
        this.textEl.className = 'target-text';
        this.textEl.style.marginTop = '12px';
        this.textEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.textEl.style.fontSize = `${style.fontSize || 24}px`;
        this.textEl.style.fontWeight = style.fontWeight || 'bold';
        this.textEl.style.color = style.fontColor || '#FFFFFF';
        if (style.textShadow) {
            this.textEl.style.textShadow = style.textShadow;
        }
        wrapper.appendChild(this.textEl);

        // Percentage element
        this.percentEl = document.createElement('div');
        this.percentEl.className = 'target-percent';
        this.percentEl.style.marginTop = '4px';
        this.percentEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        this.percentEl.style.fontSize = `${Math.max(16, (style.fontSize || 24) - 6)}px`;
        this.percentEl.style.fontWeight = 'normal';
        this.percentEl.style.color = style.percentColor || '#FFFFFF';
        if (style.textShadow) {
            this.percentEl.style.textShadow = style.textShadow;
        }
        wrapper.appendChild(this.percentEl);

        this.container.appendChild(wrapper);
    }

    processHistoricalData(zaps) {
        for (const zap of zaps) {
            this.currentSats += zap.amountSats || 0;
            this.currentFiat += this.getZapFiatAmount(zap);
        }
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;

        this.currentSats += zapData.amountSats || 0;
        this.currentFiat += this.getZapFiatAmount(zapData);

        // Handle reset mode: wrap around when goal is crossed
        if (this.settings.afterReached === 'reset' && this.currentSats >= this.goalAmount) {
            const ratio = this.currentFiat > 0 ? (this.currentSats - this.goalAmount) / this.currentSats : 0;
            this.currentSats = this.currentSats - this.goalAmount;
            this.currentFiat = this.currentFiat * ratio;
        }

        this.render();
    }

    onSettingsChanged(settings) {
        super.onSettingsChanged(settings);
        this.goalAmount = this.settings.goalAmount || 100000;

        // Rebuild UI with new style settings
        this.container.innerHTML = '';
        this.buildUI();
        this.render();
    }

    render() {
        const goal = this.goalAmount;
        const current = this.currentSats;
        const percent = goal > 0 ? (current / goal) * 100 : 0;
        const style = this.settings.style || {};
        const amountColor = style.amountColor || '#FFD700';

        // Update bar fill width (capped at 100% visually)
        const fillPercent = Math.min(100, percent);
        this.barFillEl.style.width = `${fillPercent}%`;

        // Update text
        if (this.settings.showValues !== false) {
            const template = this.settings.textTemplate || '{current} / {goal}';
            const currentFormatted = `<span style="color:${amountColor}">${this.formatDisplayAmount(current, this.currentFiat)}</span>`;
            const goalFormatted = `<span style="color:${amountColor}">${this.formatDisplayAmount(goal, null)}</span>`;
            const percentFormatted = `${Math.floor(percent)}%`;

            const text = template
                .replace('{current}', currentFormatted)
                .replace('{goal}', goalFormatted)
                .replace('{percent}', percentFormatted);

            this.textEl.innerHTML = DOMPurify.sanitize(text, {
                ALLOWED_TAGS: ['span'],
                ALLOWED_ATTR: ['style']
            });
            this.textEl.style.display = '';
        } else {
            this.textEl.style.display = 'none';
        }

        // Update percentage
        if (this.settings.showPercentage) {
            this.percentEl.textContent = `${Math.floor(percent)}%`;
            this.percentEl.style.display = '';
        } else {
            this.percentEl.style.display = 'none';
        }
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new TargetWidget());
}

window.TargetWidget = TargetWidget;
