/**
 * Donate Page - Allows non-Nostr users to send zaps via Lightning invoice
 * Implements NIP-57 zap flow with auto-generated donor identity
 */

const Donate = {
    pool: null,
    relays: [],
    recipientPubkeyHex: null,
    recipientProfile: null,
    eventId: null,
    eventData: null,
    donorIdentity: null,
    paymentCheckInterval: null,
    _pendingZapRequest: null,
    _paymentSub: null,
    _paymentSubTimeout: null,
    displayCurrency: 'sats',
    exchangeRateValue: null,
    quickAmountsSats: [1000, 10000, 21000, 50000, 100000],
    quickAmountsFiat: [1, 5, 10, 25, 50],

    DONOR_STORAGE_KEY: 'zap-alerts-donor-identity',

    /**
     * Initialize the donate page
     */
    async init() {
        try {
            // Parse URL parameters
            const params = new URLSearchParams(window.location.search);
            const npub = params.get('npub');
            const eventParam = params.get('event');
            const relaysParam = params.get('relays');

            if (!npub && !eventParam) {
                this.showError('Invalid donation link. Missing account or event parameter.');
                return;
            }

            if (!relaysParam) {
                this.showError('Invalid donation link. Missing relay configuration.');
                return;
            }

            this.relays = relaysParam.split(',').map(r => r.trim()).filter(r => r.startsWith('wss://'));
            if (this.relays.length === 0) {
                this.showError('Invalid donation link. No valid relays found.');
                return;
            }

            // Parse currency/fiat params
            this.displayCurrency = params.get('currency') || 'sats';
            const quickSatsParam = params.get('quickSats');
            const quickFiatParam = params.get('quickFiat');
            if (quickSatsParam) this.quickAmountsSats = quickSatsParam.split(',').map(Number).filter(n => n > 0);
            if (quickFiatParam) this.quickAmountsFiat = quickFiatParam.split(',').map(Number).filter(n => n > 0);

            // Connect to relays
            this.pool = new NostrTools.SimplePool();

            // If fiat mode, fetch exchange rate
            if (this.displayCurrency !== 'sats') {
                await this.fetchExchangeRate(this.displayCurrency);
            }

            // Load donor identity (if returning visitor)
            this.loadDonorIdentity();

            if (npub) {
                await this.initForNpub(npub);
            } else {
                await this.initForEvent(eventParam);
            }

            // Build quick-amount buttons and update UI for currency mode
            this.buildQuickAmounts();
            if (this.displayCurrency !== 'sats') {
                this.updateAmountUI();
            }

            // Bind UI events
            this.bindEvents();

            // Clean up on page unload
            window.addEventListener('beforeunload', () => this.cleanup());

            // Show main content
            document.getElementById('loading-state').classList.add('hidden');
            document.getElementById('main-content').classList.remove('hidden');

        } catch (error) {
            console.error('Donate init error:', error);
            this.showError('Failed to load donation page. Please try again.');
        }
    },

    /**
     * Initialize for npub mode (zapping a profile)
     */
    async initForNpub(npub) {
        const decoded = NostrTools.nip19.decode(npub);
        if (decoded.type !== 'npub') {
            throw new Error('Invalid npub');
        }
        this.recipientPubkeyHex = decoded.data;

        // Fetch profile
        this.recipientProfile = await this.fetchProfile(this.recipientPubkeyHex);
        const primalProfileUrl = `https://primal.net/p/${npub}`;
        this.renderProfile(this.recipientProfile, primalProfileUrl);

        // Set Primal link
        const primalLink = document.getElementById('primal-link');
        primalLink.href = primalProfileUrl;
    },

    /**
     * Initialize for event mode (zapping an event/note)
     */
    async initForEvent(eventParam) {
        const decoded = NostrTools.nip19.decode(eventParam);
        let eventId, eventRelays, author;

        if (decoded.type === 'nevent') {
            eventId = decoded.data.id;
            eventRelays = decoded.data.relays || [];
            author = decoded.data.author || null;
        } else if (decoded.type === 'note') {
            eventId = decoded.data;
            eventRelays = [];
            author = null;
        } else if (decoded.type === 'naddr') {
            // Addressable event (e.g. kind 30311 live activity)
            const { kind, pubkey, identifier, relays: addrRelays } = decoded.data;
            eventRelays = addrRelays || [];
            author = pubkey;

            // Store the a-tag so zap requests use it instead of a specific event ID
            this._aTag = `${kind}:${pubkey}:${identifier}`;

            // Fetch the latest replaceable event by filter
            const allRelays = [...new Set([...this.relays, ...eventRelays])];
            const event = await this.fetchAddressableEvent(kind, pubkey, identifier, allRelays);

            if (!event) {
                // Even without the event, we can still zap via the author's pubkey
                this.recipientPubkeyHex = pubkey;
                this.recipientProfile = await this.fetchProfile(pubkey);
                const streamUrl = `https://zap.stream/${eventParam}`;
                this.renderProfile(this.recipientProfile, streamUrl);
                const primalLink = document.getElementById('primal-link');
                primalLink.href = streamUrl;
                primalLink.textContent = 'Open on zap.stream ↗';
                return;
            }

            // For kind 30311, the actual streamer may be in a p tag (e.g. when streamstr publishes)
            const hostTag = event.tags.find(t => t[0] === 'p' && t[3] === 'host')
                || event.tags.find(t => t[0] === 'p');
            const streamerPubkey = hostTag ? hostTag[1] : event.pubkey;

            this.eventData = event;
            this.eventId = event.id;
            this.recipientPubkeyHex = streamerPubkey;

            this.recipientProfile = await this.fetchProfile(streamerPubkey);
            const streamUrl = `https://zap.stream/${eventParam}`;
            this.renderProfile(this.recipientProfile, streamUrl);

            this._naddrParam = eventParam;
            const primalLink = document.getElementById('primal-link');
            primalLink.href = streamUrl;
            primalLink.textContent = 'Open on zap.stream ↗';
            this.renderEvent(event, this.recipientProfile);
            return;
        } else {
            throw new Error('Invalid event identifier');
        }

        this.eventId = eventId;

        // Fetch the event from relays
        const allRelays = [...new Set([...this.relays, ...eventRelays])];
        const event = await this.fetchEvent(eventId, allRelays);

        if (!event) {
            throw new Error('Could not find the event on any relay');
        }

        this.eventData = event;
        this.recipientPubkeyHex = event.pubkey;

        // Fetch the author's profile
        this.recipientProfile = await this.fetchProfile(event.pubkey);

        // Render profile (minimal - name and picture for the event header)
        const npubId = NostrTools.nip19.npubEncode(event.pubkey);
        this.renderProfile(this.recipientProfile, `https://primal.net/p/${npubId}`);

        // Set Primal link to the event
        const noteId = NostrTools.nip19.noteEncode(eventId);
        document.getElementById('primal-link').href = `https://primal.net/e/${noteId}`;

        // Render the event card
        this.renderEvent(event, this.recipientProfile);
    },

    /**
     * Fetch a profile (kind 0) from relays
     */
    fetchProfile(pubkeyHex) {
        return new Promise((resolve) => {
            let bestProfile = null;
            let bestCreatedAt = 0;
            let eoseCount = 0;
            let resolved = false;

            const finalize = () => {
                if (resolved) return;
                resolved = true;
                if (sub) sub.close();
                clearTimeout(timeout);
                resolve(bestProfile || { pubkey: pubkeyHex });
            };

            const timeout = setTimeout(finalize, 8000);

            const sub = this.pool.subscribeMany(
                this.relays,
                [{ kinds: [0], authors: [pubkeyHex], limit: 1 }],
                {
                    onevent: (event) => {
                        if (event.created_at > bestCreatedAt) {
                            bestCreatedAt = event.created_at;
                            try {
                                const content = JSON.parse(event.content);
                                bestProfile = {
                                    pubkey: pubkeyHex,
                                    name: content.name || content.username || null,
                                    displayName: content.display_name || content.displayName || null,
                                    picture: content.picture || content.image || null,
                                    about: content.about || null,
                                    lud16: content.lud16 || null,
                                    lud06: content.lud06 || null,
                                    nip05: content.nip05 || null
                                };
                            } catch (e) {
                                console.error('Failed to parse profile:', e);
                            }
                        }
                    },
                    oneose: () => {
                        eoseCount++;
                        if (eoseCount >= this.relays.length) {
                            setTimeout(finalize, 300);
                        } else if (eoseCount === 1 && bestProfile) {
                            setTimeout(finalize, 1500);
                        }
                    }
                }
            );
        });
    },

    /**
     * Fetch an event by ID from relays
     */
    fetchEvent(eventId, relays) {
        return new Promise((resolve) => {
            let found = null;
            let resolved = false;

            const finalize = () => {
                if (resolved) return;
                resolved = true;
                if (sub) sub.close();
                clearTimeout(timeout);
                resolve(found);
            };

            const timeout = setTimeout(finalize, 8000);

            const sub = this.pool.subscribeMany(
                relays,
                [{ ids: [eventId], limit: 1 }],
                {
                    onevent: (event) => {
                        found = event;
                        finalize();
                    },
                    oneose: () => {
                        // Wait a bit after EOSE in case event arrives late
                        setTimeout(() => {
                            if (found) finalize();
                        }, 500);
                    }
                }
            );
        });
    },

    /**
     * Fetch an addressable/replaceable event by kind, pubkey, and d-tag
     */
    fetchAddressableEvent(kind, pubkey, dTag, relays) {
        return new Promise((resolve) => {
            let found = null;
            let resolved = false;

            const finalize = () => {
                if (resolved) return;
                resolved = true;
                if (sub) sub.close();
                clearTimeout(timeout);
                resolve(found);
            };

            const timeout = setTimeout(finalize, 8000);

            const sub = this.pool.subscribeMany(
                relays,
                [{ kinds: [kind], authors: [pubkey], '#d': [dTag], limit: 1 }],
                {
                    onevent: (event) => {
                        if (!found || event.created_at > found.created_at) {
                            found = event;
                        }
                    },
                    oneose: () => {
                        setTimeout(() => {
                            if (found) finalize();
                        }, 500);
                    }
                }
            );
        });
    },

    /**
     * Render the recipient profile section
     */
    renderProfile(profile, profileUrl) {
        const nameEl = document.getElementById('profile-name');
        const aboutEl = document.getElementById('profile-about');
        const pictureEl = document.getElementById('profile-picture');

        const displayName = profile.displayName || profile.name || this.truncateHex(profile.pubkey);
        if (profileUrl) {
            const a = document.createElement('a');
            a.href = profileUrl;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = displayName;
            nameEl.innerHTML = '';
            nameEl.appendChild(a);
        } else {
            nameEl.textContent = displayName;
        }

        if (profile.about) {
            aboutEl.textContent = profile.about;
            aboutEl.style.display = '';
        } else {
            aboutEl.style.display = 'none';
        }

        if (profile.picture) {
            pictureEl.src = profile.picture;
            pictureEl.onerror = () => { pictureEl.style.display = 'none'; };
        } else {
            pictureEl.style.display = 'none';
        }
    },

    /**
     * Render an event note card
     */
    renderEvent(event, authorProfile) {
        const card = document.getElementById('event-card');
        const authorPic = document.getElementById('event-author-pic');
        const authorName = document.getElementById('event-author-name');
        const timestamp = document.getElementById('event-timestamp');
        const content = document.getElementById('event-content');
        const mediaContainer = document.getElementById('event-media');
        const eventPrimalLink = document.getElementById('event-primal-link');

        // Author info
        const name = authorProfile.displayName || authorProfile.name || this.truncateHex(event.pubkey);
        if (this._naddrParam) {
            const a = document.createElement('a');
            a.href = `https://zap.stream/${this._naddrParam}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = name;
            authorName.innerHTML = '';
            authorName.appendChild(a);
        } else {
            const npub = NostrTools.nip19.npubEncode(this.recipientPubkeyHex);
            const a = document.createElement('a');
            a.href = `https://primal.net/p/${npub}`;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = name;
            authorName.innerHTML = '';
            authorName.appendChild(a);
        }

        if (authorProfile.picture) {
            authorPic.src = authorProfile.picture;
            authorPic.onerror = () => { authorPic.style.display = 'none'; };
        } else {
            authorPic.style.display = 'none';
        }

        // Timestamp
        timestamp.textContent = this.formatTimestamp(event.created_at);

        if (event.kind === 30311) {
            this.renderStreamCard(event, content, mediaContainer);
        } else {
            // Content - sanitize and render
            let textContent = event.content || '';

            // Extract media URLs from content
            const mediaUrls = [];
            const urlRegex = /(https?:\/\/[^\s]+\.(jpg|jpeg|png|gif|webp|mp4|webm|mov)(\?[^\s]*)?)/gi;
            let match;
            while ((match = urlRegex.exec(textContent)) !== null) {
                mediaUrls.push(match[1]);
            }

            // Remove media URLs from text content for cleaner display
            for (const url of mediaUrls) {
                textContent = textContent.replace(url, '').trim();
            }

            // Render text with nostr: mentions resolved to display names
            this.renderEventContent(content, textContent);

            // Render media
            mediaContainer.innerHTML = '';
            for (const url of mediaUrls) {
                const lowerUrl = url.toLowerCase().split('?')[0];
                if (lowerUrl.match(/\.(mp4|webm|mov)$/)) {
                    const video = document.createElement('video');
                    video.src = url;
                    video.controls = true;
                    video.preload = 'metadata';
                    video.style.maxWidth = '100%';
                    video.style.borderRadius = '8px';
                    mediaContainer.appendChild(video);
                } else {
                    const img = document.createElement('img');
                    img.src = url;
                    img.alt = 'Media';
                    img.loading = 'lazy';
                    img.onerror = () => { img.style.display = 'none'; };
                    mediaContainer.appendChild(img);
                }
            }
        }

        // Event link
        if (this._naddrParam) {
            eventPrimalLink.href = `https://zap.stream/${this._naddrParam}`;
            eventPrimalLink.textContent = 'Open on zap.stream ↗';
        } else {
            const noteId = NostrTools.nip19.noteEncode(event.id);
            eventPrimalLink.href = `https://primal.net/e/${noteId}`;
        }

        // Hide the top-level profile about and primal link (the event card has its own)
        document.getElementById('profile-about').style.display = 'none';
        document.getElementById('primal-link').style.display = 'none';

        card.classList.remove('hidden');
    },

    /**
     * Render a kind 30311 live stream as a rich card (thumbnail, title, status badge)
     */
    renderStreamCard(event, contentEl, mediaEl) {
        const getTag = (name) => {
            const tag = event.tags.find(t => t[0] === name);
            return tag ? tag[1] : null;
        };

        const title = getTag('title');
        const summary = getTag('summary');
        const image = getTag('image');
        const status = getTag('status'); // "live" | "ended" | "planned"

        // Build content: status badge + title + summary
        contentEl.innerHTML = '';

        if (status) {
            const badge = document.createElement('span');
            badge.className = 'stream-status-badge ' + status;
            badge.textContent = status === 'planned' ? 'SCHEDULED' : status.toUpperCase();
            contentEl.appendChild(badge);
        }

        if (title) {
            const titleEl = document.createElement('div');
            titleEl.className = 'stream-title';
            titleEl.textContent = title;
            contentEl.appendChild(titleEl);
        }

        if (summary) {
            const summaryEl = document.createElement('div');
            summaryEl.className = 'stream-summary';
            summaryEl.textContent = summary;
            contentEl.appendChild(summaryEl);
        }

        // Thumbnail image
        mediaEl.innerHTML = '';
        if (image) {
            const img = document.createElement('img');
            img.src = image;
            img.alt = title || 'Stream thumbnail';
            img.loading = 'lazy';
            img.onerror = () => { img.style.display = 'none'; };
            mediaEl.appendChild(img);
        }
    },

    /**
     * Render event content text, resolving nostr: references.
     * Handles npub/nprofile (display names) and note/nevent (linked previews).
     */
    renderEventContent(container, text) {
        container.innerHTML = '';

        // Match all nostr: references
        const refRegex = /nostr:(npub1[a-z0-9]+|nprofile1[a-z0-9]+|note1[a-z0-9]+|nevent1[a-z0-9]+)/g;
        let lastIndex = 0;
        let refMatch;
        const profileRefs = []; // { span, pubkeyHex }
        const eventRefs = [];   // { span, eventId, relays }

        while ((refMatch = refRegex.exec(text)) !== null) {
            // Add preceding plain text
            if (refMatch.index > lastIndex) {
                container.appendChild(
                    document.createTextNode(text.slice(lastIndex, refMatch.index))
                );
            }

            const bech32 = refMatch[1];
            let decoded;

            try {
                decoded = NostrTools.nip19.decode(bech32);
            } catch (e) {
                // Decoding failed — render the raw text
                container.appendChild(document.createTextNode(refMatch[0]));
                lastIndex = refMatch.index + refMatch[0].length;
                continue;
            }

            if (decoded.type === 'npub' || decoded.type === 'nprofile') {
                // Profile mention — show @shortname, resolve display name
                const pubkeyHex = decoded.type === 'npub' ? decoded.data : decoded.data.pubkey;
                const span = document.createElement('span');
                span.className = 'mention';
                span.textContent = '@' + bech32.slice(0, 8) + '...';
                container.appendChild(span);
                profileRefs.push({ span, pubkeyHex });

            } else if (decoded.type === 'note' || decoded.type === 'nevent') {
                // Event reference — show linked preview
                const eventId = decoded.type === 'note' ? decoded.data : decoded.data.id;
                const eventRelays = decoded.type === 'nevent' ? (decoded.data.relays || []) : [];
                const noteId = NostrTools.nip19.noteEncode(eventId);

                const link = document.createElement('a');
                link.className = 'note-ref';
                link.href = `https://primal.net/e/${noteId}`;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.textContent = noteId.slice(0, 12) + '...';
                container.appendChild(link);
                eventRefs.push({ link, eventId, relays: eventRelays });
            }

            lastIndex = refMatch.index + refMatch[0].length;
        }

        // Add remaining plain text after last reference
        if (lastIndex < text.length) {
            container.appendChild(document.createTextNode(text.slice(lastIndex)));
        }

        // Fetch profiles for all mentions in parallel
        for (const { span, pubkeyHex } of profileRefs) {
            this.fetchProfile(pubkeyHex).then(profile => {
                const displayName = profile.displayName || profile.name || null;
                if (displayName) {
                    span.textContent = '@' + displayName;
                }
            }).catch(() => {});
        }

        // Fetch events for all note references in parallel
        for (const { link, eventId, relays } of eventRefs) {
            const allRelays = [...new Set([...this.relays, ...relays])];
            this.fetchEvent(eventId, allRelays).then(event => {
                if (event && event.content) {
                    const preview = event.content.length > 80
                        ? event.content.slice(0, 80) + '...'
                        : event.content;
                    link.textContent = preview;
                }
            }).catch(() => {});
        }
    },

    // =========================================================================
    // Donor Identity Management
    // =========================================================================

    /**
     * Load existing donor identity from localStorage (if any)
     */
    loadDonorIdentity() {
        try {
            const stored = localStorage.getItem(this.DONOR_STORAGE_KEY);
            if (stored) {
                this.donorIdentity = JSON.parse(stored);
                console.log('Loaded existing donor identity:', this.donorIdentity.npub);
                // Pre-fill donor name if previously saved
                if (this.donorIdentity.donorName) {
                    document.getElementById('donor-name').value = this.donorIdentity.donorName;
                }
                return;
            }
        } catch (e) {
            console.warn('Failed to load donor identity:', e);
        }
        // No identity yet - will be created on first donation
        this.donorIdentity = null;
    },

    /**
     * Ensure donor identity exists, creating if needed. Publishes kind 0 only when necessary.
     */
    async ensureDonorIdentity(profileName) {
        if (!this.donorIdentity) {
            // First-time donor: generate keypair
            const secretKey = NostrTools.generateSecretKey();
            const pubkey = NostrTools.getPublicKey(secretKey);

            this.donorIdentity = {
                secretKeyHex: this.bytesToHex(secretKey),
                pubkeyHex: pubkey,
                npub: NostrTools.nip19.npubEncode(pubkey),
                currentName: null
            };

            console.log('Created new donor identity:', this.donorIdentity.npub);
            await this.publishDonorProfile(profileName);
        } else if (profileName !== this.donorIdentity.currentName) {
            // Name changed since last donation
            await this.publishDonorProfile(profileName);
        }
    },

    /**
     * Publish or update the donor's kind 0 profile metadata
     */
    async publishDonorProfile(displayName) {
        const secretKey = this.hexToBytes(this.donorIdentity.secretKeyHex);
        const name = 'ZA' + this.donorIdentity.pubkeyHex.substring(0, 6);

        const event = {
            kind: 0,
            created_at: Math.floor(Date.now() / 1000),
            tags: [],
            content: JSON.stringify({ name: name, display_name: displayName, picture: 'https://r2.primal.net/cache/a/fe/63/afe6338ae3573ee6aa5ab004db40d512a5c934979b468e04fbee8d3dd84861a4.png' })
        };

        const signed = NostrTools.finalizeEvent(event, secretKey);

        try {
            await Promise.allSettled(
                this.relays.flatMap(relay => this.pool.publish([relay], signed))
            );
            this.donorIdentity.currentName = name;
            localStorage.setItem(this.DONOR_STORAGE_KEY, JSON.stringify(this.donorIdentity));
            console.log('Published donor profile with name:', name);
        } catch (error) {
            console.warn('Failed to publish donor profile:', error);
        }
    },

    // =========================================================================
    // NIP-57 Zap Flow
    // =========================================================================

    /**
     * Generate a donation invoice using the NIP-57 zap flow
     */
    async generateInvoice() {
        const amountInput = document.getElementById('donate-amount');
        const nameInput = document.getElementById('donor-name');
        const messageInput = document.getElementById('donate-message');
        const generateBtn = document.getElementById('generate-invoice-btn');

        const donorName = nameInput.value.trim();
        const message = messageInput.value.trim();
        const isFiatMode = this.displayCurrency !== 'sats' && this.exchangeRateValue;
        let amountSats;
        let fiatAmount = null;
        if (isFiatMode) {
            fiatAmount = parseFloat(amountInput.value) || 5;
            amountSats = Math.round(fiatAmount * this.exchangeRateValue);
        } else {
            amountSats = parseInt(amountInput.value) || 1000;
        }
        const amountMsats = amountSats * 1000;

        // Clean up any previous payment detection
        this.cleanup();

        // UI state
        generateBtn.disabled = true;
        this.hideElement('invoice-section');
        this.hideElement('invoice-error');
        this.hideElement('payment-success');
        this.showElement('invoice-loading');

        try {
            // Step 1: Ensure donor identity exists and profile name is current
            const profileName = donorName ? `${donorName} [Zap Alerts]` : '[Zap Alerts]';
            await this.ensureDonorIdentity(profileName);

            // Save raw donor name for pre-filling on next visit
            this.donorIdentity.donorName = donorName || '';
            localStorage.setItem(this.DONOR_STORAGE_KEY, JSON.stringify(this.donorIdentity));

            // Step 2: Get recipient's lightning address
            const lightningAddress = this.recipientProfile?.lud16;
            if (!lightningAddress) {
                throw new Error('Recipient does not have a Lightning address configured.');
            }

            // Step 3: Fetch LNURL-pay endpoint
            const [username, domain] = lightningAddress.split('@');
            const lnurlpUrl = `https://${domain}/.well-known/lnurlp/${username}`;

            const lnurlResponse = await fetch(lnurlpUrl);
            if (!lnurlResponse.ok) {
                throw new Error('Failed to fetch Lightning address info.');
            }
            const lnurlData = await lnurlResponse.json();

            // Validate NIP-57 support
            if (!lnurlData.allowsNostr || !lnurlData.nostrPubkey) {
                throw new Error('Recipient\'s Lightning provider does not support Nostr zaps (NIP-57).');
            }

            // Check amount bounds
            if (amountMsats < lnurlData.minSendable || amountMsats > lnurlData.maxSendable) {
                const minSats = Math.ceil(lnurlData.minSendable / 1000);
                const maxSats = Math.floor(lnurlData.maxSendable / 1000);
                throw new Error(`Amount must be between ${minSats} and ${maxSats} sats.`);
            }

            // Step 4: Create and sign zap request (kind 9734) using nostr-tools nip57
            const zapRequestEvent = NostrTools.nip57.makeZapRequest({
                profile: this.recipientPubkeyHex,
                event: this.eventId || null,
                amount: amountMsats,
                comment: message,
                relays: this.relays
            });

            // For addressable events (kind 30311 etc.), add the "a" tag so the
            // zap receipt can be matched by a-tag filters (NIP-57 §appendix G)
            if (this._aTag) {
                zapRequestEvent.tags.push(['a', this._aTag]);
            }

            // Client identification (all zap requests from donate page)
            zapRequestEvent.tags.push(['client', 'zapalerts']);

            // Fiat metadata when in fiat mode
            if (isFiatMode && fiatAmount !== null) {
                zapRequestEvent.tags.push(['fiat', this.displayCurrency.toUpperCase(), fiatAmount.toFixed(2)]);
            }

            const secretKey = this.hexToBytes(this.donorIdentity.secretKeyHex);
            const signedZapRequest = NostrTools.finalizeEvent(zapRequestEvent, secretKey);
            this._pendingZapRequest = signedZapRequest;
            console.log('[Donate] Signed zap request:', JSON.stringify(signedZapRequest));

            // Step 5: Send zap request to LNURL callback
            // Use manual URL construction with encodeURIComponent instead of URLSearchParams
            // because URLSearchParams encodes spaces as '+' (per x-www-form-urlencoded),
            // but LNURL servers expect RFC 3986 '%20' encoding. With '+', the JSON in the
            // nostr param gets mangled, causing signature verification to fail in clients.
            const callbackBase = lnurlData.callback;
            const sep = callbackBase.includes('?') ? '&' : '?';
            const callbackParams = `amount=${amountMsats}&nostr=${encodeURIComponent(JSON.stringify(signedZapRequest))}`;
            const callbackUrlStr = callbackBase + sep + callbackParams;

            console.log('[Donate] Callback URL:', callbackUrlStr);
            const invoiceResponse = await fetch(callbackUrlStr);
            if (!invoiceResponse.ok) {
                throw new Error('Failed to generate invoice from Lightning provider.');
            }
            const invoiceData = await invoiceResponse.json();
            console.log('[Donate] Invoice response:', JSON.stringify(invoiceData));

            if (invoiceData.status === 'ERROR') {
                throw new Error(invoiceData.reason || 'Failed to generate invoice.');
            }

            const invoice = invoiceData.pr;
            const verifyUrl = invoiceData.verify;

            // Step 6: Display QR code
            this.hideElement('invoice-loading');
            this.displayInvoice(invoice);

            // Step 7: Start payment verification - prefer verify URL, fall back to relay subscription
            const formData = { name: donorName, amount: amountInput.value, message: message };
            if (verifyUrl) {
                this.startPaymentVerification(verifyUrl, formData);
            }
            // Always subscribe to relays for kind 9735 as backup (or primary if no verifyUrl)
            this.startRelayPaymentDetection(formData);

        } catch (error) {
            console.error('Invoice generation failed:', error);
            this.hideElement('invoice-loading');
            const errorDiv = document.getElementById('invoice-error');
            errorDiv.textContent = error.message || 'Failed to generate invoice.';
            errorDiv.classList.remove('hidden');
        } finally {
            generateBtn.disabled = false;
        }
    },

    /**
     * Display a BOLT11 invoice with QR code
     */
    displayInvoice(invoice) {
        const invoiceSection = document.getElementById('invoice-section');
        const invoiceQr = document.getElementById('invoice-qr');
        const invoiceStatus = document.getElementById('invoice-status');

        // Generate QR code
        const qr = qrcode(0, 'M');
        qr.addData(invoice.toUpperCase());
        qr.make();
        invoiceQr.innerHTML = '';
        const qrImg = document.createElement('img');
        qrImg.src = qr.createDataURL(5, 8);
        qrImg.alt = 'Lightning Invoice QR Code';
        invoiceQr.appendChild(qrImg);

        // Store invoice for copy button
        this._currentInvoice = invoice;

        invoiceStatus.textContent = 'Waiting for payment...';
        invoiceSection.classList.remove('hidden');

        // Scroll to invoice
        setTimeout(() => {
            invoiceSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 50);
    },

    /**
     * Poll for payment verification
     */
    startPaymentVerification(verifyUrl, formData) {
        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
        }

        const invoiceStatus = document.getElementById('invoice-status');
        let attempts = 0;
        const maxAttempts = 60; // 5 minutes at 5s intervals

        this.paymentCheckInterval = setInterval(async () => {
            attempts++;

            try {
                const response = await fetch(verifyUrl);
                if (response.ok) {
                    const data = await response.json();
                    if (data.settled || data.paid) {
                        clearInterval(this.paymentCheckInterval);
                        this.paymentCheckInterval = null;
                        this.onPaymentSuccess(formData);
                        return;
                    }
                }
            } catch (error) {
                console.error('Payment verification error:', error);
            }

            if (attempts >= maxAttempts) {
                clearInterval(this.paymentCheckInterval);
                this.paymentCheckInterval = null;
                invoiceStatus.textContent = 'Verification timed out. If you paid, thank you!';
            } else {
                const remaining = Math.floor((maxAttempts - attempts) * 5 / 60);
                invoiceStatus.textContent = `Waiting for payment... (${remaining}m remaining)`;
            }
        }, 5000);
    },

    /**
     * Detect payment by subscribing to relays for kind 9735 (zap receipt)
     */
    startRelayPaymentDetection(formData) {
        if (this._paymentSub) {
            this._paymentSub.close();
            this._paymentSub = null;
        }
        if (this._paymentSubTimeout) {
            clearTimeout(this._paymentSubTimeout);
            this._paymentSubTimeout = null;
        }

        const zapRequest = this._pendingZapRequest;
        if (!zapRequest) {
            console.warn('[Donate] No pending zap request, cannot start relay payment detection');
            return;
        }

        console.log('[Donate] Starting relay subscription for kind 9735, matching zap request id:', zapRequest.id);

        const since = zapRequest.created_at - 5;
        const sub = this.pool.subscribeMany(
            this.relays,
            [{ kinds: [9735], '#p': [this.recipientPubkeyHex], since }],
            {
                onevent: (event) => {
                    const descriptionTag = event.tags.find(t => t[0] === 'description');
                    if (!descriptionTag?.[1]) return;

                    // Match by parsing the description and comparing the zap request id
                    try {
                        const descEvent = JSON.parse(descriptionTag[1]);
                        if (descEvent.id === zapRequest.id) {
                            console.log('[Donate] Payment detected via relay subscription!');
                            this.cleanup();
                            this.onPaymentSuccess(formData);
                        }
                    } catch (e) {
                        console.warn('[Donate] Failed to parse description tag:', e);
                    }
                },
                oneose: () => {
                    console.log('[Donate] EOSE received for kind 9735 subscription');
                }
            }
        );

        this._paymentSub = sub;

        // Timeout after 10 minutes
        this._paymentSubTimeout = setTimeout(() => {
            console.log('[Donate] Relay payment detection timed out (10 min)');
            if (this._paymentSub) {
                this._paymentSub.close();
                this._paymentSub = null;
            }
            this._paymentSubTimeout = null;
        }, 10 * 60 * 1000);
    },

    /**
     * Clean up payment detection (subscriptions, intervals, timeouts)
     */
    cleanup() {
        if (this.paymentCheckInterval) {
            clearInterval(this.paymentCheckInterval);
            this.paymentCheckInterval = null;
        }
        if (this._paymentSub) {
            this._paymentSub.close();
            this._paymentSub = null;
        }
        if (this._paymentSubTimeout) {
            clearTimeout(this._paymentSubTimeout);
            this._paymentSubTimeout = null;
        }
        this._pendingZapRequest = null;
    },

    /**
     * Handle successful payment - show success then reset form
     */
    onPaymentSuccess(formData) {
        this.hideElement('invoice-section');
        this.showElement('payment-success');

        // After 4 seconds, hide success and show form again with same data
        setTimeout(() => {
            this.hideElement('payment-success');

            // Re-fill form with previous values to encourage another zap
            if (formData.name) {
                document.getElementById('donor-name').value = formData.name;
            }
            document.getElementById('donate-amount').value = formData.amount;
            if (formData.message) {
                document.getElementById('donate-message').value = formData.message;
            }
        }, 4000);
    },

    // =========================================================================
    // UI Event Binding
    // =========================================================================

    /**
     * Bind all UI event listeners
     */
    bindEvents() {
        // Generate invoice button
        document.getElementById('generate-invoice-btn').addEventListener('click', () => {
            this.generateInvoice();
        });

        // Copy invoice button
        document.getElementById('copy-invoice-btn').addEventListener('click', () => {
            if (this._currentInvoice) {
                navigator.clipboard.writeText(this._currentInvoice).then(() => {
                    const btn = document.getElementById('copy-invoice-btn');
                    btn.textContent = 'Copied!';
                    setTimeout(() => { btn.textContent = 'Copy Invoice'; }, 2000);
                });
            }
        });
    },

    // =========================================================================
    // Fiat / Currency Support
    // =========================================================================

    /**
     * Fetch exchange rate from CoinGecko + Coinbase, average results.
     * Self-contained since donate.html doesn't load exchange-rate.js.
     */
    async fetchExchangeRate(currency) {
        const curr = currency.toLowerCase();
        const apis = [
            {
                url: `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=${curr}`,
                parse: (data) => data.bitcoin?.[curr]
            },
            {
                url: `https://api.coinbase.com/v2/exchange-rates?currency=BTC`,
                parse: (data) => parseFloat(data.data?.rates?.[currency.toUpperCase()])
            }
        ];

        const prices = [];
        for (const api of apis) {
            try {
                const resp = await fetch(api.url);
                if (resp.ok) {
                    const data = await resp.json();
                    const price = api.parse(data);
                    if (price && price > 0) prices.push(price);
                }
            } catch (e) {
                console.warn('Exchange rate fetch failed:', e);
            }
        }

        if (prices.length === 0) {
            console.error('Failed to fetch exchange rate from any source');
            return;
        }

        const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
        this.exchangeRateValue = 100_000_000 / avgPrice;
        console.log(`Exchange rate: 1 ${currency} = ${this.exchangeRateValue.toFixed(0)} sats (BTC price: ${avgPrice})`);
    },

    /**
     * Update amount input and label for fiat mode
     */
    updateAmountUI() {
        const hint = document.getElementById('amount-unit-hint');
        if (hint) {
            hint.textContent = `(${this.displayCurrency.toUpperCase()})`;
        }
        const amountInput = document.getElementById('donate-amount');
        amountInput.value = '5';
        amountInput.min = '1';
        amountInput.max = '10000';
        amountInput.step = '0.01';
    },

    /**
     * Build quick-amount buttons dynamically based on currency mode
     */
    buildQuickAmounts() {
        const container = document.getElementById('quick-amounts');
        if (!container) return;
        container.innerHTML = '';

        const isFiat = this.displayCurrency !== 'sats';
        const amounts = isFiat ? this.quickAmountsFiat : this.quickAmountsSats;

        for (const amount of amounts) {
            const btn = document.createElement('button');
            btn.className = 'quick-amount-btn';
            btn.dataset.amount = amount;
            if (isFiat) {
                btn.textContent = this.formatFiatShort(amount, this.displayCurrency);
            } else {
                btn.textContent = amount >= 1000 ? `${amount / 1000}k` : amount.toString();
            }
            btn.addEventListener('click', () => {
                document.getElementById('donate-amount').value = amount;
            });
            container.appendChild(btn);
        }
    },

    /**
     * Format a fiat amount with currency symbol (compact, for buttons)
     */
    formatFiatShort(amount, currency) {
        try {
            return new Intl.NumberFormat('en-US', {
                style: 'currency',
                currency: currency.toUpperCase(),
                minimumFractionDigits: 0,
                maximumFractionDigits: amount < 1 ? 2 : 0,
            }).format(amount);
        } catch (e) {
            return `${amount} ${currency.toUpperCase()}`;
        }
    },

    // =========================================================================
    // Utility Helpers
    // =========================================================================

    showError(message) {
        document.getElementById('loading-state').classList.add('hidden');
        const errorState = document.getElementById('error-state');
        document.getElementById('error-message').textContent = message;
        errorState.classList.remove('hidden');
    },

    showElement(id) {
        document.getElementById(id).classList.remove('hidden');
    },

    hideElement(id) {
        document.getElementById(id).classList.add('hidden');
    },

    truncateHex(hex) {
        if (!hex || hex.length < 16) return hex || 'Unknown';
        return `${hex.slice(0, 8)}...${hex.slice(-8)}`;
    },

    formatTimestamp(unixTimestamp) {
        const date = new Date(unixTimestamp * 1000);
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        if (diffDays < 7) return `${diffDays}d ago`;

        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
    },

    /**
     * Convert a Uint8Array to hex string
     */
    bytesToHex(bytes) {
        return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    },

    /**
     * Convert a hex string to Uint8Array
     */
    hexToBytes(hex) {
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < hex.length; i += 2) {
            bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
        }
        return bytes;
    }
};

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    Donate.init();
});
