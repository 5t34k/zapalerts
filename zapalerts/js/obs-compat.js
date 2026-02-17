/**
 * OBS Compatibility Layer
 * - Custom dropdown replacements for <select> (OBS mode only)
 * - Hex text inputs beside every <input type="color"> (all modes)
 */

const ObsCompat = {
    _enhanced: new WeakSet(),

    init() {
        if (App.obsMode) {
            this.enhanceAllSelects();
        }
        this.enhanceAllColorInputs();
        this.observeDOM();

        // Global click-outside handler to close all custom dropdowns
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.obs-select-wrapper')) {
                document.querySelectorAll('.obs-select-wrapper.open').forEach(w => w.classList.remove('open'));
            }
        });
    },

    // ── Custom Select Dropdowns (OBS mode) ──

    enhanceAllSelects() {
        document.querySelectorAll('select').forEach(sel => this.enhanceSelect(sel));
    },

    enhanceSelect(selectEl) {
        if (this._enhanced.has(selectEl)) return;
        this._enhanced.add(selectEl);

        // Create wrapper
        const wrapper = document.createElement('div');
        wrapper.className = 'obs-select-wrapper';
        selectEl.parentNode.insertBefore(wrapper, selectEl);
        wrapper.appendChild(selectEl);

        // Trigger button
        const trigger = document.createElement('div');
        trigger.className = 'obs-select-trigger';
        trigger.tabIndex = 0;
        trigger.setAttribute('role', 'combobox');
        trigger.setAttribute('aria-haspopup', 'listbox');
        wrapper.appendChild(trigger);

        // Options list
        const list = document.createElement('div');
        list.className = 'obs-select-list';
        list.setAttribute('role', 'listbox');
        wrapper.appendChild(list);

        let focusedIndex = -1;

        const buildOptions = () => {
            list.innerHTML = '';
            const options = selectEl.options;
            for (let i = 0; i < options.length; i++) {
                const opt = document.createElement('div');
                opt.className = 'obs-select-option';
                if (options[i].value === selectEl.value) opt.classList.add('active');
                opt.textContent = options[i].textContent;
                opt.dataset.value = options[i].value;
                opt.dataset.index = i;
                opt.setAttribute('role', 'option');
                opt.addEventListener('click', (e) => {
                    e.stopPropagation();
                    selectEl.value = options[i].value;
                    selectEl.dispatchEvent(new Event('change', { bubbles: true }));
                    wrapper.classList.remove('open');
                    trigger.focus();
                });
                list.appendChild(opt);
            }
        };

        const updateTriggerText = () => {
            const selected = selectEl.options[selectEl.selectedIndex];
            trigger.textContent = selected ? selected.textContent : '';
        };

        buildOptions();
        updateTriggerText();

        // Toggle dropdown on trigger click
        trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const wasOpen = wrapper.classList.contains('open');
            // Close all others
            document.querySelectorAll('.obs-select-wrapper.open').forEach(w => {
                if (w !== wrapper) w.classList.remove('open');
            });
            if (wasOpen) {
                wrapper.classList.remove('open');
            } else {
                buildOptions();
                wrapper.classList.add('open');
                focusedIndex = selectEl.selectedIndex;
                updateFocus();
            }
        });

        const updateFocus = () => {
            const opts = list.querySelectorAll('.obs-select-option');
            opts.forEach((o, i) => {
                o.classList.toggle('focused', i === focusedIndex);
            });
            if (opts[focusedIndex]) {
                opts[focusedIndex].scrollIntoView({ block: 'nearest' });
            }
        };

        // Keyboard navigation (keydown only — avoids Mac CEF double-fire on keyup)
        trigger.addEventListener('keydown', (e) => {
            const opts = list.querySelectorAll('.obs-select-option');
            const isOpen = wrapper.classList.contains('open');

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!isOpen) {
                    buildOptions();
                    wrapper.classList.add('open');
                    focusedIndex = selectEl.selectedIndex;
                } else {
                    focusedIndex = Math.min(focusedIndex + 1, opts.length - 1);
                }
                updateFocus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (isOpen) {
                    focusedIndex = Math.max(focusedIndex - 1, 0);
                    updateFocus();
                }
            } else if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (isOpen && opts[focusedIndex]) {
                    opts[focusedIndex].click();
                } else if (!isOpen) {
                    buildOptions();
                    wrapper.classList.add('open');
                    focusedIndex = selectEl.selectedIndex;
                    updateFocus();
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                wrapper.classList.remove('open');
            }
        });

        // Override .value property to keep trigger text in sync with programmatic changes
        const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
        Object.defineProperty(selectEl, 'value', {
            get() {
                return descriptor.get.call(this);
            },
            set(v) {
                descriptor.set.call(this, v);
                updateTriggerText();
            },
            configurable: true
        });

        // Also watch for selectedIndex changes
        const idxDescriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
        Object.defineProperty(selectEl, 'selectedIndex', {
            get() {
                return idxDescriptor.get.call(this);
            },
            set(v) {
                idxDescriptor.set.call(this, v);
                updateTriggerText();
            },
            configurable: true
        });

        // Watch for dynamically-added <option> elements
        const optionObserver = new MutationObserver(() => {
            updateTriggerText();
        });
        optionObserver.observe(selectEl, { childList: true });
    },

    // ── Hex Color Inputs (all modes) ──

    enhanceAllColorInputs() {
        document.querySelectorAll('input[type="color"]').forEach(el => this.enhanceColorInput(el));
    },

    enhanceColorInput(colorEl) {
        if (this._enhanced.has(colorEl)) return;
        this._enhanced.add(colorEl);

        // Create wrapper
        const wrapper = document.createElement('span');
        wrapper.className = 'obs-color-wrapper';
        colorEl.parentNode.insertBefore(wrapper, colorEl);
        wrapper.appendChild(colorEl);

        // Hex text input
        const hexInput = document.createElement('input');
        hexInput.type = 'text';
        hexInput.className = 'obs-hex-input';
        hexInput.maxLength = 7;
        hexInput.placeholder = '#FFFFFF';
        hexInput.value = colorEl.value.toUpperCase();
        hexInput.disabled = colorEl.disabled;
        wrapper.appendChild(hexInput);

        const HEX_RE = /^#([0-9A-Fa-f]{3}){1,2}$/;

        // Expand 3-char hex to 6-char
        const expandHex = (hex) => {
            if (hex.length === 4) {
                return '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
            }
            return hex;
        };

        // Color picker → hex input (skip if hex input is focused to avoid overwriting typing)
        const syncFromColor = () => {
            if (document.activeElement === hexInput) return;
            hexInput.value = colorEl.value.toUpperCase();
            hexInput.classList.remove('obs-hex-invalid');
        };
        colorEl.addEventListener('input', syncFromColor);
        colorEl.addEventListener('change', syncFromColor);

        // Hex input → visual validation while typing (no color update)
        hexInput.addEventListener('input', () => {
            let val = hexInput.value.trim();
            if (val && val[0] !== '#') val = '#' + val;
            hexInput.value = val;

            if (HEX_RE.test(val) || val.length <= 1) {
                hexInput.classList.remove('obs-hex-invalid');
            } else {
                hexInput.classList.add('obs-hex-invalid');
            }
        });

        // On blur, apply valid hex to color picker or reset invalid value
        hexInput.addEventListener('blur', () => {
            const val = hexInput.value.trim();
            if (HEX_RE.test(val)) {
                hexInput.classList.remove('obs-hex-invalid');
                colorEl.value = expandHex(val);
                colorEl.dispatchEvent(new Event('change', { bubbles: true }));
                hexInput.value = colorEl.value.toUpperCase();
            } else {
                hexInput.value = colorEl.value.toUpperCase();
                hexInput.classList.remove('obs-hex-invalid');
            }
        });

        // Override color input .value for programmatic sync
        const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        Object.defineProperty(colorEl, 'value', {
            get() {
                return descriptor.get.call(this);
            },
            set(v) {
                descriptor.set.call(this, v);
                hexInput.value = (v || '').toUpperCase();
                hexInput.classList.remove('obs-hex-invalid');
            },
            configurable: true
        });

        // Sync disabled state
        const attrObserver = new MutationObserver(() => {
            hexInput.disabled = colorEl.disabled;
        });
        attrObserver.observe(colorEl, { attributes: true, attributeFilter: ['disabled'] });
    },

    // ── DOM Observer for dynamically-added elements ──

    observeDOM() {
        const observer = new MutationObserver((mutations) => {
            let hasNew = false;
            for (const m of mutations) {
                for (const node of m.addedNodes) {
                    if (node.nodeType !== 1) continue;
                    if (node.matches?.('select') || node.matches?.('input[type="color"]') ||
                        node.querySelector?.('select') || node.querySelector?.('input[type="color"]')) {
                        hasNew = true;
                        break;
                    }
                }
                if (hasNew) break;
            }
            if (!hasNew) return;

            if (App.obsMode) this.enhanceAllSelects();
            this.enhanceAllColorInputs();
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }
};
