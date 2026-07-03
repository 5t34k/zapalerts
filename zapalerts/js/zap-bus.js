/**
 * Central zap dispatcher — single emit() fans out to all registered consumers.
 * Also handles broadcast to widget windows and localStorage (OBS cross-process).
 */

const ZapBus = {
    _listeners: [],
    on(callback) { this._listeners.push(callback); return () => this.off(callback); },
    off(callback) { this._listeners = this._listeners.filter(fn => fn !== callback); },
    async emit(zapEvent) {
        if (!ZapEvent.validate(zapEvent)) {
            console.error('ZapBus: invalid ZapEvent:', zapEvent);
            return;
        }
        for (const listener of this._listeners) {
            try { await listener(zapEvent); }
            catch (error) { console.error('ZapBus listener error:', error); }
        }
    },
    broadcast(zapEvent, widgetWindows) {
        // postMessage to widget windows
        const active = (widgetWindows || []).filter(w => !w.closed);
        for (const win of active) {
            try { win.postMessage({ type: 'zap-alerts-zap', data: zapEvent }, '*'); }
            catch (e) { /* window closed */ }
        }
        // SyncBus broadcast (storage event + OBS polling fallback)
        SyncBus.publish('zap', zapEvent);
    },
    reset() { this._listeners = []; }
};
window.ZapBus = ZapBus;
