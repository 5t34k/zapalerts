/**
 * ModalManager — reusable modal show/hide/escape/overlay-click
 *
 * Handles the mechanical plumbing of showing and hiding modals:
 * - Close/cancel button binding (by ID convention: `${modalId}-close`, `${modalId}-cancel`)
 * - Overlay click to close
 * - Escape key to close
 *
 * Callback logic (e.g. what happens on confirm) stays in the caller.
 */

const ModalManager = {
    modals: new Map(),

    /**
     * Register a modal for managed show/hide behavior.
     * @param {string} modalId - The DOM id of the modal element
     * @param {object} [options]
     * @param {Function} [options.onClose] - Called when the modal is hidden
     * @returns {{ show: Function, hide: Function } | null}
     */
    register(modalId, options = {}) {
        const modal = document.getElementById(modalId);
        if (!modal) return null;

        const show = () => modal.classList.remove('hidden');
        const hide = () => {
            modal.classList.add('hidden');
            options.onClose?.();
        };

        // Auto-bind close/cancel buttons by convention
        document.getElementById(`${modalId}-close`)?.addEventListener('click', hide);
        document.getElementById(`${modalId}-cancel`)?.addEventListener('click', hide);

        // Overlay click
        modal.addEventListener('click', (e) => {
            if (e.target === modal) hide();
        });

        // Escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) hide();
        });

        this.modals.set(modalId, { show, hide, modal });
        return { show, hide };
    },

    show(id) { this.modals.get(id)?.show(); },
    hide(id) { this.modals.get(id)?.hide(); }
};

window.ModalManager = ModalManager;
