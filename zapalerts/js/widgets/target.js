/**
 * Zap Target Widget - Progress bar toward a sat goal
 */

const TargetWidget = {
    container: null,
    settings: null,
    streamStartTime: null,
    currentSats: 0,
    goalAmount: 100000,
    barFillEl: null,
    textEl: null,
    percentEl: null,

    /**
     * Initialize the widget
     */
    async init({ container, settings, streamStartTime }) {
        this.container = container;
        this.settings = settings.widgets?.target || {};
        this.streamStartTime = streamStartTime;
        this.goalAmount = this.settings.goalAmount || 100000;
        this.currentSats = this.settings.startingAmount || 0;

        this.buildUI();
        await this.loadHistoricalData();
        this.render();
    },

    /**
     * Build the widget DOM
     */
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
    },

    /**
     * Load historical totals from IndexedDB
     */
    async loadHistoricalData() {
        try {
            const since = this.streamStartTime || 0;
            const recentZaps = await History.getRecentZaps(10000);
            const filtered = since > 0
                ? recentZaps.filter(z => z.timestamp >= since)
                : recentZaps;

            for (const zap of filtered) {
                this.currentSats += zap.amountSats || 0;
            }
        } catch (error) {
            console.error('Failed to load historical data:', error);
        }
    },

    /**
     * Handle incoming zap
     */
    onZap(zapData) {
        if (this.streamStartTime && zapData.timestamp < this.streamStartTime) return;

        this.currentSats += zapData.amountSats || 0;

        // Handle reset mode: wrap around when goal is crossed
        if (this.settings.afterReached === 'reset' && this.currentSats >= this.goalAmount) {
            this.currentSats = this.currentSats - this.goalAmount;
        }

        this.render();
    },

    /**
     * Handle settings changes from the main app
     */
    onSettingsChanged(settings) {
        this.settings = settings.widgets?.target || {};
        this.goalAmount = this.settings.goalAmount || 100000;

        // Rebuild UI with new style settings
        this.container.innerHTML = '';
        this.buildUI();
        this.render();
    },

    /**
     * Render the progress bar and text
     */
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
            const template = this.settings.textTemplate || '{current} / {goal} sats';
            const currentFormatted = `<span style="color:${amountColor}">${Utils.formatSats(current)}</span>`;
            const goalFormatted = `<span style="color:${amountColor}">${Utils.formatSats(goal)}</span>`;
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
};

// Register with widget base
if (window.WidgetBase) {
    WidgetBase.registerWidget(TargetWidget);
}

window.TargetWidget = TargetWidget;
