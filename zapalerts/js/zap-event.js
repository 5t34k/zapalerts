/**
 * Canonical ZapEvent type — the single data shape for all zap sources.
 * Factory with create(), validate(), fromBroadcast(), fromHistoryRecord().
 */

const ZapEvent = {
    create(fields) {
        const senderPicture = fields.senderPicture ?? null;
        const senderName = fields.senderName ?? 'Anonymous';
        const senderPubkey = fields.senderPubkey ?? null;
        return {
            eventId: fields.eventId,
            timestamp: fields.timestamp ?? Math.floor(Date.now() / 1000),
            amountSats: fields.amountSats ?? 0,
            senderPubkey,
            senderName,
            senderPicture,
            recipientPubkey: fields.recipientPubkey ?? null,
            message: fields.message ?? '',
            displayMessage: fields.displayMessage ?? fields.message ?? '',
            hasProfanity: fields.hasProfanity ?? false,
            isTest: fields.isTest ?? false,
            isMilestone: fields.isMilestone ?? false,
            milestoneAmount: fields.milestoneAmount ?? null,
            source: fields.source ?? 'nostr',
            tierMatched: fields.tierMatched ?? null,
            tags: fields.tags ?? [],
            fiatAmount: fields.fiatAmount ?? null,
            fiatCurrency: fields.fiatCurrency ?? null,
            exchangeRate: fields.exchangeRate ?? null,
            fiatFromDonor: fields.fiatFromDonor ?? false,
            // Backward compat: widgets read zapData.senderProfile?.picture
            // Alerts.display reads senderProfile.picture, .name, .displayName, .pubkey
            senderProfile: (senderPicture || senderName !== 'Anonymous') ? {
                picture: senderPicture,
                name: senderName,
                displayName: senderName,
                pubkey: senderPubkey,
                nip05: null
            } : null,
        };
    },

    validate(obj) {
        return typeof obj.eventId === 'string'
            && typeof obj.amountSats === 'number'
            && typeof obj.timestamp === 'number';
    },

    fromBroadcast(data) {
        if (data.source) return this.create(data);  // Already a ZapEvent
        return this.create({
            eventId: data.eventId,
            timestamp: data.timestamp,
            amountSats: data.amountSats,
            senderPubkey: data.senderPubkey,
            senderName: data.senderName
                || (data.senderProfile ? (data.senderProfile.displayName || data.senderProfile.name) : null),
            senderPicture: data.senderProfile?.picture || null,
            recipientPubkey: data.recipientPubkey || null,
            message: data.message || '',
            displayMessage: data.message || '',
            isTest: data.eventId?.startsWith('test-') || false,
            source: data.eventId?.startsWith('test-') ? 'test' : 'nostr',
            fiatAmount: data.fiatAmount ?? null,
            fiatCurrency: data.fiatCurrency ?? null,
            exchangeRate: data.exchangeRate ?? null,
            fiatFromDonor: data.fiatFromDonor ?? false,
        });
    },

    fromHistoryRecord(record) {
        return this.create({
            eventId: record.eventId,
            timestamp: record.timestamp,
            amountSats: record.amountSats,
            senderPubkey: record.senderPubkey,
            senderName: record.senderName || 'Anonymous',
            senderPicture: record.senderPicture || null,
            recipientPubkey: record.recipientPubkey || null,
            message: record.message || '',
            displayMessage: record.message || '',
            isTest: record.eventId?.startsWith('test-') || false,
            source: 'replay',
            tierMatched: record.tierMatched || null,
            fiatAmount: record.fiatAmount ?? null,
            fiatCurrency: record.fiatCurrency ?? null,
            exchangeRate: record.exchangeRate ?? null,
            fiatFromDonor: record.fiatFromDonor ?? false,
        });
    },
};
window.ZapEvent = ZapEvent;
