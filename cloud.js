// Fill from Firebase console > Project settings > Your apps (web). These values are safe to publish.
const FB = {
  apiKey: 'AIzaSyAXYoEVqWH5KYkIQX5le1kiKojL0iz0SZQ',
  authDomain: 'transkon-fresh-6be33.firebaseapp.com',
  projectId: 'transkon-fresh-6be33'
};

firebase.initializeApp(FB);
const db = firebase.firestore();
const auth = firebase.auth();
const catalogRef = db.doc('store/catalog');

const $ = (id) => document.getElementById(id);
const fail = (e) => {
  console.error(e);
  showToast('Database error: ' + (e.code || e.message));
};

// Safe globals & legacy Kkkk cleanup
const STORAGE_KEYS_SAFE = typeof STORAGE_KEYS !== 'undefined' ? STORAGE_KEYS : {};
if (!STORAGE_KEYS_SAFE.ADMIN_CREDS) STORAGE_KEYS_SAFE.ADMIN_CREDS = 'tf_admin_creds_v1';
if (!STORAGE_KEYS_SAFE.EXTRA_PROFILE) STORAGE_KEYS_SAFE.EXTRA_PROFILE = 'tf_profile_ext_v1';

let adminCreds = {};
let cloudSyncConfig = { enabled: true, projectId: FB.projectId };
let updateCloudUI = () => {};
let adminOrders = [];
let stopOrders = null;
let loaded = false;

localStorage.removeItem(STORAGE_KEYS_SAFE.ADMIN_CREDS);
$('cloudProjectId')?.closest('.bg-white')?.setAttribute('hidden', '');
if ($('adminUserInput')) $('adminUserInput').placeholder = 'Admin email';

const isJunkAddr = (v) => !v || /^(kkkk|deo|aurangabad)/i.test(String(v).trim());
const cleanAddr = (v) => (isJunkAddr(v) ? '' : String(v).trim());

function loadExtProfile() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS_SAFE.EXTRA_PROFILE) || '{}');
  } catch (_) {
    return {};
  }
}

function defaultExtProfile(u = {}) {
  const ext = loadExtProfile();
  const fullName = (u.name || '').trim();
  const parts = fullName ? fullName.split(/\s+/) : [];
  return {
    firstName: ext.firstName ?? parts[0] ?? '',
    lastName: ext.lastName ?? parts.slice(1).join(' ') ?? '',
    phone: u.phone || ext.phone || '',
    email: u.email || ext.email || '',
    address: cleanAddr(u.address || ext.address || ''),
    photo: u.photo || ext.photo || '',
    dob: ext.dob || '',
    gender: ext.gender || '',
    addresses: Array.isArray(ext.addresses) ? ext.addresses : [],
    recentlyViewed: Array.isArray(ext.recentlyViewed) ? ext.recentlyViewed : [],
    savedProducts: Array.isArray(ext.savedProducts) ? ext.savedProducts : [],
    reviews: Array.isArray(ext.reviews) ? ext.reviews : [],
    notifications: ext.notifications !== false,
    language: ext.language || lang || 'en'
  };
}

let extProfile = defaultExtProfile(currentUser || {});
currentLocation = cleanAddr(currentLocation);
if (currentUser) {
  currentUser.address = cleanAddr(currentUser.address);
  if (isJunkAddr(currentUser.name)) currentUser.name = '';
}

function persistExtProfile() {
  try {
    localStorage.setItem(STORAGE_KEYS_SAFE.EXTRA_PROFILE, JSON.stringify(extProfile));
  } catch (_) {}
}

function isPersonalComplete(u, ext) {
  const fn = (ext.firstName || u?.name || '').trim();
  const phone = (u?.phone || ext.phone || '').trim();
  const email = (u?.email || ext.email || '').trim();
  const addr = cleanAddr(u?.address || ext.address || '');
  return Boolean(fn && /^[6-9]\d{9}$/.test(phone) && email && addr);
}

// Track recently viewed products on card clicks
document.getElementById('productGrid')?.addEventListener('click', (e) => {
  const card = e.target.closest('#productGrid > div');
  if (!card) return;
  const btn = card.querySelector('[onclick*="addToCart"],[onclick*="toggleWishlist"]');
  const m = btn?.getAttribute('onclick')?.match(/'([^']+)'/);
  if (!m) return;
  const pid = m[1];
  extProfile.recentlyViewed = [pid, ...extProfile.recentlyViewed.filter((x) => x !== pid)].slice(0, 20);
  persistExtProfile();
});

function refresh() {
  renderCategories();
  renderProducts();
  updateBadges();
  if (adminLoggedIn) renderAdminProducts();
}

catalogRef.onSnapshot((s) => {
  loaded = true;
  if (!s.exists) return;
  const data = s.data() || {};
  if (Array.isArray(data.products)) productsCatalog = data.products;
  if (data.settings) {
    siteSettings = Object.assign({}, siteSettings, data.settings, { whatsapp: LOCKED_WHATSAPP });
  }
  saveState(true);
  refresh();
}, fail);

let pushCloudSnapshot = async () => {
  if (!adminLoggedIn || !loaded) return;
  await catalogRef.set({
    products: productsCatalog,
    settings: Object.assign({}, siteSettings, { whatsapp: LOCKED_WHATSAPP })
  }).catch(fail);
};

if (!saveState.toString().includes('pushCloudSnapshot')) {
  const save0 = saveState;
  saveState = (skip) => {
    save0();
    if (!skip) pushCloudSnapshot();
  };
}

renderCategories = () => {
  const cats = ['All', ...new Set(productsCatalog.map((p) => p.cat))];
  $('categoryChips').innerHTML = '';
  cats.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c;
    b.className = 'px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ' +
      (c === selectedCategory ? 'bg-green-700 text-white' : 'bg-white border');
    b.onclick = () => {
      selectedCategory = c;
      renderCategories();
      renderProducts();
    };
    $('categoryChips').appendChild(b);
  });
};

// Flipkart / Amazon-style Categories Drawer (separate from Search)
function openCategoriesDrawer() {
  let modal = $('tfCategoriesModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'tfCategoriesModal';
    modal.className = 'tf-modal-layer fixed inset-0 bg-black/50 hidden items-end sm:items-center justify-center p-0 sm:p-4';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-3xl h-[82dvh] rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden shadow-2xl border border-slate-200">
        <div class="px-4 py-3 border-b flex items-center justify-between bg-green-50">
          <div class="font-extrabold text-sm text-green-900">🗂️ Shop by Category</div>
          <button type="button" id="tfCloseCatDrawer" class="px-2.5 py-1 rounded-lg bg-white border text-xs font-bold">✕</button>
        </div>
        <div class="flex-1 grid grid-cols-12 overflow-hidden">
          <div id="tfCatSidebar" class="col-span-4 bg-slate-50 border-r overflow-y-auto p-2 space-y-1"></div>
          <div id="tfCatContent" class="col-span-8 overflow-y-auto p-3 space-y-3"></div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    $('tfCloseCatDrawer').onclick = () => closeModal('tfCategoriesModal');
  }

  const cats = ['All', ...new Set(productsCatalog.map((p) => p.cat))];
  let activeCat = selectedCategory && cats.includes(selectedCategory) ? selectedCategory : 'All';

  const draw = () => {
    $('tfCatSidebar').innerHTML = cats.map((c) => `
      <button type="button" data-cat="${esc(c)}" class="w-full text-left px-3 py-2.5 rounded-xl text-xs font-bold truncate ${c === activeCat ? 'bg-green-700 text-white shadow-sm' : 'text-slate-700 hover:bg-white'}">
        ${esc(c)}
      </button>`).join('');

    const items = productsCatalog.filter((p) => activeCat === 'All' || p.cat === activeCat);
    $('tfCatContent').innerHTML = `
      <div class="flex items-center justify-between">
        <div class="font-extrabold text-sm text-slate-900">${esc(activeCat)} (${items.length})</div>
        <button type="button" id="tfApplyCatBtn" class="px-3 py-1.5 rounded-lg bg-green-700 text-white text-xs font-bold">View All</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
        ${items.slice(0, 30).map((p) => `
          <button type="button" data-pid="${esc(p.id)}" class="border rounded-xl p-2.5 bg-white hover:border-green-600 text-left flex flex-col gap-1">
            <div class="text-2xl">${p.img ? `<img src="${esc(p.img)}" class="w-10 h-10 object-cover rounded-lg">` : p.emoji}</div>
            <div class="text-xs font-bold text-slate-900 truncate">${esc(lang === 'en' ? p.en : p.hi)}</div>
            <div class="text-[11px] text-slate-500">₹${Number(p.price)} / ${esc(p.unit)}</div>
          </button>`).join('')}
      </div>`;

    $('tfApplyCatBtn').onclick = () => {
      selectedCategory = activeCat;
      renderCategories();
      renderProducts();
      closeModal('tfCategoriesModal');
    };
  };

  $('tfCatSidebar').onclick = (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    activeCat = b.dataset.cat;
    draw();
  };

  $('tfCatContent').onclick = (e) => {
    const b = e.target.closest('[data-pid]');
    if (!b) return;
    const p = byId(b.dataset.pid);
    if (p) {
      selectedCategory = p.cat;
      extProfile.recentlyViewed = [p.id, ...extProfile.recentlyViewed.filter((x) => x !== p.id)].slice(0, 20);
      persistExtProfile();
      renderCategories();
      renderProducts();
      addToCart(p.id, 1);
    }
    closeModal('tfCategoriesModal');
  };

  draw();
  openModal('tfCategoriesModal');
}

document.querySelectorAll('#mobileBottomDock button').forEach((btn) => {
  if (btn.textContent.includes('Categories') || btn.getAttribute('onclick') === 'focusSearch()') {
    btn.removeAttribute('onclick');
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCategoriesDrawer();
    });
  }
});

// Admin Auth & Cloud Orders
adminLogin = () => auth.signInWithEmailAndPassword($('adminUserInput').value.trim(), $('adminPassInput').value)
  .catch(() => {
    const e = $('adminLoginError');
    e.textContent = 'Wrong email or password';
    e.classList.remove('hidden');
  });
adminLogout = () => auth.signOut();

auth.onAuthStateChanged(async (user) => {
  adminLoggedIn = !!user && (await db.doc('admins/' + user.uid).get().then((d) => d.exists).catch(() => false));
  if (stopOrders) {
    stopOrders();
    stopOrders = null;
  }
  adminOrders = [];
  if (adminLoggedIn) {
    const s = await catalogRef.get();
    if (!s.exists) await pushCloudSnapshot();
    stopOrders = db.collection('orders').orderBy('createdAt', 'desc').onSnapshot((q) => {
      adminOrders = q.docs.map((d) => ({ ...d.data(), _id: d.id }));
      renderAdminOrders();
    }, fail);
  }
  if (!$('adminModal').classList.contains('hidden')) openAdminModal();
});

const placeLocal = handlePlaceOrderClick;
handlePlaceOrderClick = () => {
  const before = orders.length;
  placeLocal();
  if (orders.length <= before) return;
  const ref = db.collection('orders').doc();
  orders[0].ref = ref.id;
  saveState(true);
  ref.set(orders[0]).then(() => watchOrders()).catch(fail);
};

const btn = (label, act, id, color) =>
  `<button type="button" data-act="${act}" data-id="${esc(id)}" class="px-2 py-1 rounded font-bold border ${color || ''}">${label}</button>`;

renderAdminProducts = () => {
  const q = ($('adminProdFilter')?.value || '').toLowerCase();
  $('adminProductsList').innerHTML = productsCatalog
    .filter((p) => p.en.toLowerCase().includes(q))
    .map((p) => `
      <div class="bg-white border rounded-xl p-3 flex flex-wrap gap-2 justify-between items-center text-xs">
        <span><b>${esc(p.en)}</b> ₹${Number(p.price)}/${esc(p.unit)} • ${esc(p.cat)}</span>
        <span class="flex gap-1">
          ${btn('Edit', 'edit', p.id)}
          ${btn(p.inStock === false ? 'Out of stock' : 'In stock', 'stock', p.id)}
          ${btn('Remove', 'remove', p.id, 'text-rose-600')}
        </span>
      </div>`).join('');
};

renderAdminOrders = () => {
  const q = ($('adminOrderSearch')?.value || '').toLowerCase();
  $('adminStatsLabel').textContent = `Products: ${productsCatalog.length} • Orders: ${adminOrders.length}`;
  $('adminOrdersList').innerHTML = adminOrders
    .filter((o) => String(o.id).toLowerCase().includes(q))
    .map((o) => `
      <div class="bg-white border rounded-xl p-3 text-xs space-y-2">
        <div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div>
        <div>${esc(o.customer?.name)} • ${esc(o.customer?.phone)}<br>${esc(cleanAddr(o.customer?.address))}</div>
        <div class="space-y-1">
          ${[].concat(o.items || []).map((i, n) => `
            <button type="button" data-item="${n}" data-order="${esc(o._id)}" class="w-full text-left border rounded-lg px-2 py-1 ${i?.available === false ? 'text-rose-600 bg-rose-50' : 'text-green-800'}">
              ${i?.available === false ? '✕ Unavailable' : '✓ Available'}: ${esc(i?.name)} × ${Number(i?.qty)}
            </button>`).join('')}
        </div>
        <div class="flex flex-wrap gap-1 items-center">
          ${btn('Approve', 'Approved', o._id)}
          ${btn('Delivered', 'Delivered', o._id)}
          ${btn('Unavailable', 'Unavailable', o._id)}
          ${btn('📄 Invoice', 'invoice', o._id)}
          ${btn('Delete', 'delorder', o._id, 'text-rose-600')}
          <span class="ml-auto font-bold">${esc(o.status)}</span>
        </div>
      </div>`).join('') || '<div class="bg-white rounded-xl p-4 text-center text-xs text-slate-500">No orders</div>';
};

$('adminPanelView').addEventListener('click', (ev) => {
  const itemEl = ev.target.closest('[data-item]');
  if (itemEl) {
    const o = adminOrders.find((x) => x._id === itemEl.dataset.order);
    if (!o) return;
    const sum = (list) => list.reduce((t, i) => t + (i.available === false ? 0 : i.price * i.qty), 0);
    const items = o.items.map((i, n) => n === Number(itemEl.dataset.item) ? { ...i, available: i.available === false } : i);
    const fee = o.fee ?? Math.max(0, o.total - sum(o.items));
    const total = sum(items) ? sum(items) + fee : 0;
    db.collection('orders').doc(o._id).update({ items, total, fee }).catch(fail);
    return;
  }

  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act, id } = el.dataset;
  if (act === 'invoice') {
    const o = adminOrders.find((x) => x._id === id);
    if (!o) return;
    const mine = orders;
    orders = [{
      ...o,
      total: Number(o.total),
      createdAt: Number(o.createdAt),
      items: [].concat(o.items || []).map((i) => ({ ...i, price: Number(i?.price), qty: Number(i?.qty) }))
    }];
    openOrderInvoicePdf(o.id);
    orders = mine;
    return;
  }
  const ref = () => db.collection('orders').doc(id);
  if (['Approved', 'Delivered', 'Unavailable'].includes(act)) return ref().update({ status: act }).catch(fail);
  if (act === 'delorder') return confirm('Delete this order?') && ref().delete().catch(fail);
  const p = byId(id);
  if (!p) return;
  if (act === 'edit') {
    const en = prompt('Name', p.en); if (!en) return;
    const hi = prompt('Hindi name', p.hi);
    const price = Number(prompt('Price ₹', p.price));
    const unit = prompt('Unit', p.unit);
    const cat = prompt('Category', p.cat);
    if (!(price > 0)) return showToast('Invalid price');
    Object.assign(p, { en, hi: hi || en, price, unit: unit || p.unit, cat: cat || p.cat });
  }
  if (act === 'stock') p.inStock = p.inStock === false;
  if (act === 'remove') {
    if (!confirm('Remove product?')) return;
    productsCatalog = productsCatalog.filter((x) => x.id !== id);
  }
  saveState();
  refresh();
});

// Customer Cart + My Orders tabs
const tabs = document.createElement('div');
tabs.className = 'grid grid-cols-2 gap-2 px-4 py-2 bg-white border-b';
tabs.innerHTML = '<button type="button" class="py-2 rounded-xl text-xs font-extrabold bg-slate-100">🛒 Cart</button><button type="button" class="py-2 rounded-xl text-xs font-extrabold bg-slate-100">📦 My Orders</button>';
$('cartItemsContainer').before(tabs);

const showTab = (mine) => {
  [...tabs.children].forEach((b, i) => { b.style.outline = i === Number(mine) ? '2px solid #15803d' : ''; });
  $('cartOrderNowBtn').parentElement.style.display = mine ? 'none' : '';
  if (!mine) return renderCart();
  watchOrders();
  $('cartModalTitle').textContent = 'My Orders';
  $('cartItemsContainer').innerHTML = orders.map((o) => `
    <div class="bg-white border rounded-xl p-3 text-xs space-y-1">
      <div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div>
      <div>${new Date(o.createdAt).toLocaleString()} • <b>${esc(o.status)}</b></div>
      ${(o.items || []).map((i) => i.available === false
        ? `<div class="text-rose-600"><s>${esc(i.name)} × ${Number(i.qty)}</s> Unavailable</div>`
        : `<div>${esc(i.name)} × ${Number(i.qty)}</div>`).join('')}
      <button type="button" onclick="openOrderInvoicePdf('${esc(o.id)}')" class="w-full py-2 rounded-lg bg-green-700 text-white font-bold">📄 Invoice PDF</button>
    </div>`).join('') || '<div class="text-center text-slate-500 text-xs py-8">No orders yet</div>';
};

tabs.children[0].onclick = () => { checkoutStep = false; showTab(false); };
tabs.children[1].onclick = () => { checkoutStep = false; showTab(true); };
openCartModal = (tab) => { checkoutStep = false; showTab(tab === 'orders'); openModal('cartModal'); };
openCartCheckout = () => { checkoutStep = liveItems().length > 0; showTab(false); openModal('cartModal'); };

document.querySelectorAll('[onclick="openAdminModal(\'orders\')"]').forEach((b) => {
  if (!b.textContent.includes('My Orders')) return;
  b.removeAttribute('onclick');
  b.onclick = () => openCartModal('orders');
});

document.head.insertAdjacentHTML('beforeend', `<style>@media print {
  body > *:not(#invoiceModal) { display: none !important; }
  #invoiceModal { position: static !important; display: block !important; background: #fff !important; }
  #invoiceModal > div, #invoiceSheetContent { max-height: none !important; overflow: visible !important; box-shadow: none !important; }
}</style>`);
printInvoicePdf = () => window.print();

const watched = new Set();
function watchOrders() {
  orders.filter((o) => o.ref && !watched.has(o.ref)).forEach((o) => {
    watched.add(o.ref);
    db.collection('orders').doc(o.ref).onSnapshot((d) => {
      const mine = orders.find((x) => x.ref === o.ref);
      if (!mine || !d.exists) return;
      const { status, items, total } = d.data();
      if (JSON.stringify([mine.status, mine.items, mine.total]) === JSON.stringify([status, items, total])) return;
      Object.assign(mine, { status, items, total });
      saveState(true);
      showToast(`Order ${mine.id}: ${mine.status}`);
      if ($('cartModalTitle').textContent === 'My Orders') showTab(true);
    }, () => watched.delete(o.ref));
  });
}
watchOrders();

document.head.insertAdjacentHTML('beforeend', `<style>
  @media (max-width: 767px) { #mobileBottomDock { left: 0 !important; right: 0 !important; width: 100% !important; max-width: none !important; } }
  #searchInput::placeholder { color: transparent; }
  @keyframes tfPlaceholderSlide {
    0% { transform: translateY(100%); opacity: 0; }
    3%, 14% { transform: translateY(0); opacity: 1; }
    16.6%, 100% { transform: translateY(-100%); opacity: 0; }
  }
</style>`);

// Admin Security + Mobile Lock/Unlock Toggles
const eye = (input) => {
  if (!input) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = '👁 Show password';
  b.className = 'text-xs font-bold text-green-700';
  b.onclick = () => {
    input.type = input.type === 'password' ? 'text' : 'password';
    b.textContent = input.type === 'password' ? '👁 Show password' : '🙈 Hide password';
  };
  input.after(b);
};
const authFail = (e) => showToast('Error: ' + (e.code || e.message));
eye($('adminPassInput'));

const forgot = document.createElement('button');
forgot.type = 'button';
forgot.textContent = 'Forgot password?';
forgot.className = 'w-full text-xs font-bold text-green-700';
forgot.onclick = () => {
  const email = $('adminUserInput').value.trim();
  if (!email) return showToast('Pehle admin email likhein');
  auth.sendPasswordResetEmail(email).then(() => showToast('Reset link email par bheja')).catch(authFail);
};
$('adminLoginView').appendChild(forgot);

const IDLE = 10 * 60 * 1000;
const seen = () => localStorage.setItem('tf_admin_seen', Date.now());
const stale = () => Date.now() - Number(localStorage.getItem('tf_admin_seen') || 0) > IDLE;
const login0 = adminLogin;
adminLogin = () => {
  seen();
  return auth.setPersistence(firebase.auth.Auth.Persistence.SESSION).then(login0);
};
setInterval(() => {
  if (adminLoggedIn && stale()) {
    auth.signOut();
    showToast('Admin auto logout');
  }
}, 15000);
['click', 'keydown', 'touchstart'].forEach((ev) =>
  document.addEventListener(ev, () => { if (adminLoggedIn && !stale()) seen(); }, true)
);

const pwdCard = document.createElement('div');
pwdCard.className = 'bg-white border rounded-xl p-4 space-y-2 mt-3';
pwdCard.innerHTML = `
  <h4 class="text-xs font-extrabold uppercase">🔐 Admin login badlein</h4>
  <input id="curPass" type="password" placeholder="Current password" class="w-full px-3 py-2 rounded-lg border text-sm">
  <input id="newEmail" type="email" placeholder="New email (optional)" class="w-full px-3 py-2 rounded-lg border text-sm">
  <input id="newPass" type="password" placeholder="New password (min 8, optional)" class="w-full px-3 py-2 rounded-lg border text-sm">
  <button type="button" id="saveLogin" class="w-full py-2 rounded-lg bg-slate-900 text-white text-xs font-bold">Update</button>`;
$('adminSettingsTab')?.appendChild(pwdCard);
eye($('curPass'));
eye($('newPass'));
$('saveLogin').onclick = async () => {
  const u = auth.currentUser;
  const email = $('newEmail').value.trim();
  const pass = $('newPass').value;
  if (!email && !pass) return showToast('Naya email ya password likhein');
  if (pass && pass.length < 8) return showToast('Password kam se kam 8 ka ho');
  try {
    await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, $('curPass').value));
    if (pass) await u.updatePassword(pass);
    if (email) await u.verifyBeforeUpdateEmail(email);
    $('curPass').value = $('newPass').value = $('newEmail').value = '';
    showToast(email ? 'Naye email par verify link bheja' : 'Password badal gaya');
  } catch (e) { authFail(e); }
};

const lockers = [];
['settingStoreName', 'settingTagline', 'settingDeliveryFee', 'settingApkUrl', 'settingThemeColor', 'settingStoreAddress'].forEach((id) => {
  const input = $(id);
  if (!input) return;
  const wrap = document.createElement('div');
  wrap.className = 'mt-1.5 flex items-center justify-between gap-2';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 text-xs font-bold text-amber-800 shrink-0';
  const set = (locked) => {
    input.disabled = locked;
    input.style.opacity = locked ? 0.65 : 1;
    b.textContent = locked ? '🔒 Locked (tap to unlock)' : '🔓 Unlocked (tap to lock)';
  };
  b.onclick = () => set(!input.disabled);
  set(true);
  wrap.appendChild(b);
  input.after(wrap);
  lockers.push(set);
});

const saveSettings0 = saveSiteSettings;
saveSiteSettings = () => {
  saveSettings0();
  lockers.forEach((set) => set(true));
};

// Mandatory Onboarding Form + Full Customer Profile Dashboard
const profileRef = () => (auth.currentUser && !adminLoggedIn ? db.doc('users/' + auth.currentUser.uid) : null);
const saveProfile = () => {
  if (currentUser) currentUser.address = cleanAddr(currentUser.address);
  extProfile.address = cleanAddr(extProfile.address);
  currentLocation = cleanAddr(extProfile.address || currentUser?.address || '');
  persistExtProfile();
  saveState(true);
  updateBadges();
  profileRef()?.set({ profile: currentUser, ext: extProfile }, { merge: true }).catch(fail);
};

[...$('authStepPhone').children].forEach((el) => {
  if (!el.matches('[onclick="signInWithGoogleDemo()"]')) el.style.display = 'none';
});
sendOtp = verifyOtp = () => {};

const authFormHost = $('authStepProfile');
authFormHost.innerHTML = `
  <div class="text-xs font-extrabold text-green-800 uppercase">1. Personal Details (Required)</div>
  <div class="grid grid-cols-2 gap-2">
    <input id="obFirstName" type="text" placeholder="First Name *" class="px-3 py-2 rounded-xl border text-xs">
    <input id="obLastName" type="text" placeholder="Last Name *" class="px-3 py-2 rounded-xl border text-xs">
  </div>
  <input id="obPhone" type="tel" maxlength="10" inputmode="numeric" placeholder="Mobile Number (10-digit) *" class="w-full px-3 py-2 rounded-xl border text-xs">
  <input id="obEmail" type="email" placeholder="Email Address *" class="w-full px-3 py-2 rounded-xl border text-xs">
  <textarea id="obAddress" rows="2" placeholder="Address *" class="w-full px-3 py-2 rounded-xl border text-xs"></textarea>
  <div class="grid grid-cols-2 gap-2">
    <input id="obDob" type="date" class="px-3 py-2 rounded-xl border text-xs" title="Date of Birth (Optional)">
    <select id="obGender" class="px-3 py-2 rounded-xl border text-xs bg-white">
      <option value="">Gender (Optional)</option>
      <option value="Male">Male</option>
      <option value="Female">Female</option>
      <option value="Other">Other</option>
    </select>
  </div>
  <label class="block text-[11px] text-slate-600">Profile Picture (Optional)
    <input id="obPhoto" type="file" accept="image/*" class="block w-full text-xs mt-1">
  </label>
  <button type="button" id="obSaveBtn" class="w-full bg-green-700 hover:bg-green-800 text-white font-bold text-sm py-2.5 rounded-xl">Complete &amp; Open Dashboard</button>
`;

const openOnboardingForm = () => {
  extProfile = defaultExtProfile(currentUser || {});
  $('authLoggedInView').classList.add('hidden');
  $('authStepPhone').classList.add('hidden');
  $('authStepProfile').classList.remove('hidden');
  $('obFirstName').value = extProfile.firstName || '';
  $('obLastName').value = extProfile.lastName || '';
  $('obPhone').value = currentUser?.phone || extProfile.phone || '';
  $('obEmail').value = currentUser?.email || extProfile.email || '';
  $('obAddress').value = cleanAddr(currentUser?.address || extProfile.address || '');
  $('obDob').value = extProfile.dob || '';
  $('obGender').value = extProfile.gender || '';
  openModal('authModal');
};

$('obSaveBtn').onclick = () => {
  const firstName = $('obFirstName').value.trim();
  const lastName = $('obLastName').value.trim();
  const phone = $('obPhone').value.trim();
  const email = $('obEmail').value.trim();
  const address = cleanAddr($('obAddress').value);
  if (!firstName || !lastName || !/^[6-9]\d{9}$/.test(phone) || !email || !address) {
    return showToast('First Name, Last Name, 10-digit Mobile, Email aur Address zaroori hain');
  }
  const finishSave = (photoData) => {
    const fullName = `${firstName} ${lastName}`.trim();
    extProfile = Object.assign({}, extProfile, {
      firstName, lastName, phone, email, address,
      dob: $('obDob').value, gender: $('obGender').value,
      photo: photoData || extProfile.photo || ''
    });
    currentUser = Object.assign({}, currentUser || {}, { name: fullName, phone, email, address, photo: extProfile.photo });
    saveProfile();
    openAuthModal();
    showToast('Profile completed!');
  };
  const file = $('obPhoto').files?.[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = () => finishSave(reader.result);
    reader.readAsDataURL(file);
  } else {
    finishSave('');
  }
};

const view = $('authLoggedInView');
view.style.cssText = 'max-height:74vh;overflow-y:auto';

function showProfileDashboard(section = 'home') {
  const u = currentUser || {};
  extProfile = defaultExtProfile(u);
  const fullName = `${extProfile.firstName || ''} ${extProfile.lastName || ''}`.trim() || u.name || 'Customer';

  const headerHtml = `
    <div class="flex items-center gap-3 pb-3 border-b">
      <label class="cursor-pointer shrink-0">
        ${extProfile.photo
          ? `<img src="${esc(extProfile.photo)}" class="w-14 h-14 rounded-full object-cover border">`
          : `<div class="w-14 h-14 rounded-full bg-green-100 text-green-800 text-xl font-extrabold flex items-center justify-center">${esc(fullName[0] || 'C')}</div>`}
        <input id="dashPhotoInput" type="file" accept="image/*" class="hidden">
      </label>
      <div class="min-w-0 flex-1">
        <div class="font-extrabold text-sm text-slate-900 truncate">${esc(fullName)}</div>
        <div class="text-[11px] text-slate-500 truncate">${esc(u.email || extProfile.email || '')} • ${esc(u.phone || extProfile.phone || '')}</div>
        <div class="text-[11px] text-slate-600 truncate">${esc(cleanAddr(u.address || extProfile.address || 'No address'))}</div>
      </div>
    </div>
    <div class="grid grid-cols-3 gap-1.5 my-2.5 text-[11px] font-bold">
      <button type="button" data-tab="home" class="py-1.5 rounded-lg border ${section === 'home' ? 'bg-green-700 text-white' : 'bg-slate-50'}">Profile</button>
      <button type="button" data-tab="shopping" class="py-1.5 rounded-lg border ${section === 'shopping' ? 'bg-green-700 text-white' : 'bg-slate-50'}">Shopping</button>
      <button type="button" data-tab="settings" class="py-1.5 rounded-lg border ${section === 'settings' ? 'bg-green-700 text-white' : 'bg-slate-50'}">Settings</button>
    </div>`;

  let bodyHtml = '';
  if (section === 'home') {
    bodyHtml = `
      <div class="space-y-1 text-xs">
        <button type="button" data-go="orders" class="w-full flex justify-between py-2.5 border-b font-semibold"><span>📦 My Orders (${orders.length})</span><span>›</span></button>
        <button type="button" data-tab="shopping" class="w-full flex justify-between py-2.5 border-b font-semibold"><span>🛍️ Shopping Profile</span><span>›</span></button>
        <button type="button" data-tab="settings" class="w-full flex justify-between py-2.5 border-b font-semibold"><span>⚙️ Dashboard Settings</span><span>›</span></button>
        <button type="button" data-go="help" class="w-full flex justify-between py-2.5 border-b font-semibold"><span>💬 Customer Support</span><span>›</span></button>
        <button type="button" data-go="logout" class="w-full py-2.5 mt-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-bold">Logout</button>
      </div>`;
  } else if (section === 'shopping') {
    const recentNames = extProfile.recentlyViewed.map((id) => byId(id)?.en).filter(Boolean).slice(0, 5);
    bodyHtml = `
      <div class="space-y-1.5 text-xs">
        <button type="button" data-go="orders" class="w-full flex justify-between py-2 border-b"><span>My Orders</span><span>›</span></button>
        <button type="button" data-go="orders" class="w-full flex justify-between py-2 border-b"><span>Buy Again</span><span>›</span></button>
        <button type="button" data-go="wish" class="w-full flex justify-between py-2 border-b"><span>My Wishlist (${wishlist.length})</span><span>›</span></button>
        <button type="button" data-go="cart" class="w-full flex justify-between py-2 border-b"><span>My Cart (${cart.reduce((s, c) => s + c.qty, 0)})</span><span>›</span></button>
        <div class="py-2 border-b"><b>Recently Viewed:</b> ${recentNames.length ? esc(recentNames.join(', ')) : 'None'}</div>
        <div class="py-2 border-b"><b>Saved Products:</b> ${wishlist.length} items</div>
        <div class="py-2"><b>My Reviews &amp; Ratings:</b> ${extProfile.reviews.length} reviews</div>
      </div>`;
  } else {
    const addr0 = extProfile.addresses[0] || {};
    bodyHtml = `
      <div class="space-y-3 text-xs">
        <div class="border rounded-xl p-2.5 space-y-2 bg-slate-50">
          <div class="font-extrabold text-green-900">1. Personal Details</div>
          <div class="grid grid-cols-2 gap-1.5">
            <input id="sFirstName" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="First Name" value="${esc(extProfile.firstName)}">
            <input id="sLastName" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Last Name" value="${esc(extProfile.lastName)}">
          </div>
          <input id="sPhone" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Mobile Number" value="${esc(u.phone || extProfile.phone)}">
          <input id="sEmail" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Email Address" value="${esc(u.email || extProfile.email)}">
          <textarea id="sAddr" rows="2" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Address">${esc(cleanAddr(u.address || extProfile.address))}</textarea>
          <div class="grid grid-cols-2 gap-1.5">
            <input id="sDob" type="date" class="px-2.5 py-1.5 rounded-lg border bg-white" value="${esc(extProfile.dob)}">
            <select id="sGender" class="px-2.5 py-1.5 rounded-lg border bg-white">
              <option value="">Gender (Optional)</option>
              <option ${extProfile.gender === 'Male' ? 'selected' : ''}>Male</option>
              <option ${extProfile.gender === 'Female' ? 'selected' : ''}>Female</option>
              <option ${extProfile.gender === 'Other' ? 'selected' : ''}>Other</option>
            </select>
          </div>
        </div>
        <div class="border rounded-xl p-2.5 space-y-2 bg-slate-50">
          <div class="font-extrabold text-green-900">2. Address Details (Manage Addresses)</div>
          <input id="aFullName" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Full Name" value="${esc(addr0.fullName || fullName)}">
          <div class="grid grid-cols-2 gap-1.5">
            <input id="aPhone" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Mobile Number" value="${esc(addr0.phone || extProfile.phone)}">
            <input id="aPin" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="PIN Code" value="${esc(addr0.pin || '')}">
          </div>
          <input id="aHouse" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="House / Flat / Building Number" value="${esc(addr0.house || '')}">
          <input id="aArea" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Area / Street / Locality" value="${esc(addr0.area || '')}">
          <input id="aLandmark" class="w-full px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Landmark" value="${esc(addr0.landmark || '')}">
          <div class="grid grid-cols-2 gap-1.5">
            <input id="aCity" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Village / City" value="${esc(addr0.city || '')}">
            <input id="aDistrict" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="District" value="${esc(addr0.district || '')}">
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <input id="aState" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="State" value="${esc(addr0.state || '')}">
            <input id="aCountry" class="px-2.5 py-1.5 rounded-lg border bg-white" placeholder="Country" value="${esc(addr0.country || 'India')}">
          </div>
          <div class="flex items-center justify-between gap-2">
            <select id="aType" class="px-2.5 py-1.5 rounded-lg border bg-white">
              <option ${addr0.type === 'Home' ? 'selected' : ''}>Home</option>
              <option ${addr0.type === 'Work' ? 'selected' : ''}>Work</option>
            </select>
            <label class="flex items-center gap-1"><input id="aDefault" type="checkbox" ${addr0.isDefault !== false ? 'checked' : ''}> Default Address</label>
          </div>
        </div>
        <button type="button" id="saveDashSettings" class="w-full py-2 rounded-xl bg-green-700 text-white font-bold">Save Profile &amp; Address</button>
        <div class="border rounded-xl p-2.5 space-y-1.5">
          <div class="font-extrabold">Account Settings</div>
          <button type="button" data-go="lang" class="w-full text-left py-1 border-b">Language Preference (${lang.toUpperCase()})</button>
          <label class="flex items-center justify-between py-1 border-b"><span>Notification Preferences</span><input id="sNotif" type="checkbox" ${extProfile.notifications ? 'checked' : ''}></label>
          <button type="button" data-go="help" class="w-full text-left py-1 border-b">Customer Support</button>
          <button type="button" data-go="delete" class="w-full text-left py-1 text-rose-700 font-bold">Delete Account</button>
          <button type="button" data-go="logout" class="w-full text-left py-1 text-slate-700 font-bold">Logout</button>
        </div>
      </div>`;
  }

  view.innerHTML = headerHtml + bodyHtml;

  view.querySelector('#dashPhotoInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      extProfile.photo = reader.result;
      currentUser = Object.assign({}, currentUser || {}, { photo: reader.result });
      saveProfile();
      showProfileDashboard(section);
    };
    reader.readAsDataURL(file);
  });

  view.querySelector('#saveDashSettings')?.addEventListener('click', () => {
    const fn = $('sFirstName').value.trim();
    const ln = $('sLastName').value.trim();
    const phone = $('sPhone').value.trim();
    const email = $('sEmail').value.trim();
    const addr = cleanAddr($('sAddr').value);
    if (!fn || !/^[6-9]\d{9}$/.test(phone) || !addr) {
      return showToast('First Name, valid Mobile aur Address zaroori hain');
    }
    const addrObj = {
      fullName: $('aFullName').value.trim() || `${fn} ${ln}`.trim(),
      phone: $('aPhone').value.trim() || phone,
      pin: $('aPin').value.trim(),
      house: $('aHouse').value.trim(),
      area: $('aArea').value.trim(),
      landmark: $('aLandmark').value.trim(),
      city: $('aCity').value.trim(),
      district: $('aDistrict').value.trim(),
      state: $('aState').value.trim(),
      country: $('aCountry').value.trim() || 'India',
      type: $('aType').value,
      isDefault: $('aDefault').checked
    };
    extProfile = Object.assign({}, extProfile, {
      firstName: fn, lastName: ln, phone, email, address: addr,
      dob: $('sDob').value, gender: $('sGender').value,
      notifications: Boolean($('sNotif')?.checked),
      addresses: [addrObj]
    });
    currentUser = Object.assign({}, currentUser || {}, { name: `${fn} ${ln}`.trim(), phone, email, address: addr });
    saveProfile();
    showToast('Dashboard settings saved!');
    showProfileDashboard('settings');
  });
}

view.addEventListener('click', (ev) => {
  const tabBtn = ev.target.closest('[data-tab]');
  if (tabBtn) return showProfileDashboard(tabBtn.dataset.tab);
  const goBtn = ev.target.closest('[data-go]');
  if (!goBtn) return;
  const act = goBtn.dataset.go;
  if (act === 'lang') { toggleLang(); return showProfileDashboard('settings'); }
  if (act === 'help') return triggerSupportWhatsApp();
  if (act === 'delete') {
    if (!confirm('Delete your account data?')) return;
    localStorage.removeItem(STORAGE_KEYS_SAFE.EXTRA_PROFILE);
    logoutUser();
    return;
  }
  closeModal('authModal');
  if (act === 'orders') openCartModal('orders');
  if (act === 'wish') openWishlistModal();
  if (act === 'cart') openCartModal();
  if (act === 'logout') logoutUser();
});

const openAuth0 = openAuthModal;
openAuthModal = () => {
  if (!currentUser) return openAuth0();
  extProfile = defaultExtProfile(currentUser);
  if (!isPersonalComplete(currentUser, extProfile)) {
    openOnboardingForm();
    return;
  }
  $('authStepPhone').classList.add('hidden');
  $('authStepProfile').classList.add('hidden');
  view.classList.remove('hidden');
  showProfileDashboard('home');
  openModal('authModal');
};

logoutUser = () => {
  if (!adminLoggedIn) auth.signOut();
  currentUser = null;
  currentLocation = '';
  saveState(true);
  updateBadges();
  closeModal('authModal');
};

signInWithGoogleDemo = async () => {
  try {
    const { user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    const snap = await db.doc('users/' + user.uid).get().catch(() => null);
    const saved = snap?.data();
    currentUser = saved?.profile || {
      name: user.displayName || '',
      email: user.email || '',
      photo: user.photoURL || '',
      phone: '',
      address: ''
    };
    currentUser.address = cleanAddr(currentUser.address);
    extProfile = Object.assign({}, defaultExtProfile(currentUser), saved?.ext || {});
    extProfile.address = cleanAddr(extProfile.address);
    currentLocation = cleanAddr(currentUser.address || extProfile.address || '');
    saveState(true);
    updateBadges();
    if (!isPersonalComplete(currentUser, extProfile)) {
      openOnboardingForm();
    } else {
      openAuthModal();
    }
  } catch (e) {
    showToast('Google sign-in: ' + (e.code || e.message));
  }
};

refresh();