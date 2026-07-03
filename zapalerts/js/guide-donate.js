/**
 * Guide Donate - Self-contained donation modal for obs-guide.html
 * Uses Config.AUTHOR_NPUB and Config.DEFAULT_PROFILE_RELAYS from config.js
 * Creates its own NostrTools.SimplePool to fetch the author's lightning address
 */

const GuideDonate = {
    lightningAddress: null,
    fetching: false,
    paymentCheckInterval: null,

    init() {
        document.querySelectorAll('.donation-toggle, .donation-link').forEach(el => el.addEventListener('click', () => this.open()));
        document.getElementById('donation-modal-close').addEventListener('click', () => this.close());
        document.getElementById('donation-modal').addEventListener('click', (e) => {
            if (e.target.id === 'donation-modal') this.close();
        });

        document.querySelectorAll('.modal-quick-amount').forEach(btn => {
            btn.addEventListener('click', () => {
                document.getElementById('modal-donation-amount').value = btn.dataset.amount;
            });
        });

        document.getElementById('modal-generate-invoice-btn').addEventListener('click', () => {
            this.generateInvoice();
        });

        document.getElementById('modal-copy-invoice-btn').addEventListener('click', () => {
            const invoice = document.getElementById('modal-invoice-text').value;
            navigator.clipboard.writeText(invoice).then(() => {
                const btn = document.getElementById('modal-copy-invoice-btn');
                const original = btn.textContent;
                btn.textContent = 'Copied!';
                setTimeout(() => btn.textContent = original, 2000);
            });
        });

        document.getElementById('modal-mark-paid-btn').addEventListener('click', () => {
            if (this.paymentCheckInterval) {
                clearInterval(this.paymentCheckInterval);
                this.paymentCheckInterval = null;
            }
            document.getElementById('modal-invoice-section').classList.add('hidden');
            document.getElementById('modal-payment-success').classList.remove('hidden');
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.close();
        });
    },

    open() {
        this.reset();
        document.getElementById('donation-modal').classList.remove('hidden');
    },

    close() {
        document.getElementById('donation-modal').classList.add('hidden');
        this.reset();
    },

    reset() {
        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
            this.paymentCheckInterval = null;
        }
        document.getElementById('modal-invoice-section').classList.add('hidden');
        document.getElementById('modal-invoice-error').classList.add('hidden');
        document.getElementById('modal-invoice-loading').classList.add('hidden');
        document.getElementById('modal-payment-success').classList.add('hidden');
        document.getElementById('modal-donation-amount').value = '5000';
    },

    async fetchLightningAddress() {
        if (this.lightningAddress) return this.lightningAddress;
        if (this.fetching) {
            return new Promise((resolve) => {
                const check = setInterval(() => {
                    if (!this.fetching) {
                        clearInterval(check);
                        resolve(this.lightningAddress);
                    }
                }, 100);
            });
        }

        this.fetching = true;
        try {
            const decoded = NostrTools.nip19.decode(Config.AUTHOR_NPUB);
            if (decoded.type !== 'npub') return null;
            const authorHex = decoded.data;

            const pool = new NostrTools.SimplePool();
            const relays = Config.DEFAULT_PROFILE_RELAYS.slice(0, 2);

            const profile = await new Promise((resolve) => {
                const timeout = setTimeout(() => resolve(null), 5000);
                try {
                    const sub = pool.subscribeMany(relays, [{ kinds: [0], authors: [authorHex], limit: 1 }], {
                        onevent: (event) => {
                            clearTimeout(timeout);
                            sub.close();
                            try { resolve(JSON.parse(event.content)); }
                            catch { resolve(null); }
                        },
                        oneose: () => {
                            clearTimeout(timeout);
                            sub.close();
                            resolve(null);
                        }
                    });
                } catch {
                    clearTimeout(timeout);
                    resolve(null);
                }
            });

            if (profile && profile.lud16) {
                this.lightningAddress = profile.lud16;
                return this.lightningAddress;
            }
            return null;
        } finally {
            this.fetching = false;
        }
    },

    async generateInvoice() {
        const amount = parseInt(document.getElementById('modal-donation-amount').value) || 5000;
        const amountMsats = amount * 1000;

        const invoiceSection = document.getElementById('modal-invoice-section');
        const invoiceError = document.getElementById('modal-invoice-error');
        const invoiceLoading = document.getElementById('modal-invoice-loading');
        const invoiceQr = document.getElementById('modal-invoice-qr');
        const invoiceText = document.getElementById('modal-invoice-text');
        const paymentSuccess = document.getElementById('modal-payment-success');

        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
            this.paymentCheckInterval = null;
        }

        invoiceSection.classList.add('hidden');
        invoiceError.classList.add('hidden');
        paymentSuccess.classList.add('hidden');
        invoiceLoading.classList.remove('hidden');

        try {
            const lightningAddress = await this.fetchLightningAddress();
            if (!lightningAddress) {
                throw new Error('Could not fetch lightning address from author\'s Nostr profile.');
            }

            const [username, domain] = lightningAddress.split('@');
            const lnurlpUrl = `https://${domain}/.well-known/lnurlp/${username}`;

            const lnurlResponse = await fetch(lnurlpUrl);
            if (!lnurlResponse.ok) throw new Error('Failed to fetch Lightning address info');
            const lnurlData = await lnurlResponse.json();

            if (amountMsats < lnurlData.minSendable || amountMsats > lnurlData.maxSendable) {
                const minSats = Math.ceil(lnurlData.minSendable / 1000);
                const maxSats = Math.floor(lnurlData.maxSendable / 1000);
                throw new Error(`Amount must be between ${minSats} and ${maxSats} sats`);
            }

            const callbackUrl = new URL(lnurlData.callback);
            callbackUrl.searchParams.set('amount', amountMsats.toString());

            const comment = 'Zap Alerts - Guide';
            if (lnurlData.commentAllowed && lnurlData.commentAllowed >= comment.length) {
                callbackUrl.searchParams.set('comment', comment);
            }

            const invoiceResponse = await fetch(callbackUrl.toString());
            if (!invoiceResponse.ok) throw new Error('Failed to generate invoice');
            const invoiceData = await invoiceResponse.json();

            if (invoiceData.status === 'ERROR') {
                throw new Error(invoiceData.reason || 'Failed to generate invoice');
            }

            const invoice = invoiceData.pr;
            const verifyUrl = invoiceData.verify;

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
                document.getElementById('modal-mark-paid-btn').scrollIntoView({ behavior: 'smooth', block: 'end' });
            }, 50);

            if (verifyUrl) {
                this.startPaymentVerification(verifyUrl);
            }
        } catch (error) {
            invoiceLoading.classList.add('hidden');
            invoiceError.textContent = error.message || 'Failed to generate invoice';
            invoiceError.classList.remove('hidden');
        }
    },

    startPaymentVerification(verifyUrl) {
        const invoiceSection = document.getElementById('modal-invoice-section');
        const paymentSuccess = document.getElementById('modal-payment-success');

        let attempts = 0;
        const maxAttempts = 60;

        this.paymentCheckInterval = setInterval(async () => {
            attempts++;
            try {
                const response = await fetch(verifyUrl);
                if (response.ok) {
                    const data = await response.json();
                    if (data.settled || data.paid) {
                        clearInterval(this.paymentCheckInterval);
                        this.paymentCheckInterval = null;
                        invoiceSection.classList.add('hidden');
                        paymentSuccess.classList.remove('hidden');
                        return;
                    }
                }
            } catch { /* ignore verification errors */ }

            if (attempts >= maxAttempts) {
                clearInterval(this.paymentCheckInterval);
                this.paymentCheckInterval = null;
            }
        }, 5000);
    }
};

document.addEventListener('DOMContentLoaded', () => GuideDonate.init());
