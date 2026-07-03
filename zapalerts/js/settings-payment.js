/**
 * PaymentService — Lightning address resolution and invoice generation (no DOM)
 * PaymentUI — Parameterized donation panel UI (DOM binding)
 */

const PaymentService = {
    authorLightningAddress: null,
    _fetching: false,

    /**
     * Fetch the author's lightning address from their Nostr profile (lud16 field).
     * Called lazily when generating donation invoices to avoid concurrent relay requests.
     */
    async fetchAuthorLightningAddress(settings) {
        if (this._fetching) {
            // Wait for existing fetch to complete
            return new Promise((resolve) => {
                const checkInterval = setInterval(() => {
                    if (!this._fetching) {
                        clearInterval(checkInterval);
                        resolve(this.authorLightningAddress);
                    }
                }, 100);
            });
        }

        if (!window.Config || !Config.AUTHOR_NPUB) {
            console.error('Config.AUTHOR_NPUB not defined');
            return null;
        }

        this._fetching = true;

        try {
            const authorHex = Config.getAuthorHexPubkey();
            if (!authorHex) {
                console.error('Failed to get author hex pubkey');
                return null;
            }

            const pool = window.Nostr?.getPool();
            if (!pool) {
                console.error('Nostr pool not available');
                return null;
            }

            // Get enabled relays, limit to first 2
            const relaySettings = settings?.relays || [];
            let relays = relaySettings.filter(r => r.enabled).map(r => r.url);
            if (relays.length === 0) {
                relays = Config.DEFAULT_PROFILE_RELAYS.slice(0, 2);
            } else {
                relays = relays.slice(0, 2);
            }

            const profile = await new Promise((resolve) => {
                const timeout = setTimeout(() => {
                    resolve(null);
                }, 5000);

                try {
                    const sub = pool.subscribeMany(
                        relays,
                        [{ kinds: [0], authors: [authorHex], limit: 1 }],
                        {
                            onevent: (event) => {
                                clearTimeout(timeout);
                                sub.close();
                                try {
                                    resolve(JSON.parse(event.content));
                                } catch (e) {
                                    resolve(null);
                                }
                            },
                            oneose: () => {
                                clearTimeout(timeout);
                                sub.close();
                                resolve(null);
                            }
                        }
                    );
                } catch (error) {
                    clearTimeout(timeout);
                    console.error('Error fetching author profile:', error);
                    resolve(null);
                }
            });

            if (profile && profile.lud16) {
                this.authorLightningAddress = profile.lud16;
                console.log('Fetched author lightning address:', this.authorLightningAddress);
                return this.authorLightningAddress;
            } else {
                console.warn('Author profile does not have a lud16 lightning address');
                return null;
            }
        } catch (error) {
            console.error('Failed to fetch author lightning address:', error);
            return null;
        } finally {
            this._fetching = false;
        }
    },

    /**
     * Get the author's lightning address, fetching if not cached
     */
    async getAuthorLightningAddress(settings) {
        if (this.authorLightningAddress) {
            return this.authorLightningAddress;
        }
        return this.fetchAuthorLightningAddress(settings);
    },

    /**
     * Generate a Lightning invoice via LNURL-pay
     * @param {string} lightningAddress - e.g. "user@domain.com"
     * @param {number} amountSats - Amount in sats
     * @param {string} comment - Comment to attach
     * @returns {{ invoice: string, verifyUrl: string|null }}
     */
    async generateInvoice(lightningAddress, amountSats, comment) {
        const amountMsats = amountSats * 1000;
        const [username, domain] = lightningAddress.split('@');
        const lnurlpUrl = `https://${domain}/.well-known/lnurlp/${username}`;

        const lnurlResponse = await fetch(lnurlpUrl);
        if (!lnurlResponse.ok) {
            throw new Error('Failed to fetch Lightning address info');
        }
        const lnurlData = await lnurlResponse.json();

        if (amountMsats < lnurlData.minSendable || amountMsats > lnurlData.maxSendable) {
            const minSats = Math.ceil(lnurlData.minSendable / 1000);
            const maxSats = Math.floor(lnurlData.maxSendable / 1000);
            throw new Error(`Amount must be between ${minSats} and ${maxSats} sats`);
        }

        const callbackUrl = new URL(lnurlData.callback);
        callbackUrl.searchParams.set('amount', amountMsats.toString());

        if (comment && lnurlData.commentAllowed && lnurlData.commentAllowed >= comment.length) {
            callbackUrl.searchParams.set('comment', comment);
        }

        const invoiceResponse = await fetch(callbackUrl.toString());
        if (!invoiceResponse.ok) {
            throw new Error('Failed to generate invoice');
        }
        const invoiceData = await invoiceResponse.json();

        if (invoiceData.status === 'ERROR') {
            throw new Error(invoiceData.reason || 'Failed to generate invoice');
        }

        return { invoice: invoiceData.pr, verifyUrl: invoiceData.verify || null };
    }
};


/**
 * PaymentUI — drives a donation panel, parameterized by element IDs.
 *
 * elementConfig: {
 *   amountId, invoiceSectionId, invoiceErrorId, invoiceLoadingId,
 *   invoiceQrId, invoiceTextId, paymentSuccessId
 * }
 */
const PaymentUI = {
    _intervals: new Map(),

    /**
     * Reset a donation panel to its initial state
     */
    resetPanel(elementConfig) {
        const key = elementConfig.invoiceSectionId;
        if (this._intervals.has(key)) {
            clearInterval(this._intervals.get(key));
            this._intervals.delete(key);
        }

        document.getElementById(elementConfig.invoiceSectionId).classList.add('hidden');
        document.getElementById(elementConfig.invoiceErrorId).classList.add('hidden');
        document.getElementById(elementConfig.invoiceLoadingId).classList.add('hidden');
        document.getElementById(elementConfig.paymentSuccessId).classList.add('hidden');
        document.getElementById(elementConfig.amountId).value = '5000';
    },

    /**
     * Generate invoice and show QR in the donation panel
     * @param {object} elementConfig - Element ID map
     * @param {string} comment - Comment for the payment
     * @param {object} settings - Current app settings (for relay info)
     */
    async handleDonate(elementConfig, comment, settings) {
        const amount = parseInt(document.getElementById(elementConfig.amountId).value) || 5000;

        const invoiceSection = document.getElementById(elementConfig.invoiceSectionId);
        const invoiceError = document.getElementById(elementConfig.invoiceErrorId);
        const invoiceLoading = document.getElementById(elementConfig.invoiceLoadingId);
        const invoiceQr = document.getElementById(elementConfig.invoiceQrId);
        const invoiceText = document.getElementById(elementConfig.invoiceTextId);
        const paymentSuccess = document.getElementById(elementConfig.paymentSuccessId);

        // Clear any existing payment check
        const key = elementConfig.invoiceSectionId;
        if (this._intervals.has(key)) {
            clearInterval(this._intervals.get(key));
            this._intervals.delete(key);
        }

        // Reset state
        invoiceSection.classList.add('hidden');
        invoiceError.classList.add('hidden');
        paymentSuccess.classList.add('hidden');
        invoiceLoading.classList.remove('hidden');

        try {
            const lightningAddress = await PaymentService.getAuthorLightningAddress(settings);
            if (!lightningAddress) {
                throw new Error('Could not fetch lightning address from author\'s Nostr profile. Make sure the author has a lud16 address set.');
            }

            const { invoice, verifyUrl } = await PaymentService.generateInvoice(lightningAddress, amount, comment);

            // Generate QR code
            const qr = qrcode(0, 'M');
            qr.addData(invoice.toUpperCase());
            qr.make();
            invoiceQr.innerHTML = '';
            const qrImg = document.createElement('img');
            qrImg.src = qr.createDataURL(4, 8);
            qrImg.alt = 'Invoice QR Code';
            invoiceQr.appendChild(qrImg);

            invoiceText.value = invoice;

            invoiceLoading.classList.add('hidden');
            invoiceSection.classList.remove('hidden');

            setTimeout(() => {
                invoiceSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);

            if (verifyUrl) {
                this._startVerification(key, verifyUrl, invoiceSection, paymentSuccess);
            }
        } catch (error) {
            console.error('Failed to generate invoice:', error);
            invoiceLoading.classList.add('hidden');
            invoiceError.textContent = error.message || 'Failed to generate invoice';
            invoiceError.classList.remove('hidden');
        }
    },

    /**
     * Poll for payment verification
     */
    _startVerification(key, verifyUrl, invoiceSection, paymentSuccess) {
        let attempts = 0;
        const maxAttempts = 60; // 5 minutes at 5 second intervals

        const intervalId = setInterval(async () => {
            attempts++;

            try {
                const response = await fetch(verifyUrl);
                if (response.ok) {
                    const data = await response.json();

                    if (data.settled || data.paid) {
                        clearInterval(intervalId);
                        this._intervals.delete(key);

                        invoiceSection.classList.add('hidden');
                        paymentSuccess.classList.remove('hidden');
                        return;
                    }
                }
            } catch (error) {
                console.error('Payment verification error:', error);
            }

            if (attempts >= maxAttempts) {
                clearInterval(intervalId);
                this._intervals.delete(key);
            }
        }, 5000);

        this._intervals.set(key, intervalId);
    },

    /**
     * Mark a panel as paid (manual "Mark as Paid" button)
     */
    markPaid(elementConfig) {
        const key = elementConfig.invoiceSectionId;
        if (this._intervals.has(key)) {
            clearInterval(this._intervals.get(key));
            this._intervals.delete(key);
        }
        document.getElementById(elementConfig.invoiceSectionId).classList.add('hidden');
        document.getElementById(elementConfig.paymentSuccessId).classList.remove('hidden');
    }
};

// Element configs for the two donation panels
PaymentUI.SIDEBAR_CONFIG = {
    amountId: 'donation-amount',
    invoiceSectionId: 'invoice-section',
    invoiceErrorId: 'invoice-error',
    invoiceLoadingId: 'invoice-loading',
    invoiceQrId: 'invoice-qr',
    invoiceTextId: 'invoice-text',
    paymentSuccessId: 'payment-success'
};

PaymentUI.MODAL_CONFIG = {
    amountId: 'modal-donation-amount',
    invoiceSectionId: 'modal-invoice-section',
    invoiceErrorId: 'modal-invoice-error',
    invoiceLoadingId: 'modal-invoice-loading',
    invoiceQrId: 'modal-invoice-qr',
    invoiceTextId: 'modal-invoice-text',
    paymentSuccessId: 'modal-payment-success'
};

window.PaymentService = PaymentService;
window.PaymentUI = PaymentUI;
