/**
 * All Zappers Widget - Shows every unique person who zapped this stream
 */

class AllZappersWidget extends WidgetBase {
    constructor() {
        super('allZappers');
        this.initZapperTotals();
        this.titleEl = null;
        this.listEl = null;
    }

    buildUI() {
        const style = this.settings.style || {};

        if (style.background && style.background !== 'transparent') {
            this.container.style.background = style.background;
        }

        // Title element (created but visibility controlled by settings)
        this.titleEl = document.createElement('div');
        this.titleEl.className = 'allzappers-title';
        this.container.appendChild(this.titleEl);

        // List element
        this.listEl = document.createElement('div');
        this.listEl.className = 'allzappers-list';
        this.container.appendChild(this.listEl);
    }

    processHistoricalData(zaps) {
        this.zapperTotals.clear();
        for (const zap of zaps) {
            this.updateZapperTotal(zap);
        }
    }

    onZap(zapData) {
        if (!this.isInStreamWindow(zapData)) return;
        if (!zapData.senderPubkey) return;

        this.updateZapperTotal(zapData);
        this.render();
    }

    /**
     * Find the matching tier for a given amount
     */
    findTier(amountSats) {
        const tiers = this.settings.tiers || [];
        // Sort descending by minSats to match highest tier first
        const sorted = [...tiers].sort((a, b) => b.minSats - a.minSats);
        for (const tier of sorted) {
            const max = tier.maxSats === 'Infinity' ? Infinity : (tier.maxSats ?? Infinity);
            if (amountSats >= tier.minSats && amountSats <= max) {
                return tier;
            }
        }
        return tiers[0] || null; // fallback to first tier
    }

    renderTitle() {
        const titleConfig = this.settings.title || {};

        if (!titleConfig.enabled) {
            this.titleEl.style.display = 'none';
            return;
        }

        this.titleEl.style.display = 'block';
        this.titleEl.style.fontSize = `${titleConfig.fontSize || 24}px`;
        this.titleEl.style.color = titleConfig.fontColor || '#FFFFFF';
        this.titleEl.style.fontFamily = titleConfig.fontFamily || 'Arial, sans-serif';
        this.titleEl.style.textAlign = titleConfig.alignment || 'center';
        this.titleEl.style.fontWeight = titleConfig.bold ? 'bold' : 'normal';
        this.titleEl.style.fontStyle = titleConfig.italic ? 'italic' : 'normal';
        this.titleEl.style.marginBottom = `${titleConfig.marginBottom || 16}px`;

        if (titleConfig.textShadow) {
            this.titleEl.style.textShadow = '2px 2px 4px rgba(0,0,0,0.8)';
        } else {
            this.titleEl.style.textShadow = 'none';
        }

        this.titleEl.textContent = titleConfig.text || 'All Zappers';
    }

    buildEntryHtml(entry, style, showPictures, pictureSize) {
        const tier = this.findTier(entry.totalSats);
        const color = tier?.color || style.fontColor || '#FFFFFF';
        const fontSize = tier?.fontSize || style.fontSize || 16;
        const fontWeight = tier?.fontWeight || style.fontWeight || 'normal';
        const glow = tier?.glow;

        const glowStyle = glow ? `text-shadow:0 0 8px ${color}, 0 0 16px ${color}` : '';
        const itemStyle = 'display:flex;align-items:center;gap:8px;';

        let html = `<div style="${itemStyle}">`;

        // Profile picture (only if enabled)
        if (showPictures) {
            if (entry.picture) {
                html += `<img src="${Utils.escapeHtml(entry.picture)}" alt=""
                    style="width:${pictureSize}px;height:${pictureSize}px;border-radius:50%;object-fit:cover;flex-shrink:0"
                    onerror="this.style.display='none'" referrerpolicy="no-referrer">`;
            } else {
                // Placeholder circle when no picture
                html += `<div style="width:${pictureSize}px;height:${pictureSize}px;border-radius:50%;background:rgba(255,255,255,0.1);flex-shrink:0"></div>`;
            }
        }

        // Name
        html += `<span style="color:${color};font-size:${fontSize}px;font-weight:${fontWeight};${glowStyle}">${Utils.escapeHtml(entry.name)}</span>`;

        html += '</div>';
        return html;
    }

    buildOverflowHtml(count, style, showPictures, pictureSize) {
        const fontSize = style.fontSize || 16;
        const itemStyle = 'display:flex;align-items:center;gap:8px;';

        let html = `<div style="${itemStyle}">`;

        // Lightning bolt emoji as profile picture
        if (showPictures) {
            html += `<div style="width:${pictureSize}px;height:${pictureSize}px;border-radius:50%;background:rgba(255,255,255,0.1);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:${pictureSize * 0.6}px">⚡</div>`;
        }

        // "And X more" text - italic and slightly dimmer
        html += `<span style="color:rgba(255,255,255,0.7);font-size:${fontSize}px;font-style:italic">And ${count} more</span>`;

        html += '</div>';
        return html;
    }

    render() {
        // Render title first
        this.renderTitle();

        const entries = this.getSortedZappers();
        const style = this.settings.style || {};
        const showPictures = this.settings.showProfilePictures !== false; // default true
        const layout = this.settings.layout || 'flow';
        const pictureSize = this.settings.pictureSize || 36;

        this.listEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        if (style.textShadow) {
            this.listEl.style.textShadow = style.textShadow;
        }

        if (entries.length === 0) {
            this.listEl.innerHTML = '';
            this.listEl.style.cssText = '';
            return;
        }

        if (layout === 'grid') {
            this.renderGrid(entries, style, showPictures, pictureSize);
        } else {
            this.renderFlow(entries, style, showPictures, pictureSize);
        }
    }

    renderFlow(entries, style, showPictures, pictureSize) {
        this.listEl.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:center';
        this.listEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        if (style.textShadow) {
            this.listEl.style.textShadow = style.textShadow;
        }

        let html = '';
        entries.forEach(entry => {
            html += this.buildEntryHtml(entry, style, showPictures, pictureSize);
        });

        this.listEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }

    renderGrid(entries, style, showPictures, pictureSize) {
        const gridConfig = this.settings.grid || {};
        const maxColumns = gridConfig.maxColumns || 3;
        const maxRows = gridConfig.maxRows || 5;
        const fillDirection = gridConfig.fillDirection || 'rows';
        const sizeMode = gridConfig.sizeMode || 'grow';

        const maxSlots = maxColumns * maxRows;
        const totalEntries = entries.length;
        const hasOverflow = totalEntries > maxSlots;

        // If overflow, we need one slot for "And X more"
        const displaySlots = hasOverflow ? maxSlots - 1 : Math.min(totalEntries, maxSlots);
        const overflowCount = hasOverflow ? totalEntries - displaySlots : 0;
        const entriesToShow = entries.slice(0, displaySlots);

        // Calculate actual grid dimensions
        let actualRows, actualColumns;
        if (sizeMode === 'fixed') {
            // Always use full grid size
            actualRows = maxRows;
            actualColumns = maxColumns;
        } else {
            // Grow mode - calculate minimum needed
            const totalSlots = hasOverflow ? displaySlots + 1 : displaySlots;
            if (fillDirection === 'rows') {
                // Fill rows first: columns stay at max, rows grow
                actualColumns = maxColumns;
                actualRows = Math.ceil(totalSlots / maxColumns);
            } else {
                // Fill columns first: rows stay at max, columns grow
                actualRows = maxRows;
                actualColumns = Math.ceil(totalSlots / maxRows);
            }
        }

        // Set up grid CSS
        if (fillDirection === 'columns') {
            // Top to bottom, then next column
            this.listEl.style.cssText = `
                display: grid;
                grid-template-rows: repeat(${actualRows}, auto);
                grid-auto-flow: column;
                grid-auto-columns: 1fr;
                gap: 12px;
                align-items: start;
            `;
            // Limit columns in fixed mode
            if (sizeMode === 'fixed') {
                this.listEl.style.gridTemplateColumns = `repeat(${actualColumns}, 1fr)`;
            }
        } else {
            // Left to right, then next row (default)
            this.listEl.style.cssText = `
                display: grid;
                grid-template-columns: repeat(${actualColumns}, 1fr);
                gap: 12px;
                align-items: start;
            `;
            // Limit rows in fixed mode
            if (sizeMode === 'fixed') {
                this.listEl.style.gridTemplateRows = `repeat(${actualRows}, auto)`;
            }
        }

        this.listEl.style.fontFamily = style.fontFamily || 'Arial, sans-serif';
        if (style.textShadow) {
            this.listEl.style.textShadow = style.textShadow;
        }

        // Build HTML
        let html = '';

        // Render entries
        entriesToShow.forEach(entry => {
            html += this.buildEntryHtml(entry, style, showPictures, pictureSize);
        });

        // Render overflow indicator if needed
        if (hasOverflow) {
            html += this.buildOverflowHtml(overflowCount, style, showPictures, pictureSize);
        }

        // In fixed mode, add empty placeholder cells if needed
        if (sizeMode === 'fixed') {
            const usedSlots = entriesToShow.length + (hasOverflow ? 1 : 0);
            const emptySlots = maxSlots - usedSlots;
            for (let i = 0; i < emptySlots; i++) {
                html += '<div style="visibility:hidden;height:1px"></div>';
            }
        }

        this.listEl.innerHTML = DOMPurify.sanitize(html, {
            ALLOWED_TAGS: ['div', 'span', 'img'],
            ALLOWED_ATTR: ['style', 'src', 'alt', 'onerror', 'referrerpolicy']
        });
    }
}

// Register with widget runtime
if (window.WidgetRuntime) {
    WidgetRuntime.registerWidget(new AllZappersWidget());
}

window.AllZappersWidget = AllZappersWidget;
