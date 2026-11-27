(() => {
    'use strict';

    // Conditionally load Popover polyfill only when native support is missing
    const popoverReady = (() => {
        if (Object.hasOwn(HTMLElement.prototype, 'popover')) {
            return Promise.resolve(true);
        }
        return import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js')
            .then(() => true)
            .catch(() => false);
    })();

    // Safe JSON localStorage helpers
    function readJsonStorage(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return parsed ?? fallback;
        } catch {
            return fallback;
        }
    }

    function writeJsonStorage(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch {
            return false;
        }
    }

    function removeStorage(key) {
        try {
            localStorage.removeItem(key);
        } catch {
            // Ignore storage access errors
        }
    }

    // Safe relative/same-origin redirect validator
    function getSafeRedirectUrl(candidate, fallback = 'index.html') {
        if (!candidate) return fallback;
        try {
            const resolved = new URL(candidate, window.location.href);
            if (resolved.origin === window.location.origin && (resolved.protocol === 'http:' || resolved.protocol === 'https:' || resolved.protocol === 'file:')) {
                return resolved.href;
            }
        } catch {
            // Fall through to fallback
        }
        return fallback;
    }

    // Top-layer display transition probe & exit fallback (animate-to-from-top-layer)
    let supportsDisplayTransition;
    function canTransitionDisplay() {
        if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
        if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
            return false;
        }
        const probe = document.createElement('div');
        probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
        document.body.appendChild(probe);
        getComputedStyle(probe).display;
        probe.style.display = 'none';
        supportsDisplayTransition = getComputedStyle(probe).display === 'block';
        probe.remove();
        return supportsDisplayTransition;
    }

    function supportsTopLayerExit() {
        return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
    }

    async function closeTopLayerDialog(dialog) {
        if (!dialog || !dialog.open) return;
        if (!supportsTopLayerExit()) {
            dialog.setAttribute('data-closing', '');
            const animations = dialog.getAnimations({ subtree: true });
            if (animations.length > 0) {
                await Promise.race([
                    Promise.allSettled(animations.map((a) => a.finished)),
                    new Promise((resolve) => setTimeout(resolve, 600)),
                ]);
            }
            if (!dialog.hasAttribute('data-closing')) return;
            dialog.removeAttribute('data-closing');
        }
        dialog.close();
    }

    // Live Store Hours Status (IST / Asia/Kolkata)
    function updateStoreStatus() {
        const badges = document.querySelectorAll('[data-store-status]');
        if (!badges.length) return;

        let weekday = 'Mon';
        let minutesNow = 12 * 60;
        try {
            const parts = new Intl.DateTimeFormat('en-US', {
                timeZone: 'Asia/Kolkata',
                weekday: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            }).formatToParts(new Date());
            const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
            weekday = map.weekday || 'Mon';
            const hr = Number(map.hour) % 24;
            const min = Number(map.minute) || 0;
            minutesNow = hr * 60 + min;
        } catch {
            const now = new Date();
            weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()];
            minutesNow = now.getHours() * 60 + now.getMinutes();
        }

        const schedule = {
            Sun: { open: 9 * 60, close: 18 * 60, openLabel: '9:00 AM' },
            Sat: { open: 9 * 60, close: 20 * 60, openLabel: '9:00 AM' },
        };
        const hours = schedule[weekday] || { open: 8 * 60, close: 21 * 60, openLabel: '8:00 AM' };
        const isOpen = minutesNow >= hours.open && minutesNow < hours.close;

        badges.forEach((pill) => {
            pill.classList.toggle('is-closed', !isOpen);
            const textEl = pill.querySelector('.store-status-text');
            if (textEl) {
                textEl.textContent = isOpen ? 'Open Now' : `Closed · Opens ${hours.openLabel}`;
            }
        });
    }

    // Single-tree responsive navbar (ResizeObserver width measurement)
    function initNavbar() {
        const header = document.getElementById('siteHeader');
        const headerInner = document.getElementById('headerInner');
        const menu = document.getElementById('site-menu');
        const menuBtn = header?.querySelector('.menu-button');

        if (!header || !headerInner || !menu || !menuBtn) return;

        let lastCollapsedWidth = 0;
        let isSyncing = false;

        const syncLayout = () => {
            if (isSyncing) return;
            isSyncing = true;
            try {
                const currentWidth = header.getBoundingClientRect().width;
                const currentlyWide = header.classList.contains('is-wide');

                if (!currentlyWide && lastCollapsedWidth > 0 && currentWidth <= lastCollapsedWidth) {
                    return;
                }

                const wasMenuOpen = menu.matches(':popover-open') || menu.classList.contains(':popover-open');
                header.classList.add('is-measuring');
                menu.removeAttribute('popover');
                header.classList.add('is-wide');

                const fits = headerInner.scrollWidth <= headerInner.clientWidth + 1;

                if (fits) {
                    header.classList.add('is-wide');
                    menu.removeAttribute('popover');
                    menuBtn.setAttribute('aria-expanded', 'false');
                    lastCollapsedWidth = 0;
                } else {
                    header.classList.remove('is-wide');
                    menu.setAttribute('popover', 'auto');
                    lastCollapsedWidth = currentWidth;
                    if (wasMenuOpen) {
                        try {
                            menu.showPopover();
                        } catch {
                            menu.classList.add(':popover-open');
                        }
                    }
                }

                requestAnimationFrame(() => {
                    header.classList.remove('is-measuring');
                });
            } finally {
                isSyncing = false;
            }
        };

        menu.addEventListener('toggle', (event) => {
            const isOpen = event.newState === 'open';
            menuBtn.setAttribute('aria-expanded', String(isOpen));
        });

        // Fallback click toggle if offline and popover polyfill couldn't load
        popoverReady.then((supported) => {
            if (!supported && typeof menu.showPopover !== 'function') {
                menuBtn.addEventListener('click', () => {
                    const isOpen = menu.classList.toggle(':popover-open');
                    menuBtn.setAttribute('aria-expanded', String(isOpen));
                });
            }
        });

        // Close mobile popover when clicking an in-page link
        menu.addEventListener('click', (event) => {
            if (!header.classList.contains('is-wide') && event.target.closest('a')) {
                if (typeof menu.hidePopover === 'function') {
                    try {
                        menu.hidePopover();
                    } catch {
                        // Ignore if not open
                    }
                } else {
                    menu.classList.remove(':popover-open');
                    menuBtn.setAttribute('aria-expanded', 'false');
                }
            }
        });

        if ('ResizeObserver' in window) {
            const ro = new ResizeObserver(() => syncLayout());
            ro.observe(header);
            ro.observe(menu);
        } else {
            window.addEventListener('resize', syncLayout, { passive: true });
        }

        if (document.fonts?.ready) {
            document.fonts.ready.then(() => {
                lastCollapsedWidth = 0;
                syncLayout();
            });
        }

        syncLayout();

        // Scroll shadow state
        const onScroll = () => {
            header.classList.toggle('scrolled', window.scrollY > 36);
        };
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();
    }

    // Auth Header State
    function getCurrentUser() {
        const user = readJsonStorage('currentUser', null);
        if (user && typeof user === 'object' && user.name) return user;
        return null;
    }

    function initHeaderAuthState() {
        const currentUser = getCurrentUser();
        const header = document.getElementById('siteHeader');
        const loginLink = header?.querySelector('.login-btn');
        if (!header || !loginLink || !currentUser) return;

        const firstName = String(currentUser.name).trim().split(/\s+/)[0] || 'Account';
        const logoutBtn = document.createElement('button');
        logoutBtn.type = 'button';
        logoutBtn.className = 'login-btn';
        logoutBtn.textContent = `${firstName} · Logout`;
        logoutBtn.setAttribute('aria-label', `Signed in as ${currentUser.name}. Click to log out.`);
        logoutBtn.addEventListener('click', () => {
            removeStorage('currentUser');
            showToast('You have been logged out.');
            const freshLink = document.createElement('a');
            freshLink.href = 'login.html';
            freshLink.className = 'login-btn';
            freshLink.textContent = 'Login';
            logoutBtn.replaceWith(freshLink);
            renderCart();
        });

        loginLink.replaceWith(logoutBtn);
    }

    // Accessible Toast Notifications (popover="manual" + polite screen reader announcement)
    let activeToast = null;
    let activeToastTimer = null;
    let lastFocusedBeforeToast = null;

    function announceText(message) {
        if (typeof document.ariaNotify === 'function') {
            document.ariaNotify(message, { priority: 'normal' });
            return;
        }
        const announcer = document.getElementById('srAnnouncer');
        if (!announcer) return;
        announcer.textContent = '';
        setTimeout(() => {
            announcer.textContent = message;
        }, 30);
    }

    function dismissToast(toast) {
        if (!toast) return;
        clearTimeout(activeToastTimer);
        const wasFocusedInside = toast.contains(document.activeElement);
        if (typeof toast.hidePopover === 'function') {
            try {
                toast.hidePopover();
            } catch {
                // Already hidden
            }
        } else {
            toast.classList.remove(':popover-open');
        }
        toast.remove();
        if (activeToast === toast) {
            activeToast = null;
        }
        if (wasFocusedInside && lastFocusedBeforeToast && document.contains(lastFocusedBeforeToast)) {
            lastFocusedBeforeToast.focus();
        }
    }

    function showToast(message, { actionLabel, onAction } = {}) {
        const cartDialog = document.getElementById('cartDialog');
        // Never surface background toasts while a modal dialog is open
        if (cartDialog?.open) {
            announceText(message);
            return;
        }

        const region = document.getElementById('toastRegion');
        if (!region) return;

        if (activeToast) {
            dismissToast(activeToast);
        }

        lastFocusedBeforeToast = document.activeElement instanceof HTMLElement ? document.activeElement : null;

        const toast = document.createElement('div');
        toast.className = 'toast-card';
        toast.setAttribute('popover', 'manual');

        const msgSpan = document.createElement('span');
        msgSpan.textContent = message;
        toast.appendChild(msgSpan);

        if (actionLabel && typeof onAction === 'function') {
            const actionBtn = document.createElement('button');
            actionBtn.type = 'button';
            actionBtn.className = 'toast-action';
            actionBtn.textContent = actionLabel;
            actionBtn.addEventListener('click', () => {
                dismissToast(toast);
                onAction();
            });
            toast.appendChild(actionBtn);
        }

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'toast-close';
        closeBtn.setAttribute('aria-label', 'Dismiss notification');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => dismissToast(toast));
        toast.appendChild(closeBtn);

        region.appendChild(toast);
        activeToast = toast;

        if (typeof toast.showPopover === 'function') {
            try {
                toast.showPopover();
            } catch {
                toast.classList.add(':popover-open');
            }
        } else {
            toast.classList.add(':popover-open');
        }

        const announcement = actionLabel ? `${message} Actions available.` : message;
        announceText(announcement);

        const scheduleHide = () => {
            clearTimeout(activeToastTimer);
            activeToastTimer = setTimeout(() => {
                if (!toast.contains(document.activeElement)) {
                    dismissToast(toast);
                }
            }, 3800);
        };

        toast.addEventListener('pointerenter', () => clearTimeout(activeToastTimer));
        toast.addEventListener('pointerleave', scheduleHide);
        toast.addEventListener('focusin', () => clearTimeout(activeToastTimer));
        toast.addEventListener('focusout', () => {
            requestAnimationFrame(() => {
                if (!toast.contains(document.activeElement)) {
                    scheduleHide();
                }
            });
        });

        scheduleHide();
    }

    // Cart State & Modal Dialog Drawer
    let cart = [];

    function loadCart() {
        const stored = readJsonStorage('groceryCart', []);
        if (!Array.isArray(stored)) return [];
        return stored
            .filter((item) => item && typeof item.name === 'string' && Number.isFinite(Number(item.price)) && Number(item.qty) > 0)
            .map((item) => ({
                name: item.name,
                price: Number(item.price),
                img: typeof item.img === 'string' ? item.img : '',
                qty: Math.floor(Number(item.qty)),
            }));
    }

    function saveCart() {
        writeJsonStorage('groceryCart', cart);
        renderCart();
        syncProductButtons();
    }

    function addToCart(name, price, img) {
        const numericPrice = Number(price);
        if (!name || !Number.isFinite(numericPrice)) return;

        const existing = cart.find((item) => item.name === name);
        if (existing) {
            existing.qty += 1;
        } else {
            cart.push({ name, price: numericPrice, img: img || '', qty: 1 });
        }
        hideCartNotice();
        saveCart();
        showToast(`Added ${name} to cart.`, {
            actionLabel: 'View Cart',
            onAction: openCartDialog,
        });
    }

    function updateCartQty(name, delta) {
        const item = cart.find((entry) => entry.name === name);
        if (!item) return;
        item.qty += delta;
        if (item.qty <= 0) {
            cart = cart.filter((entry) => entry.name !== name);
        }
        saveCart();
    }

    function removeFromCart(name) {
        cart = cart.filter((entry) => entry.name !== name);
        saveCart();
    }

    function clearCart() {
        if (cart.length === 0) return;
        cart = [];
        hideCartNotice();
        saveCart();
    }

    function hideCartNotice() {
        const notice = document.getElementById('cartNotice');
        if (notice) {
            notice.hidden = true;
            notice.className = 'cart-notice';
            notice.replaceChildren();
        }
    }

    function showCartNotice(type, contentNodes) {
        const notice = document.getElementById('cartNotice');
        if (!notice) return;
        notice.className = `cart-notice is-${type}`;
        notice.replaceChildren(...contentNodes);
        notice.hidden = false;
    }

    function openCartDialog() {
        const dialog = document.getElementById('cartDialog');
        if (!dialog || dialog.open) return;
        dialog.removeAttribute('data-closing');
        dialog.showModal();
    }

    function renderCart() {
        const container = document.getElementById('cartItemsContainer');
        const totalEl = document.getElementById('cartTotalAmount');
        const countBadges = document.querySelectorAll('[data-cart-count]');
        const cartBtns = document.querySelectorAll('.cart-btn');
        const clearBtn = document.getElementById('clearCartBtn');
        const checkoutBtn = document.getElementById('checkoutBtn');

        const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
        countBadges.forEach((badge) => {
            badge.textContent = String(totalItems);
        });
        cartBtns.forEach((btn) => {
            btn.setAttribute('aria-label', `Shopping cart, ${totalItems} ${totalItems === 1 ? 'item' : 'items'}`);
        });

        if (clearBtn) {
            clearBtn.hidden = cart.length === 0;
        }
        if (checkoutBtn) {
            checkoutBtn.disabled = cart.length === 0;
        }

        if (!container || !totalEl) return;

        if (cart.length === 0) {
            const emptyMsg = document.createElement('div');
            emptyMsg.className = 'empty-cart-msg';
            emptyMsg.textContent = 'Your cart is currently empty.';
            container.replaceChildren(emptyMsg);
            totalEl.textContent = '₹0';
            return;
        }

        let total = 0;
        const nodes = cart.map((item) => {
            const lineTotal = item.price * item.qty;
            total += lineTotal;

            const row = document.createElement('div');
            row.className = 'cart-item';

            const img = document.createElement('img');
            img.src = item.img;
            img.alt = item.name;
            img.width = 64;
            img.height = 64;

            const info = document.createElement('div');
            info.className = 'cart-item-info';

            const title = document.createElement('h2');
            title.textContent = item.name;

            const priceEl = document.createElement('div');
            priceEl.className = 'cart-item-price';
            priceEl.textContent = `₹${item.price} × ${item.qty} = ₹${lineTotal}`;

            const qtyBar = document.createElement('div');
            qtyBar.className = 'cart-qty';

            const decBtn = document.createElement('button');
            decBtn.type = 'button';
            decBtn.textContent = '−';
            decBtn.setAttribute('aria-label', `Decrease quantity of ${item.name}`);
            decBtn.addEventListener('click', () => updateCartQty(item.name, -1));

            const qtyText = document.createElement('span');
            qtyText.textContent = String(item.qty);

            const incBtn = document.createElement('button');
            incBtn.type = 'button';
            incBtn.textContent = '+';
            incBtn.setAttribute('aria-label', `Increase quantity of ${item.name}`);
            incBtn.addEventListener('click', () => updateCartQty(item.name, 1));

            qtyBar.append(decBtn, qtyText, incBtn);
            info.append(title, priceEl, qtyBar);

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'remove-item';
            removeBtn.textContent = '×';
            removeBtn.setAttribute('aria-label', `Remove ${item.name} from cart`);
            removeBtn.addEventListener('click', () => removeFromCart(item.name));

            row.append(img, info, removeBtn);
            return row;
        });

        container.replaceChildren(...nodes);
        totalEl.textContent = `₹${total}`;
    }

    function initCartDialog() {
        const dialog = document.getElementById('cartDialog');
        if (!dialog) return;

        // Progressive fallback for Invoker Commands (`command="show-modal"` / `command="close"`)
        if (!('commandForElement' in HTMLButtonElement.prototype)) {
            document.querySelectorAll('[command="show-modal"][commandfor="cartDialog"]').forEach((btn) => {
                btn.addEventListener('click', () => openCartDialog());
            });
            document.querySelectorAll('[command="close"][commandfor="cartDialog"]').forEach((btn) => {
                btn.addEventListener('click', () => closeTopLayerDialog(dialog));
            });
        }

        // Light-dismiss fallback when closedby="any" is unsupported (Safari)
        if (!('closedBy' in HTMLDialogElement.prototype)) {
            const isOutside = (event) => {
                const rect = dialog.getBoundingClientRect();
                return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
            };
            let pressedOutside = false;
            dialog.addEventListener('pointerdown', (event) => {
                pressedOutside = isOutside(event);
            });
            dialog.addEventListener('pointerup', (event) => {
                if (pressedOutside && isOutside(event)) {
                    closeTopLayerDialog(dialog);
                }
            });
        }

        // Route Esc/cancel through smooth exit helper when top-layer exit needs JS fallback
        dialog.addEventListener('cancel', (event) => {
            if (!supportsTopLayerExit()) {
                event.preventDefault();
                closeTopLayerDialog(dialog);
            }
        });

        dialog.addEventListener('close', () => {
            dialog.returnValue = '';
        });

        const clearBtn = document.getElementById('clearCartBtn');
        const checkoutBtn = document.getElementById('checkoutBtn');

        clearBtn?.addEventListener('click', clearCart);

        checkoutBtn?.addEventListener('click', () => {
            if (cart.length === 0) {
                showCartNotice('info', [document.createTextNode('Your cart is empty. Add items before checking out.')]);
                return;
            }

            const user = getCurrentUser();
            if (!user) {
                const redirectTarget = new URL(window.location.href);
                redirectTarget.searchParams.set('checkout', '1');
                const loginUrl = new URL('login.html', window.location.href);
                loginUrl.searchParams.set('redirect', redirectTarget.pathname + redirectTarget.search);

                const prefix = document.createTextNode('Please ');
                const link = document.createElement('a');
                link.href = loginUrl.pathname + loginUrl.search;
                link.textContent = 'sign in to your account';
                const suffix = document.createTextNode(' to complete your order.');
                showCartNotice('info', [prefix, link, suffix]);
                return;
            }

            const selectedMode = dialog.querySelector('input[name="fulfillment"]:checked')?.value === 'delivery'
                ? 'Local Delivery'
                : 'Store Pickup (Sector 26)';
            const orderTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
            const itemCount = cart.reduce((sum, item) => sum + item.qty, 0);
            const orderId = `GPG-${Date.now().toString().slice(-6)}`;

            writeJsonStorage('lastOrder', {
                orderId,
                customer: user.name,
                fulfillment: selectedMode,
                itemCount,
                total: orderTotal,
                createdAt: new Date().toISOString(),
            });

            cart = [];
            saveCart();

            const msg = document.createTextNode(
                `Order ${orderId} confirmed for ${user.name}! ${itemCount} ${itemCount === 1 ? 'item' : 'items'} (₹${orderTotal}) via ${selectedMode}.`
            );
            showCartNotice('success', [msg]);
            announceText(`Order ${orderId} confirmed for ${user.name}.`);
        });

        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('checkout') === '1') {
            urlParams.delete('checkout');
            const cleanUrl = `${window.location.pathname}${urlParams.toString() ? `?${urlParams.toString()}` : ''}${window.location.hash}`;
            window.history.replaceState(null, '', cleanUrl);
            if (cart.length > 0) {
                openCartDialog();
            }
        }
    }

    // Product Grid Search, Sort & Delegated Add-to-Cart
    function syncProductButtons() {
        const grid = document.getElementById('productGrid');
        if (!grid) return;
        const counts = new Map(cart.map((item) => [item.name, item.qty]));

        grid.querySelectorAll('.product-card').forEach((card) => {
            const name = card.dataset.name;
            const btn = card.querySelector('[data-add-to-cart]');
            if (!btn || !name) return;
            const qty = counts.get(name) || 0;
            btn.classList.toggle('in-cart', qty > 0);
            btn.textContent = qty > 0 ? `In Cart (${qty}) · Add +1` : 'Add to Cart';
        });
    }

    function initProductCatalog() {
        const grid = document.getElementById('productGrid');
        if (!grid) return;

        grid.addEventListener('click', (event) => {
            const btn = event.target.closest('[data-add-to-cart]');
            if (!btn) return;
            const card = btn.closest('.product-card');
            if (!card) return;
            addToCart(card.dataset.name, card.dataset.price, card.dataset.img);
        });

        const filterForm = document.getElementById('productFilterForm');
        const searchInput = document.getElementById('productSearch');
        const sortSelect = document.getElementById('productSort');
        const countEl = document.getElementById('productsCount');
        const emptyState = document.getElementById('productsEmptyState');
        const resetBtn = document.getElementById('resetFiltersBtn');

        const cards = Array.from(grid.querySelectorAll('.product-card'));

        const applyFilters = () => {
            const query = (searchInput?.value || '').trim().toLowerCase();
            const sortBy = sortSelect?.value || 'featured';

            const sorted = cards.toSorted((a, b) => {
                if (sortBy === 'price-asc') {
                    return Number(a.dataset.price) - Number(b.dataset.price);
                }
                if (sortBy === 'price-desc') {
                    return Number(b.dataset.price) - Number(a.dataset.price);
                }
                if (sortBy === 'name-asc') {
                    return (a.dataset.name || '').localeCompare(b.dataset.name || '');
                }
                return Number(a.dataset.order) - Number(b.dataset.order);
            });

            let visibleCount = 0;
            sorted.forEach((card) => {
                const name = (card.dataset.name || '').toLowerCase();
                const matches = !query || name.includes(query);
                card.hidden = !matches;
                if (matches) visibleCount += 1;
            });

            grid.replaceChildren(...sorted);

            if (countEl) {
                countEl.textContent = `${visibleCount} ${visibleCount === 1 ? 'item' : 'items'}`;
            }
            if (emptyState) {
                emptyState.hidden = visibleCount > 0;
            }
        };

        filterForm?.addEventListener('submit', (event) => event.preventDefault());
        searchInput?.addEventListener('input', applyFilters);
        sortSelect?.addEventListener('change', applyFilters);
        resetBtn?.addEventListener('click', () => {
            if (searchInput) searchInput.value = '';
            if (sortSelect) sortSelect.value = 'featured';
            applyFilters();
            searchInput?.focus();
        });

        syncProductButtons();
    }

    // Accessible Validation Sync (:user-invalid + aria-invalid + data-error + fallback)
    function initValidationSync() {
        const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
        const dirtyState = new WeakMap();
        const flagged = new WeakSet();
        const announced = new WeakSet();
        let announceTimer;
        let announcedField;

        const linkError = (el, shown) => {
            const errorId = el.dataset.error;
            if (!errorId) return;
            const ids = (el.getAttribute('aria-describedby') || '')
                .split(/\s+/)
                .filter((id) => id && id !== errorId);
            if (shown) ids.push(errorId);
            if (ids.length) {
                el.setAttribute('aria-describedby', ids.join(' '));
            } else {
                el.removeAttribute('aria-describedby');
            }
        };

        const spokenText = (node) => {
            const copy = node.cloneNode(true);
            copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
            copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
                n.replaceWith(`${n.getAttribute('aria-label')}: `);
            });
            return copy.textContent.replace(/\s+/g, ' ').trim();
        };

        const announceFieldError = (el) => {
            const error = el.dataset.error ? document.getElementById(el.dataset.error) : null;
            if (!error) return;
            const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
            clearTimeout(announceTimer);
            announcedField = el;
            announceTimer = setTimeout(() => {
                announceText(label + spokenText(error));
            }, 500);
        };

        const isElementUserInvalid = (el) => {
            if (supportsUserInvalid) {
                return el.matches(':user-invalid');
            }
            const state = dirtyState.get(el);
            return Boolean(state?.hasBlurred && !el.validity.valid);
        };

        const syncAria = (el, shouldAnnounce = false) => {
            if (!el?.matches?.('input, select, textarea')) return;
            if (el.closest('[hidden]')) return;

            const invalid = isElementUserInvalid(el);

            if (!supportsUserInvalid) {
                const state = dirtyState.get(el);
                if (state?.hasBlurred) {
                    el.classList.toggle('user-invalid-fallback', invalid);
                    el.classList.toggle('user-valid-fallback', !invalid);
                }
            }

            if (invalid) {
                if (shouldAnnounce && !announced.has(el)) {
                    announceFieldError(el);
                    announced.add(el);
                }
                el.setAttribute('aria-invalid', 'true');
                linkError(el, true);
                flagged.add(el);
            } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
                el.setAttribute('aria-invalid', 'false');
                linkError(el, false);
                flagged.delete(el);
                announced.delete(el);
                if (announcedField === el) {
                    clearTimeout(announceTimer);
                }
            }
        };

        document.querySelectorAll('input, select, textarea').forEach((el) => {
            if (!el.hasAttribute('aria-invalid')) {
                el.setAttribute('aria-invalid', 'false');
            }
        });

        document.addEventListener('blur', (event) => {
            const el = event.target;
            if (!el?.matches?.('input, select, textarea')) return;
            if (!supportsUserInvalid) {
                const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
                state.hasBlurred = true;
                dirtyState.set(el, state);
            }
            syncAria(el, true);
        }, true);

        document.addEventListener('input', (event) => {
            const el = event.target;
            if (!el?.matches?.('input, select, textarea')) return;
            if (!supportsUserInvalid) {
                const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
                state.hasInteracted = true;
                dirtyState.set(el, state);
            }
            if (el.hasAttribute('aria-invalid')) {
                syncAria(el, false);
            }
        });

        document.addEventListener('change', (event) => {
            syncAria(event.target, true);
        }, true);

        document.addEventListener('invalid', (event) => {
            const el = event.target;
            if (!supportsUserInvalid) {
                dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
            }
            announced.add(el);
            syncAria(el, false);
        }, true);

        document.addEventListener('reset', (event) => {
            const form = event.target;
            if (!form?.elements) return;
            setTimeout(() => {
                [...form.elements].forEach((el) => {
                    dirtyState.delete(el);
                    el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
                    if (el.matches?.('input, select, textarea')) {
                        syncAria(el, false);
                    }
                });
            });
        }, true);

        return {
            forceValidateForm(form) {
                const controls = [...form.elements].filter((el) => el.matches?.('input, select, textarea') && !el.closest('[hidden]') && !el.disabled);
                let firstInvalid = null;
                controls.forEach((el) => {
                    if (!supportsUserInvalid) {
                        dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
                    }
                    const valid = el.checkValidity();
                    syncAria(el, false);
                    if (!valid && !firstInvalid) {
                        firstInvalid = el;
                    }
                });
                if (firstInvalid) {
                    firstInvalid.focus();
                    return false;
                }
                return true;
            },
        };
    }

    // Contact Form Handler (Netlify Forms AJAX with mailto fallback)
    function initContactForm(validator) {
        const form = document.getElementById('contactForm');
        const statusEl = document.getElementById('contactFormStatus');
        if (!form || !statusEl) return;

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            statusEl.className = 'form-status-banner';
            statusEl.replaceChildren();

            if (!validator.forceValidateForm(form)) {
                return;
            }

            const name = document.getElementById('contact-name')?.value.trim() || 'Friend';
            const email = document.getElementById('contact-email')?.value.trim() || '';
            const message = document.getElementById('contact-message')?.value.trim() || '';

            const showMailtoFallback = () => {
                const mailtoUrl = new URL('mailto:gpg@gmail.com');
                mailtoUrl.searchParams.set('subject', `GPG Grocery Inquiry from ${name}`);
                mailtoUrl.searchParams.set('body', `Name: ${name}\nEmail: ${email}\n\n${message}`);

                const textNode = document.createTextNode(`Thanks, ${name}! Your message is ready. `);
                const mailLink = document.createElement('a');
                mailLink.href = mailtoUrl.href;
                mailLink.textContent = 'Open in your email app';
                mailLink.style.textDecoration = 'underline';
                const suffixNode = document.createTextNode(' or call us at +91 8460229504.');

                statusEl.className = 'form-status-banner is-visible is-success';
                statusEl.replaceChildren(textNode, mailLink, suffixNode);
            };

            const isHostedHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
            const isLocalHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

            if (isHostedHttp && !isLocalHost) {
                try {
                    const response = await fetch('/', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: new URLSearchParams(new FormData(form)).toString(),
                    });
                    if (response.ok) {
                        statusEl.className = 'form-status-banner is-visible is-success';
                        statusEl.textContent = `Thanks, ${name}! Your message has been sent.`;
                        form.reset();
                        return;
                    }
                } catch {
                    // Fall through to mailto fallback
                }
            }

            showMailtoFallback();
            form.reset();
        });
    }

    // Interactive Multi-Step Authentication (login.html)
    function initAuthFlow(validator) {
        const step1Container = document.getElementById('auth-step-1');
        const emailContainer = document.getElementById('auth-step-email');
        const phoneContainer = document.getElementById('auth-step-phone');
        const step1Form = document.getElementById('authStep1Form');
        const emailForm = document.getElementById('authEmailForm');
        const phoneForm = document.getElementById('authPhoneForm');
        const statusBanner = document.getElementById('authStatusBanner');

        if (!step1Container || !emailContainer || !phoneContainer || !step1Form || !emailForm || !phoneForm) {
            return;
        }

        const formTitle = document.getElementById('form-title');
        const formDesc = document.getElementById('form-desc');
        const identifierInput = document.getElementById('auth-identifier');
        const passwordInput = document.getElementById('auth-password');
        const togglePwdBtn = document.getElementById('togglePasswordBtn');
        const otpInput = document.getElementById('otp-input');
        const emailHidden = document.getElementById('auth-email-hidden');

        let currentAuthIdentifier = '';
        let currentAuthType = '';
        let isNewUser = false;
        let otpAbortController = null;

        const redirectTarget = getSafeRedirectUrl(new URLSearchParams(window.location.search).get('redirect'), 'index.html');

        function setAuthStatus(type, message) {
            if (!statusBanner) return;
            if (!message) {
                statusBanner.className = 'form-status-banner';
                statusBanner.replaceChildren();
                return;
            }
            statusBanner.className = `form-status-banner is-visible is-${type}`;
            statusBanner.textContent = message;
        }

        function stopSmsOtpListener() {
            if (otpAbortController) {
                otpAbortController.abort();
                otpAbortController = null;
            }
        }

        async function startSmsOtpListener() {
            if (!otpInput || !('OTPCredential' in window)) return;
            stopSmsOtpListener();
            const ac = new AbortController();
            otpAbortController = ac;
            try {
                const otp = await navigator.credentials.get({
                    otp: { transport: ['sms'] },
                    signal: ac.signal,
                });
                if (!otp) return;
                otpInput.value = otp.code;
                phoneForm.requestSubmit();
            } catch (err) {
                if (err?.name === 'AbortError') return;
            }
        }

        function detectIdentifierType(val) {
            const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
            const digitsOnly = val.replace(/[\s\-()]/g, '');
            const isPhone = /^\+?[0-9]{10,15}$/.test(digitsOnly);
            if (isEmail) return 'email';
            if (isPhone) return 'phone';
            return '';
        }

        identifierInput?.addEventListener('input', () => {
            const val = identifierInput.value.trim();
            if (!val || detectIdentifierType(val)) {
                identifierInput.setCustomValidity('');
            } else {
                identifierInput.setCustomValidity('Enter a valid email address or 10-digit mobile number.');
            }
            setAuthStatus('', '');
        });

        step1Form.addEventListener('submit', (event) => {
            event.preventDefault();
            setAuthStatus('', '');

            const rawVal = identifierInput.value.trim();
            const detected = detectIdentifierType(rawVal);

            if (!detected) {
                identifierInput.setCustomValidity('Enter a valid email address or 10-digit mobile number.');
                validator.forceValidateForm(step1Form);
                return;
            }
            identifierInput.setCustomValidity('');

            currentAuthIdentifier = detected === 'phone' ? rawVal.replace(/[\s\-()]/g, '') : rawVal.toLowerCase();
            currentAuthType = detected;
            const savedUser = readJsonStorage(`user_${currentAuthIdentifier}`, null);
            isNewUser = !savedUser;

            step1Container.hidden = true;

            if (currentAuthType === 'email') {
                emailContainer.hidden = false;
                document.getElementById('email-subtitle').textContent = currentAuthIdentifier;
                if (emailHidden) emailHidden.value = currentAuthIdentifier;

                const signupFields = document.getElementById('signup-fields-email');
                const nameInput = document.getElementById('auth-name-email');
                const submitBtn = document.getElementById('btn-email-submit');
                const forgotRow = document.getElementById('forgotPasswordRow');

                signupFields.hidden = !isNewUser;
                nameInput.required = isNewUser;
                passwordInput.value = '';
                passwordInput.setAttribute('autocomplete', isNewUser ? 'new-password' : 'current-password');

                if (forgotRow) forgotRow.hidden = isNewUser;
                formTitle.textContent = isNewUser ? 'Create Account' : 'Enter Password';
                formDesc.textContent = isNewUser
                    ? 'Set up your profile to speed up future orders.'
                    : 'Sign in using your account password.';
                submitBtn.textContent = isNewUser ? 'Create Account' : 'Sign In';

                if (isNewUser) {
                    nameInput.focus();
                } else {
                    passwordInput.focus();
                }
            } else {
                phoneContainer.hidden = false;
                document.getElementById('phone-subtitle').textContent = `Verification code sent to ${currentAuthIdentifier}`;

                const signupFields = document.getElementById('signup-fields-phone');
                const nameInput = document.getElementById('auth-name-phone');

                signupFields.hidden = !isNewUser;
                nameInput.required = isNewUser;
                otpInput.value = '';

                formTitle.textContent = isNewUser ? 'Create Account' : 'Verify Mobile';
                formDesc.textContent = 'Enter the 4-digit code to continue.';

                startSmsOtpListener();
                if (isNewUser) {
                    nameInput.focus();
                } else {
                    otpInput.focus();
                }
            }
        });

        // Show/Hide Password Toggle
        togglePwdBtn?.addEventListener('click', () => {
            const showing = passwordInput.type === 'text';
            passwordInput.type = showing ? 'password' : 'text';
            togglePwdBtn.setAttribute('aria-pressed', String(!showing));
            togglePwdBtn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
            togglePwdBtn.textContent = showing ? 'Show' : 'Hide';
        });

        // Demo password reset helper
        document.getElementById('resetDemoPasswordBtn')?.addEventListener('click', () => {
            if (!currentAuthIdentifier) return;
            removeStorage(`user_${currentAuthIdentifier}`);
            isNewUser = true;
            document.getElementById('signup-fields-email').hidden = false;
            document.getElementById('auth-name-email').required = true;
            document.getElementById('forgotPasswordRow').hidden = true;
            passwordInput.setAttribute('autocomplete', 'new-password');
            formTitle.textContent = 'Reset Demo Password';
            document.getElementById('btn-email-submit').textContent = 'Save & Sign In';
            setAuthStatus('success', 'Demo account reset. Enter your name and a new password below.');
            document.getElementById('auth-name-email').focus();
        });

        // Back buttons
        const goBackToStep1 = () => {
            stopSmsOtpListener();
            setAuthStatus('', '');
            emailContainer.hidden = true;
            phoneContainer.hidden = true;
            step1Container.hidden = false;
            formTitle.textContent = 'Welcome Back!';
            formDesc.textContent = 'Enter your email or mobile number to sign in or create an account.';
            identifierInput.focus();
        };

        document.getElementById('backFromEmailBtn')?.addEventListener('click', goBackToStep1);
        document.getElementById('backFromPhoneBtn')?.addEventListener('click', goBackToStep1);

        // Email Auth Submit
        emailForm.addEventListener('submit', (event) => {
            event.preventDefault();
            setAuthStatus('', '');

            if (!validator.forceValidateForm(emailForm)) {
                return;
            }

            const password = passwordInput.value;
            if (isNewUser) {
                const name = document.getElementById('auth-name-email').value.trim() || 'Customer';
                const user = { name, email: currentAuthIdentifier, phone: '', password };
                writeJsonStorage(`user_${currentAuthIdentifier}`, user);
                writeJsonStorage('currentUser', { name, email: currentAuthIdentifier });
                setAuthStatus('success', `Account created! Welcome, ${name}. Redirecting...`);
            } else {
                const savedUser = readJsonStorage(`user_${currentAuthIdentifier}`, null);
                if (!savedUser || savedUser.password !== password) {
                    setAuthStatus('error', 'Incorrect password. Please try again or reset your demo password.');
                    passwordInput.focus();
                    return;
                }
                writeJsonStorage('currentUser', { name: savedUser.name, email: savedUser.email });
                setAuthStatus('success', `Welcome back, ${savedUser.name}! Redirecting...`);
            }

            setTimeout(() => {
                window.location.href = redirectTarget;
            }, 500);
        });

        // Single-input OTP Verification + WebOTP abort
        otpInput?.addEventListener('input', () => {
            otpInput.value = otpInput.value.replace(/\D/g, '').slice(0, 4);
            otpInput.setCustomValidity('');
            setAuthStatus('', '');
        });

        phoneForm.addEventListener('submit', (event) => {
            event.preventDefault();
            stopSmsOtpListener();
            setAuthStatus('', '');

            if (!validator.forceValidateForm(phoneForm)) {
                return;
            }

            const code = otpInput.value.trim();
            if (code !== '1234') {
                otpInput.setCustomValidity('Incorrect verification code. Use 1234 for demo.');
                validator.forceValidateForm(phoneForm);
                setAuthStatus('error', 'Invalid verification code. Please enter 1234.');
                otpInput.focus();
                return;
            }

            if (isNewUser) {
                const name = document.getElementById('auth-name-phone').value.trim() || 'Customer';
                const user = { name, email: '', phone: currentAuthIdentifier, password: 'otp' };
                writeJsonStorage(`user_${currentAuthIdentifier}`, user);
                writeJsonStorage('currentUser', { name, phone: currentAuthIdentifier });
                setAuthStatus('success', `Account created! Welcome, ${name}. Redirecting...`);
            } else {
                const savedUser = readJsonStorage(`user_${currentAuthIdentifier}`, null);
                writeJsonStorage('currentUser', { name: savedUser.name, phone: savedUser.phone });
                setAuthStatus('success', `Welcome back, ${savedUser.name}! Redirecting...`);
            }

            setTimeout(() => {
                window.location.href = redirectTarget;
            }, 500);
        });

        // Demo Google Sign-In
        document.getElementById('btnGoogleLogin')?.addEventListener('click', () => {
            writeJsonStorage('currentUser', { name: 'Google User', email: 'google@example.com' });
            setAuthStatus('success', 'Signed in with Google (Demo). Redirecting...');
            setTimeout(() => {
                window.location.href = redirectTarget;
            }, 400);
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        cart = loadCart();
        updateStoreStatus();
        initNavbar();
        initHeaderAuthState();
        initCartDialog();
        initProductCatalog();
        renderCart();

        const validator = initValidationSync();
        initContactForm(validator);
        initAuthFlow(validator);
    });
})();
