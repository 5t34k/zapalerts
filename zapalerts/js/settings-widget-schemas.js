/**
 * WidgetSchemas — Single source of truth for widget field definitions.
 *
 * Each widget's field array was previously duplicated: once in bindEvents()
 * for event binding, and once in render*Settings() for populating.
 * This file defines each schema once and provides bindAll()/populateAll()
 * to drive both phases from the same data.
 */

const WIDGET_SCHEMAS = {
    counter: {
        prefix: 'counter',
        fields: [
            { id: 'counter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'counter-show-zap-count', key: 'showZapCount', type: 'checkbox', onChange: (val) => {
                document.getElementById('counter-count-template-group').style.display = val ? '' : 'none';
            }},
            { id: 'counter-count-template', key: 'countTemplate', type: 'text' },
            { id: 'counter-count-animation', key: 'countAnimation', type: 'checkbox' },
            { id: 'counter-animation-duration', key: 'animationDuration', type: 'number' },
            { id: 'counter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'counter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'counter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'counter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'counter-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'counter-background', key: 'style.background', type: 'text' }
        ]
    },

    ticker: {
        prefix: 'ticker',
        fields: [
            { id: 'ticker-scroll-speed', key: 'scrollSpeed', type: 'number' },
            { id: 'ticker-scroll-direction', key: 'scrollDirection', type: 'text' },
            { id: 'ticker-entry-template', key: 'entryTemplate', type: 'text' },
            { id: 'ticker-separator', key: 'separator', type: 'text' },
            { id: 'ticker-max-entries', key: 'maxEntries', type: 'number' },
            { id: 'ticker-min-sats', key: 'minSats', type: 'number' },
            { id: 'ticker-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'ticker-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'ticker-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'ticker-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'ticker-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'ticker-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'ticker-background', key: 'style.background', type: 'text' }
        ]
    },

    topZap: {
        prefix: 'topzap',
        fields: [
            { id: 'topzap-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzap-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzap-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzap-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzap-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzap-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzap-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzap-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzap-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzap-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzap-background', key: 'style.background', type: 'text' }
        ]
    },

    topZapper: {
        prefix: 'topzapper',
        fields: [
            { id: 'topzapper-text-template', key: 'textTemplate', type: 'text' },
            { id: 'topzapper-min-sats', key: 'minSats', type: 'number' },
            { id: 'topzapper-show-picture', key: 'showProfilePicture', type: 'checkbox' },
            { id: 'topzapper-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'topzapper-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'topzapper-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'topzapper-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'topzapper-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'topzapper-sender-color', key: 'style.senderColor', type: 'color' },
            { id: 'topzapper-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'topzapper-background', key: 'style.background', type: 'text' }
        ]
    },

    leaderboard: {
        prefix: 'leaderboard',
        fields: [
            { id: 'leaderboard-header-text', key: 'headerText', type: 'text' },
            { id: 'leaderboard-positions', key: 'positions', type: 'number' },
            { id: 'leaderboard-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'leaderboard-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'leaderboard-show-ranks', key: 'showRankNumbers', type: 'checkbox' },
            { id: 'leaderboard-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'leaderboard-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'leaderboard-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'leaderboard-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'leaderboard-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'leaderboard-rank-color', key: 'style.rankColor', type: 'color' },
            { id: 'leaderboard-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'leaderboard-picture-size', key: 'style.pictureSize', type: 'number' },
            { id: 'leaderboard-row-spacing', key: 'style.rowSpacing', type: 'number' },
            { id: 'leaderboard-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'leaderboard-background', key: 'style.background', type: 'text' }
        ]
    },

    allZappers: {
        prefix: 'allzappers',
        fields: [
            { id: 'allzappers-show-pictures', key: 'showProfilePictures', type: 'checkbox' },
            { id: 'allzappers-layout', key: 'layout', type: 'text' },
            { id: 'allzappers-picture-size', key: 'pictureSize', type: 'number' },
            { id: 'allzappers-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'allzappers-background', key: 'style.background', type: 'text' },
            // Grid settings
            { id: 'allzappers-grid-columns', key: 'grid.maxColumns', type: 'number' },
            { id: 'allzappers-grid-rows', key: 'grid.maxRows', type: 'number' },
            { id: 'allzappers-grid-fill', key: 'grid.fillDirection', type: 'text' },
            { id: 'allzappers-grid-size-mode', key: 'grid.sizeMode', type: 'text' },
            // Title settings
            { id: 'allzappers-title-enabled', key: 'title.enabled', type: 'checkbox' },
            { id: 'allzappers-title-text', key: 'title.text', type: 'text' },
            { id: 'allzappers-title-font-size', key: 'title.fontSize', type: 'number' },
            { id: 'allzappers-title-font-color', key: 'title.fontColor', type: 'color' },
            { id: 'allzappers-title-font-family', key: 'title.fontFamily', type: 'text' },
            { id: 'allzappers-title-alignment', key: 'title.alignment', type: 'text' },
            { id: 'allzappers-title-bold', key: 'title.bold', type: 'checkbox' },
            { id: 'allzappers-title-italic', key: 'title.italic', type: 'checkbox' },
            { id: 'allzappers-title-shadow', key: 'title.textShadow', type: 'checkbox' },
            { id: 'allzappers-title-margin', key: 'title.marginBottom', type: 'number' }
        ],
        onPopulate() {
            const ws = Settings.settings.widgets?.allZappers || {};
            document.getElementById('allzappers-grid-settings').style.display =
                (ws.layout || 'flow') === 'grid' ? 'block' : 'none';
            document.getElementById('allzappers-title-settings').style.display =
                ws.title?.enabled ? 'block' : 'none';
            Settings.renderAllZappersTiers();
        }
    },

    target: {
        prefix: 'target',
        fields: [
            { id: 'target-goal-amount', key: 'goalAmount', type: 'number' },
            { id: 'target-starting-amount', key: 'startingAmount', type: 'number' },
            { id: 'target-show-values', key: 'showValues', type: 'checkbox' },
            { id: 'target-show-percentage', key: 'showPercentage', type: 'checkbox' },
            { id: 'target-text-template', key: 'textTemplate', type: 'text' },
            { id: 'target-bar-style', key: 'barStyle', type: 'text' },
            { id: 'target-bar-height', key: 'barHeight', type: 'number' },
            { id: 'target-fill-color', key: 'fillColor', type: 'color' },
            { id: 'target-bg-color', key: 'backgroundColor', type: 'color' },
            { id: 'target-border-color', key: 'borderColor', type: 'color' },
            { id: 'target-after-reached', key: 'afterReached', type: 'text' },
            { id: 'target-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'target-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'target-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'target-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'target-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'target-background', key: 'style.background', type: 'text' }
        ]
    },

    auction: {
        prefix: 'auction',
        fields: [
            { id: 'auction-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'auction-mode', key: 'mode', type: 'text' },
            { id: 'auction-header-text', key: 'headerText', type: 'text' },
            { id: 'auction-leaderboard-positions', key: 'leaderboardPositions', type: 'number' },
            { id: 'auction-show-amounts', key: 'showAmounts', type: 'checkbox' },
            { id: 'auction-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'auction-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'auction-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'auction-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'auction-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'auction-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'auction-name-color', key: 'style.nameColor', type: 'color' },
            { id: 'auction-amount-color', key: 'style.amountColor', type: 'color' },
            { id: 'auction-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'auction-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'auction-row-background', key: 'style.rowBackground', type: 'text' },
            { id: 'auction-background', key: 'style.background', type: 'text' }
        ]
    },

    poll: {
        prefix: 'poll',
        fields: [
            { id: 'poll-default-duration', key: 'defaultDuration', type: 'number' },
            { id: 'poll-instructions-text', key: 'instructionsText', type: 'text' },
            { id: 'poll-show-voters', key: 'showVoters', type: 'checkbox' },
            { id: 'poll-show-voter-names', key: 'showVoterNames', type: 'checkbox' },
            { id: 'poll-show-voter-pictures', key: 'showVoterPictures', type: 'checkbox' },
            { id: 'poll-max-voters', key: 'maxVotersPerOption', type: 'number' },
            { id: 'poll-bar-height', key: 'barHeight', type: 'number' },
            { id: 'poll-bar-style', key: 'barStyle', type: 'text' },
            { id: 'poll-winner-template', key: 'winnerTemplate', type: 'text' },
            { id: 'poll-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'poll-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'poll-header-font-size', key: 'style.headerFontSize', type: 'number' },
            { id: 'poll-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'poll-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'poll-option-name-color', key: 'style.optionNameColor', type: 'color' },
            { id: 'poll-vote-color', key: 'style.voteColor', type: 'color' },
            { id: 'poll-timer-color', key: 'style.timerColor', type: 'color' },
            { id: 'poll-header-color', key: 'style.headerColor', type: 'color' },
            { id: 'poll-background', key: 'style.background', type: 'text' }
        ],
        onPopulate() {
            const showVoters = Settings.settings.widgets?.poll?.showVoters || false;
            const el = document.getElementById('poll-voter-settings');
            if (el) el.style.display = showVoters ? '' : 'none';
        }
    },

    hypemeter: {
        prefix: 'hypemeter',
        fields: [
            { id: 'hypemeter-enabled', key: 'enabled', type: 'checkbox' },
            { id: 'hypemeter-goal-sats', key: 'goalSats', type: 'number' },
            { id: 'hypemeter-reset-on-fill', key: 'resetOnFill', type: 'checkbox' },
            { id: 'hypemeter-title-text', key: 'titleText', type: 'text' },
            { id: 'hypemeter-text-template', key: 'textTemplate', type: 'text' },
            { id: 'hypemeter-bar-height', key: 'barHeight', type: 'number' },
            { id: 'hypemeter-bar-radius', key: 'barRadius', type: 'number' },
            { id: 'hypemeter-fill-color', key: 'fillColor', type: 'color' },
            { id: 'hypemeter-track-color', key: 'trackColor', type: 'color' },
            { id: 'hypemeter-fill-gradient', key: 'fillGradient', type: 'checkbox' },
            { id: 'hypemeter-fill-gradient-end', key: 'fillGradientEnd', type: 'color' },
            { id: 'hypemeter-font-family', key: 'style.fontFamily', type: 'text' },
            { id: 'hypemeter-font-size', key: 'style.fontSize', type: 'number' },
            { id: 'hypemeter-font-weight', key: 'style.fontWeight', type: 'text' },
            { id: 'hypemeter-font-color', key: 'style.fontColor', type: 'color' },
            { id: 'hypemeter-title-font-family', key: 'style.titleFontFamily', type: 'text' },
            { id: 'hypemeter-title-font-size', key: 'style.titleFontSize', type: 'number' },
            { id: 'hypemeter-title-font-weight', key: 'style.titleFontWeight', type: 'text' },
            { id: 'hypemeter-title-color', key: 'style.titleColor', type: 'color' }
        ],
        onPopulate() {
            const fillGradient = Settings.settings.widgets?.hypemeter?.fillGradient !== false;
            const el = document.getElementById('hypemeter-gradient-end-group');
            if (el) el.style.display = fillGradient ? '' : 'none';
        }
    }
};


const WidgetSchemas = {
    /**
     * Bind change events for all widget settings (called once from Settings.bindEvents)
     */
    bindAll() {
        for (const [name, schema] of Object.entries(WIDGET_SCHEMAS)) {
            Settings.bindWidgetSettings(name, schema.fields);
            Settings.bindBackgroundBoxSettings(schema.prefix, name);
        }
    },

    /**
     * Populate all widget settings inputs from current settings (called from Settings.renderAll)
     */
    populateAll() {
        for (const [name, schema] of Object.entries(WIDGET_SCHEMAS)) {
            Settings.populateWidgetSettings(name, schema.fields);
            Settings.populateBackgroundBoxSettings(schema.prefix, name);
            if (schema.onPopulate) schema.onPopulate();
        }
    }
};

window.WIDGET_SCHEMAS = WIDGET_SCHEMAS;
window.WidgetSchemas = WidgetSchemas;
