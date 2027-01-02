// Fill from Firebase console > Project settings > Your apps (web). These values are safe to publish.
const FB = { apiKey: 'AIzaSyAXYoEVqWH5KYkIQX5le1kiKojL0iz0SZQ', authDomain: 'transkon-fresh-6be33.firebaseapp.com', projectId: 'transkon-fresh-6be33' };

firebase.initializeApp(FB);
const db = firebase.firestore(), auth = firebase.auth();
const catalogRef = db.doc('store/catalog');
let adminOrders = [], stopOrders = null, loaded = false;
const $ = (id) => document.getElementById(id);
const fail = (e) => { console.error(e); showToast('Database error: ' + (e.code || e.message)); };

adminCreds = {};
localStorage.removeItem(STORAGE_KEYS.ADMIN_CREDS);
cloudSyncConfig = { enabled: true, projectId: FB.projectId };
// hidden inputs stay so the page code that fills them still works
$('cloudProjectId')?.closest('.bg-white')?.setAttribute('hidden', '');
updateCloudUI = () => {};
$('adminUserInput').placeholder = 'Admin email';

function refresh() {
  renderCategories(); renderProducts(); updateBadges();
  if (adminLoggedIn) renderAdminProducts();
}
catalogRef.onSnapshot((s) => {
  loaded = true;
  if (!s.exists) return;
  productsCatalog = s.data().products;
  siteSettings = s.data().settings;
  saveState(true); refresh();
}, fail);

pushCloudSnapshot = async () => {
  if (!adminLoggedIn || !loaded) return;
  await catalogRef.set({ products: productsCatalog, settings: siteSettings }).catch(fail);
};

renderCategories = () => {
  const cats = ['All', ...new Set(productsCatalog.map((p) => p.cat))];
  $('categoryChips').innerHTML = '';
  cats.forEach((c) => {
    const b = document.createElement('button');
    b.textContent = c;
    b.className = 'px-4 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ' + (c === selectedCategory ? 'bg-green-700 text-white' : 'bg-white border');
    b.onclick = () => { selectedCategory = c; renderCategories(); renderProducts(); };
    $('categoryChips').appendChild(b);
  });
};

adminLogin = () => auth.signInWithEmailAndPassword($('adminUserInput').value.trim(), $('adminPassInput').value)
  .catch(() => { const e = $('adminLoginError'); e.textContent = 'Wrong email or password'; e.classList.remove('hidden'); });
adminLogout = () => auth.signOut();

auth.onAuthStateChanged(async (user) => {
  adminLoggedIn = !!user && (await user.getIdTokenResult()).signInProvider === 'password' && (await db.doc('admins/' + user.uid).get().then((d) => d.exists).catch(() => false));
  if (stopOrders) { stopOrders(); stopOrders = null; }
  adminOrders = [];
  if (adminLoggedIn) {
    const s = await catalogRef.get();
    if (!s.exists) await pushCloudSnapshot(); // first login uploads the starting products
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
  placeLocal(); // validates, saves on this phone, opens WhatsApp
  if (orders.length <= before) return;
  const ref = db.collection('orders').doc(); // random id, kept so this phone can read its status
  orders[0].ref = ref.id;
  orders[0].uid = auth.currentUser?.uid || '';
  saveState(true);
  ref.set(orders[0]).then(() => watchOrders()).catch(fail);
};

const btn = (label, act, id, color) => `<button type="button" data-act="${act}" data-id="${esc(id)}" class="px-2 py-1 rounded font-bold border ${color || ''}">${label}</button>`;

renderAdminProducts = () => {
  const q = $('adminProdFilter').value.toLowerCase();
  $('adminProductsList').innerHTML = productsCatalog.filter((p) => p.en.toLowerCase().includes(q)).map((p) =>
    `<div class="bg-white border rounded-xl p-3 flex flex-wrap gap-2 justify-between items-center text-xs"><span><b>${esc(p.en)}</b> ₹${Number(p.price)}/${esc(p.unit)} • ${esc(p.cat)}</span><span class="flex gap-1">${btn('Edit', 'edit', p.id)}${btn(p.inStock === false ? 'Out of stock' : 'In stock', 'stock', p.id)}${btn('Remove', 'remove', p.id, 'text-rose-600')}</span></div>`).join('');
};

renderAdminOrders = () => {
  const q = $('adminOrderSearch').value.toLowerCase();
  $('adminStatsLabel').textContent = `Products: ${productsCatalog.length} • Orders: ${adminOrders.length}`;
  $('adminOrdersList').innerHTML = adminOrders.filter((o) => String(o.id).toLowerCase().includes(q)).map((o) =>
    `<div class="bg-white border rounded-xl p-3 text-xs space-y-1"><div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div><div>${esc(o.customer?.name)} • ${esc(o.customer?.phone)}<br>${esc(o.customer?.address)}</div><div>${[].concat(o.items).map((i) => `${esc(i?.name)} × ${esc(i?.qty)}`).join(', ')}</div><div class="flex gap-1 items-center">${btn('Approve', 'Approved', o._id)}${btn('Delivered', 'Delivered', o._id)}${btn('Unavailable', 'Unavailable', o._id)}${btn('Delete', 'delorder', o._id, 'text-rose-600')}<span>${esc(o.status)}</span></div></div>`).join('') || 'No orders';
};

$('adminPanelView').addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act, id } = el.dataset, ref = () => db.collection('orders').doc(id);
  if (['Approved', 'Delivered', 'Unavailable'].includes(act)) return ref().update({ status: act }).catch(fail);
  if (act === 'delorder') return confirm('Delete this order?') && ref().delete().catch(fail);
  const p = byId(id);
  if (act === 'edit') {
    const en = prompt('Name', p.en); if (!en) return;
    const hi = prompt('Hindi name', p.hi), price = Number(prompt('Price ₹', p.price));
    const unit = prompt('Unit', p.unit), cat = prompt('Category', p.cat);
    if (!(price > 0)) return showToast('Invalid price');
    Object.assign(p, { en, hi: hi || en, price, unit: unit || p.unit, cat: cat || p.cat });
  }
  if (act === 'stock') p.inStock = p.inStock === false;
  if (act === 'remove') { if (!confirm('Remove product?')) return; productsCatalog = productsCatalog.filter((x) => x.id !== id); }
  saveState(); refresh();
});
refresh();

// Works with index.html versions whose saveState() does not sync by itself
if (!saveState.toString().includes('pushCloudSnapshot')) {
  const save0 = saveState;
  saveState = (skip) => { save0(); if (!skip) pushCloudSnapshot(); };
}
document.querySelector('[onclick="showAdminForgotView()"]')?.remove();
if ($('settingAdminUser')) $('settingAdminUser').closest('.bg-white').hidden = true;

// Customer "My Orders" tab with invoices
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
  $('cartItemsContainer').innerHTML = orders.map((o) =>
    `<div class="bg-white border rounded-xl p-3 text-xs space-y-1"><div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div><div>${new Date(o.createdAt).toLocaleString()} • <b>${esc(o.status)}</b></div>${o.items.map((i) => i.available === false ? `<div class="text-rose-600"><s>${esc(i.name)} × ${Number(i.qty)}</s> Unavailable</div>` : `<div>${esc(i.name)} × ${Number(i.qty)}</div>`).join('')}<button type="button" onclick="openOrderInvoicePdf('${esc(o.id)}')" class="w-full py-2 rounded-lg bg-green-700 text-white font-bold">📄 Invoice PDF</button></div>`
  ).join('') || '<div class="text-center text-slate-500 text-xs py-8">No orders yet</div>';
};
tabs.children[0].onclick = () => { checkoutStep = false; showTab(false); };
tabs.children[1].onclick = () => { checkoutStep = false; showTab(true); };
openCartModal = (tab) => { checkoutStep = false; showTab(tab === 'orders'); openModal('cartModal'); };
const placeAndShow = handlePlaceOrderClick;
handlePlaceOrderClick = () => {
  const before = orders.length;
  placeAndShow();
  if (orders.length > before) showTab(true);
};

// The page's "My Orders" button opened Admin login: point it to the customer's orders
document.querySelectorAll(`[onclick="openAdminModal('orders')"]`).forEach((b) => {
  if (!b.textContent.includes('My Orders')) return;
  b.removeAttribute('onclick');
  b.onclick = () => openCartModal('orders');
});
openCartCheckout = () => { checkoutStep = liveItems().length > 0; showTab(false); openModal('cartModal'); };

// Invoice button on admin orders, and printing without a popup window
const drawAdminOrders = renderAdminOrders;
renderAdminOrders = () => {
  drawAdminOrders();
  $('adminOrdersList').querySelectorAll('[data-act="delorder"]').forEach((del) =>
    del.insertAdjacentHTML('beforebegin', btn('📄 Invoice', 'invoice', del.dataset.id)));
};
$('adminPanelView').addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act="invoice"]');
  const o = el && adminOrders.find((x) => x._id === el.dataset.id);
  if (!o) return;
  const mine = orders; // numbers are forced, because order data comes from the public
  orders = [{ ...o, total: Number(o.total), createdAt: Number(o.createdAt),
    items: [].concat(o.items).map((i) => ({ ...i, price: Number(i?.price), qty: Number(i?.qty) })) }];
  openOrderInvoicePdf(o.id);
  orders = mine;
});
document.head.insertAdjacentHTML('beforeend', `<style>@media print {
  body > *:not(#invoiceModal) { display: none !important; }
  #invoiceModal { position: static !important; display: block !important; background: #fff !important; }
  #invoiceModal > div, #invoiceSheetContent { max-height: none !important; overflow: visible !important; box-shadow: none !important; }
}</style>`);
printInvoicePdf = () => window.print();

// Live status for orders placed from this phone
const watched = new Set();
function watchOrders() {
  orders.filter((o) => o.ref && !watched.has(o.ref)).forEach((o) => {
    watched.add(o.ref);
    db.collection('orders').doc(o.ref).onSnapshot((d) => {
      const mine = orders.find((x) => x.ref === o.ref);
      if (!mine || !d.exists) return;
      const { status, items, total } = d.data();
      if (JSON.stringify([mine.status, mine.items, mine.total]) === JSON.stringify([status, items, total])) return;
      const changed = mine.status !== status;
      Object.assign(mine, { status, items, total });
      saveState(true);
      if (changed) showToast(`Order ${mine.id}: ${mine.status}`);
      if ($('cartModalTitle').textContent === 'My Orders') showTab(true);
    }, () => watched.delete(o.ref));
  });
}
watchOrders();

// Full-width bottom bar, and no doubled search hint
document.head.insertAdjacentHTML('beforeend', `<style>
  @media (max-width: 767px) { #mobileBottomDock { left: 0 !important; right: 0 !important; width: 100% !important; max-width: none !important; } }
  #searchInput::placeholder { color: transparent; }
</style>`);

// Admin: mark single items unavailable
const drawOrders2 = renderAdminOrders;
renderAdminOrders = () => {
  drawOrders2();
  $('adminOrdersList').querySelectorAll('[data-act="delorder"]').forEach((del) => {
    const o = adminOrders.find((x) => x._id === del.dataset.id);
    if (!o) return;
    del.parentElement.insertAdjacentHTML('beforebegin', [].concat(o.items).map((i, n) =>
      `<button type="button" data-item="${n}" data-order="${esc(o._id)}" class="w-full text-left border rounded-lg px-2 py-1 ${i?.available === false ? 'text-rose-600 bg-rose-50' : 'text-green-800'}">${i?.available === false ? '✕ Unavailable' : '✓ Available'}: ${esc(i?.name)} × ${Number(i?.qty)}</button>`).join(''));
  });
};
$('adminPanelView').addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-item]');
  const o = el && adminOrders.find((x) => x._id === el.dataset.order);
  if (!o) return;
  const sum = (list) => list.reduce((t, i) => t + (i.available === false ? 0 : i.price * i.qty), 0);
  const items = o.items.map((i, n) => n === Number(el.dataset.item) ? { ...i, available: i.available === false } : i);
  const fee = o.fee ?? Math.max(0, o.total - sum(o.items));
  const total = sum(items) ? sum(items) + fee : 0;
  db.collection('orders').doc(o._id).update({ items, total, fee }).catch(fail);
});

// Customer profile with photo, and real Google sign-in
const profileRef = () => auth.currentUser && !adminLoggedIn ? db.doc('users/' + auth.currentUser.uid) : null;
const saveProfile = () => { saveState(true); updateBadges(); profileRef()?.set({ profile: currentUser }).catch(fail); };
const row = (act, label) => `<button type="button" data-p="${act}" class="w-full flex justify-between py-3 border-b text-sm"><span>${label}</span><span>›</span></button>`;
const view = $('authLoggedInView');
view.style.cssText = 'max-height:70vh;overflow-y:auto';
const showProfile = () => {
  const u = currentUser;
  view.innerHTML = `<div class="text-center space-y-1">
    <label class="inline-block cursor-pointer">${u.photo ? `<img src="${esc(u.photo)}" alt="" class="w-24 h-24 rounded-full object-cover mx-auto">` : `<div class="w-24 h-24 rounded-full bg-green-100 text-green-800 text-4xl font-extrabold flex items-center justify-center mx-auto">${esc((u.name || '?')[0])}</div>`}
    <span class="text-xs text-green-700 font-bold">📷 Change photo</span><input type="file" accept="image/*" class="hidden"></label>
    <div class="font-extrabold text-lg">${esc(u.name)}</div><div class="text-xs">${esc(u.email)} ${esc(u.phone)}</div><div class="text-xs text-slate-500">${esc(u.address)}</div></div>
    ${row('orders', '📦 My Orders')}${row('wish', '♥ Wishlist')}${row('edit', '👤 Edit profile')}${row('loc', '📍 Delivery location')}${row('lang', '🌐 Change language')}${row('help', '💬 Help on WhatsApp')}
    <button type="button" data-p="out" class="w-full py-2.5 rounded-xl border text-rose-700 font-bold text-sm">Log Out</button>`;
  view.querySelector('input[type=file]').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'), side = Math.min(img.width, img.height);
      c.width = c.height = 200;
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 200, 200);
      currentUser = { ...currentUser, photo: c.toDataURL('image/jpeg', 0.7) };
      URL.revokeObjectURL(img.src); saveProfile(); showProfile();
    };
    img.src = URL.createObjectURL(file);
  };
};
view.addEventListener('click', (ev) => {
  const act = ev.target.closest('[data-p]')?.dataset.p;
  if (!act) return;
  if (act === 'edit') {
    const name = prompt('Name', currentUser.name || ''); if (!name) return;
    const phone = prompt('Mobile number', currentUser.phone || ''), address = prompt('Address', currentUser.address || '');
    currentUser = { ...currentUser, name, phone: phone || '', address: address || '' };
    saveProfile(); return showProfile();
  }
  if (act === 'lang') return toggleLang();
  if (act === 'help') return triggerSupportWhatsApp();
  closeModal('authModal');
  if (act === 'orders') openCartModal('orders');
  if (act === 'wish') openWishlistModal();
  if (act === 'loc') openLocationModal();
  if (act === 'out') logoutUser();
});
const openAuthOld = openAuthModal;
// The original opener breaks once the profile panel replaces its elements, so it is used only when logged out
openAuthModal = () => {
  if (!currentUser) return openAuthOld();
  $('authStepPhone').classList.add('hidden'); $('authStepProfile').classList.add('hidden');
  view.classList.remove('hidden');
  showProfile(); openModal('authModal');
};
logoutUser = () => {
  if (!adminLoggedIn) auth.signOut();
  currentUser = null; saveState(true); updateBadges(); closeModal('authModal');
};
signInWithGoogleDemo = async () => {
  try {
    const { user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    const saved = (await db.doc('users/' + user.uid).get()).data()?.profile;
    currentUser = saved || { name: user.displayName || 'Customer', email: user.email, photo: user.photoURL || '', phone: '', address: currentLocation };
    saveProfile(); openAuthModal();
  } catch (e) { showToast('Google sign-in: ' + (e.code || e.message)); }
};
const placeKeepingProfile = handlePlaceOrderClick;
handlePlaceOrderClick = () => {
  const keep = currentUser;
  placeKeepingProfile();
  if (keep && currentUser && currentUser !== keep) { currentUser = { ...keep, ...currentUser }; saveProfile(); }
};

// Admin security: eye button, forgot/change password, auto logout, locked settings
const eye = (input) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = '👁 Show password'; b.className = 'text-xs font-bold text-green-700';
  b.onclick = () => { input.type = input.type === 'password' ? 'text' : 'password'; b.textContent = input.type === 'password' ? '👁 Show password' : '🙈 Hide password'; };
  input.after(b);
};
const authFail = (e) => showToast('Error: ' + (e.code || e.message));
eye($('adminPassInput'));
const forgot = document.createElement('button');
forgot.type = 'button'; forgot.textContent = 'Forgot password?'; forgot.className = 'w-full text-xs font-bold text-green-700';
forgot.onclick = () => {
  const email = $('adminUserInput').value.trim();
  if (!email) return showToast('Pehle admin email likhein');
  auth.sendPasswordResetEmail(email).then(() => showToast('Reset link email par bheja (spam bhi dekhein)')).catch(authFail);
};
$('adminLoginView').appendChild(forgot);

const IDLE = 10 * 60 * 1000;
const seen = () => localStorage.setItem('tf_admin_seen', Date.now());
const stale = () => Date.now() - Number(localStorage.getItem('tf_admin_seen') || 0) > IDLE;
const login = adminLogin;
adminLogin = () => { seen(); return auth.setPersistence(firebase.auth.Auth.Persistence.SESSION).then(login); };
// only a password (admin) sign-in can be idle-logged-out; a Google sign-in on the same email is a customer
const withPassword = async (u) => !!u && (await u.getIdTokenResult()).signInProvider === 'password';
auth.onAuthStateChanged(async (u) => { if ((await withPassword(u)) && stale()) auth.signOut(); });
const checkIdle = () => { if (adminLoggedIn && stale()) { auth.signOut(); showToast('Admin auto logout'); } };
setInterval(checkIdle, 15000);
['click', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { checkIdle(); if (adminLoggedIn && !stale()) seen(); }, true));

const card = document.createElement('div');
card.className = 'bg-white border rounded-xl p-4 space-y-2';
const field = (id, type, hint) => `<input id="${id}" type="${type}" placeholder="${hint}" class="w-full px-3 py-2 rounded-lg border text-sm">`;
card.innerHTML = `<h4 class="text-xs font-extrabold uppercase">🔐 Admin login badlein</h4>
  ${field('curPass', 'password', 'Current password')}${field('newEmail', 'email', 'New email (optional)')}${field('newPass', 'password', 'New password (min 8, optional)')}
  <button type="button" id="saveLogin" class="w-full py-2 rounded-lg bg-slate-900 text-white text-xs font-bold">Update</button>`;
$('adminSettingsTab').appendChild(card);
eye($('curPass')); eye($('newPass'));
$('saveLogin').onclick = async () => {
  const u = auth.currentUser, email = $('newEmail').value.trim(), pass = $('newPass').value;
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
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mt-1 text-xs font-bold text-amber-700';
  const set = (locked) => { input.disabled = locked; input.style.opacity = locked ? 0.6 : 1; b.textContent = locked ? '🔒 Locked (tap to unlock)' : '🔓 Unlocked (tap to lock)'; };
  b.onclick = () => set(!input.disabled);
  set(true); input.after(b); lockers.push(set);
});
const saveSettingsOld = saveSiteSettings;
saveSiteSettings = () => {
  saveSettingsOld();
  lockers.forEach((set) => set(true));
  siteSettings.whatsappLocked = true; saveState();
  if (typeof applyWhatsappLockUI === "function") applyWhatsappLockUI();
};

// Customers sign in with Google only: the demo OTP is hidden
[...$('authStepPhone').children].forEach((el) => {
  if (!el.matches('[onclick="signInWithGoogleDemo()"]')) el.style.display = 'none';
});
sendOtp = verifyOtp = () => {};

// First Google sign-in opens the profile form (name, mobile, address)
const phoneBox = document.createElement('input');
phoneBox.type = 'tel'; phoneBox.maxLength = 10; phoneBox.inputMode = 'numeric';
phoneBox.placeholder = '10-digit mobile number';
phoneBox.className = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-sm';
$('authAddressInput').parentElement.before(phoneBox);
const showForm = () => {
  openModal('authModal');
  view.classList.add('hidden'); $('authStepPhone').classList.add('hidden'); $('authStepProfile').classList.remove('hidden');
  $('authNameInput').value = currentUser.name || '';
  phoneBox.value = currentUser.phone || '';
  $('authAddressInput').value = currentUser.address || currentLocation || '';
};
const incomplete = () => !currentUser.phone || !currentUser.address;
const googleSignIn = signInWithGoogleDemo;
signInWithGoogleDemo = async () => { await googleSignIn(); if (auth.currentUser && currentUser && incomplete()) showForm(); };
saveUserProfile = () => {
  const name = $('authNameInput').value.trim(), phone = phoneBox.value.trim(), address = $('authAddressInput').value.trim();
  if (!name || !/^[6-9]\d{9}$/.test(phone) || !address) return showToast('Naam, sahi mobile number aur address bharein');
  currentUser = { ...currentUser, name, phone, address }; currentLocation = address;
  saveProfile(); openAuthModal();
};

// Six rotating search hints, one at a time
document.head.insertAdjacentHTML('beforeend', `<style>@keyframes tfPlaceholderSlide {
  0% { transform: translateY(100%); opacity: 0; } 3%, 14% { transform: translateY(0); opacity: 1; }
  16.6%, 100% { transform: translateY(-100%); opacity: 0; } }</style>`);

// ===== Categories page =====
const cats = document.createElement('div');
cats.id = 'catModal'; cats.className = 'tf-modal-layer fixed inset-0 bg-white hidden flex-col overflow-y-auto p-4';
document.body.appendChild(cats);
const openCategories = () => {
  cats.innerHTML = '<div class="flex justify-between mb-3 font-extrabold text-lg"><span>All Categories</span><button type="button" data-x>✕</button></div><div class="grid grid-cols-3 gap-3">' +
    ['All', ...new Set(productsCatalog.map((p) => p.cat))].map((c) => `<button type="button" data-c="${esc(c)}" class="border rounded-xl p-3 text-xs font-bold"><div class="text-3xl">${esc(productsCatalog.find((p) => c === 'All' || p.cat === c)?.emoji || '🛒')}</div>${esc(c)}</button>`).join('') + '</div>';
  openModal('catModal');
};
cats.onclick = (e) => {
  const c = e.target.closest('[data-c]');
  if (!c && !e.target.closest('[data-x]')) return;
  closeModal('catModal');
  if (c) { selectedCategory = c.dataset.c; renderCategories(); renderProducts(); $('categoryChips').scrollIntoView(); }
};
document.querySelectorAll('[onclick="focusSearch()"]').forEach((b) => { if (/Categor|श्रेणि/.test(b.textContent)) { b.removeAttribute('onclick'); b.onclick = openCategories; } });

// ===== Full profile and dashboard =====
const PERSONAL = [['first', 'First Name*'], ['last', 'Last Name*'], ['phone', 'Mobile Number*', 'tel'], ['email', 'Email Address*', 'email'], ['dob', 'Date of Birth', 'date'], ['gender', 'Gender', ['', 'Male', 'Female', 'Other']]];
const ADDRESS = [['name', 'Full Name*'], ['phone', 'Mobile Number*', 'tel'], ['pin', 'PIN Code*', 'tel'], ['house', 'House / Flat / Building Number*'], ['area', 'Area / Street / Locality*'], ['landmark', 'Landmark'], ['city', 'Village / City*'], ['district', 'District*'], ['state', 'State*'], ['country', 'Country*'], ['type', 'Address Type', ['Home', 'Work']]];
const inputs = (list, pre, data) => list.map(([k, label, type]) => `<label class="block text-xs font-bold">${label}${Array.isArray(type)
  ? `<select id="${pre}${k}" class="w-full border rounded-lg px-3 py-2 text-sm font-normal">${type.map((o) => `<option ${data[k] === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`
  : `<input id="${pre}${k}" type="${type || 'text'}" value="${esc(data[k])}" class="w-full border rounded-lg px-3 py-2 text-sm font-normal">`}</label>`).join('');
const read = (list, pre) => Object.fromEntries(list.map(([k]) => [k, $(pre + k).value.trim()]));
const badPersonal = (d) => (!d.first || !d.last ? 'Naam bharein' : !/^[6-9]\d{9}$/.test(d.phone) ? 'Sahi mobile number bharein' : !/^\S+@\S+\.\S+$/.test(d.email) ? 'Sahi email bharein' : '');
const badAddress = (d) => (!d.name || !d.house || !d.area || !d.city || !d.district || !d.state || !d.country ? 'Address ke * wale khane bharein' : !/^[6-9]\d{9}$/.test(d.phone) ? 'Sahi mobile number bharein' : !/^\d{6}$/.test(d.pin) ? '6 ank ka PIN bharein' : '');
const line = (a) => [a.house, a.area, a.landmark, a.city, a.district, a.state, a.country, a.pin].filter(Boolean).join(', ');
const complete = () => currentUser?.first && currentUser.addresses?.length;
const put = (changes) => {
  currentUser = { ...currentUser, ...changes };
  if (currentUser.first) currentUser.name = `${currentUser.first} ${currentUser.last}`;
  const a = currentUser.addresses?.find((x) => x.def) || currentUser.addresses?.[0];
  currentUser.address = a ? line(a) : ''; currentLocation = a ? `${a.city} ${a.pin}` : '';
  saveProfile();
};
const page = (title, body, back = true) => {
  view.innerHTML = `${back ? '<button type="button" data-m="home" class="text-green-700 font-bold text-sm">‹ Back</button>' : ''}<div class="font-extrabold my-2">${title}</div><div class="space-y-2">${body}</div>`;
};
const button = (m, label, arg = '') => `<button type="button" data-m="${m}" data-a="${esc(arg)}" class="w-full py-2.5 rounded-xl bg-green-700 text-white font-bold text-sm">${label}</button>`;
const item = (m, label) => `<button type="button" data-m="${m}" class="w-full flex justify-between py-2.5 border-b text-sm"><span>${label}</span><span>›</span></button>`;
const emptyAddress = () => ({ name: currentUser.name, phone: currentUser.phone, country: 'India', state: 'Bihar' });
const onboard = () => {
  const [first, ...rest] = (currentUser.name || '').split(' ');
  page('Apni profile poori karein', `<div class="text-xs">* zaroori hai</div>${inputs(PERSONAL, 'u_', { first, last: rest.join(' '), ...currentUser })}<div class="font-extrabold pt-2">Address Details</div>${inputs(ADDRESS, 'a_', emptyAddress())}${button('create', 'Save & Continue')}`, false);
};
const home = () => {
  const u = currentUser;
  page('', `<div class="text-center">${u.photo ? `<img src="${esc(u.photo)}" alt="" class="w-20 h-20 rounded-full object-cover mx-auto">` : '<div class="text-5xl">👤</div>'}<div class="font-extrabold">${esc(u.name)}</div><div class="text-xs">${esc(u.email)}</div></div>
    ${item('personal', '👤 Personal Details / Edit Profile')}${item('addresses', '📍 Address Details / Manage')}
    <div class="font-extrabold pt-2">Shopping</div>${item('orders', '📦 My Orders')}${item('again', '🔁 Buy Again')}${item('wish', '♥ Wishlist / Saved Products')}${item('cart', '🛒 My Cart')}${item('recent', '🕘 Recently Viewed')}${item('rate', '⭐ My Ratings')}
    <div class="font-extrabold pt-2">Account Settings</div>${item('security', '🔐 Login & Security')}${item('notify', '🔔 Order alerts: ' + (u.alerts === false ? 'Off' : 'On'))}${item('lang', '🌐 Language')}${item('help', '💬 Customer Support')}${item('delete', '🗑 Delete Account')}${item('out', '🚪 Logout')}`, false);
};
const bought = () => [...new Set(orders.flatMap((o) => o.items.map((i) => i.id)))].map(byId).filter(Boolean);
const products = (title, list, extra) => page(title, list.map((p) => `<div class="border rounded-xl p-2 text-sm flex justify-between items-center gap-2"><span>${esc(p.emoji)} ${esc(p.en)} ₹${Number(p.price)}</span>${extra(p)}</div>`).join('') || '<div class="text-xs">Abhi kuch nahi hai</div>');
const addButton = (p) => (p.inStock === false ? 'Out of stock' : `<button type="button" data-m="add" data-a="${esc(p.id)}" class="px-3 py-1 rounded-lg bg-green-700 text-white text-xs">Add</button>`);
const actions = {
  home,
  create: () => {
    const d = read(PERSONAL, 'u_'), a = read(ADDRESS, 'a_'), bad = badPersonal(d) || badAddress(a);
    if (bad) return showToast(bad);
    put({ ...d, addresses: [{ ...a, def: true }] }); home();
  },
  personal: () => page('Personal Details', `<label class="block text-xs font-bold">Profile Picture<input id="u_photo" type="file" accept="image/*" class="block text-xs"></label>${inputs(PERSONAL, 'u_', currentUser)}${button('savePersonal', 'Save')}`),
  savePersonal: () => { const d = read(PERSONAL, 'u_'), bad = badPersonal(d); if (bad) return showToast(bad); put(d); home(); },
  addresses: () => page('Addresses', (currentUser.addresses || []).map((a, i) => `<div class="border rounded-xl p-2 text-xs"><b>${esc(a.type)}${a.def ? ' • Default' : ''}</b><br>${esc(a.name)}, ${esc(a.phone)}<br>${esc(line(a))}<div class="flex gap-3 font-bold pt-1"><button type="button" data-m="edit" data-a="${i}">Edit</button><button type="button" data-m="def" data-a="${i}">Make default</button><button type="button" data-m="remove" data-a="${i}">Delete</button></div></div>`).join('') + button('edit', '+ Add address', -1)),
  edit: (i) => { const a = currentUser.addresses?.[i] || emptyAddress(); page('Address', `${inputs(ADDRESS, 'a_', a)}<label class="text-sm"><input id="a_def" type="checkbox" ${a.def ? 'checked' : ''}> Default Address</label>${button('saveAddress', 'Save', i)}`); },
  saveAddress: (i) => {
    const a = { ...read(ADDRESS, 'a_'), def: $('a_def').checked }, bad = badAddress(a);
    if (bad) return showToast(bad);
    let list = [...(currentUser.addresses || [])];
    if (a.def) list = list.map((x) => ({ ...x, def: false }));
    if (Number(i) < 0) list.push(a); else list[i] = a;
    put({ addresses: list }); actions.addresses();
  },
  def: (i) => { put({ addresses: currentUser.addresses.map((x, n) => ({ ...x, def: n === Number(i) })) }); actions.addresses(); },
  remove: (i) => { if (currentUser.addresses.length < 2) return showToast('Ek address zaroori hai'); put({ addresses: currentUser.addresses.filter((x, n) => n !== Number(i)) }); actions.addresses(); },
  again: () => products('Buy Again', bought(), addButton),
  recent: () => products('Recently Viewed', (currentUser.recent || []).map(byId).filter(Boolean), addButton),
  add: (id) => addToCart(id),
  rate: () => products('My Ratings (sirf aapko dikhti hain)', bought(), (p) => `<span>${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-m="star" data-a="${esc(p.id)}|${n}">${n <= (currentUser.ratings?.[p.id] || 0) ? '★' : '☆'}</button>`).join('')}</span>`),
  star: (arg) => { const [id, n] = arg.split('|'); put({ ratings: { ...currentUser.ratings, [id]: Number(n) } }); actions.rate(); },
  security: () => page('Login & Security', `<div class="text-sm">Aap Google account se login hain: <b>${esc(auth.currentUser?.email || currentUser.email)}</b><br>Password aur 2-Step Verification Google account settings se badlein.</div>${button('out', 'Logout')}`),
  notify: () => { put({ alerts: currentUser.alerts === false }); home(); },
  lang: () => toggleLang(),
  help: () => triggerSupportWhatsApp(),
  orders: () => { closeModal('authModal'); openCartModal('orders'); },
  cart: () => { closeModal('authModal'); openCartModal('cart'); },
  wish: () => { closeModal('authModal'); openWishlistModal(); },
  out: () => logoutUser(),
  delete: async () => {
    if (!confirm('Account aur profile hamesha ke liye delete karein? Dukaan ke order records rahenge.')) return;
    try {
      const u = auth.currentUser;
      await u.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
      await db.doc('users/' + u.uid).delete();
      await u.delete();
      currentUser = null; currentLocation = ''; saveState(true); updateBadges(); closeModal('authModal'); showToast('Account delete ho gaya');
    } catch (e) { authFail(e); }
  },
};
view.addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) actions[b.dataset.m](b.dataset.a); });
view.addEventListener('change', (e) => {
  if (e.target.id !== 'u_photo' || !e.target.files[0]) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'), s = Math.min(img.width, img.height);
    c.width = c.height = 200;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 200, 200);
    put({ photo: c.toDataURL('image/jpeg', 0.7) }); showToast('Photo save ho gayi');
  };
  img.src = URL.createObjectURL(e.target.files[0]);
});
openAuthModal = () => {
  if (currentUser && !complete() && !auth.currentUser) currentUser = null;
  if (!currentUser) return openAuthOld();
  $('authStepPhone').classList.add('hidden'); $('authStepProfile').classList.add('hidden'); view.classList.remove('hidden');
  if (complete()) home(); else onboard();
  openModal('authModal');
};
signInWithGoogleDemo = async () => {
  try {
    const { user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    const saved = (await db.doc('users/' + user.uid).get()).data()?.profile;
    currentUser = saved || { name: user.displayName || '', email: user.email, photo: user.photoURL || '', phone: '', address: '' };
    currentLocation = ''; if (complete()) put({}); else saveProfile();
    openAuthModal();
  } catch (e) { showToast('Google sign-in: ' + (e.code || e.message)); }
};
const logoutOld = logoutUser;
logoutUser = () => { currentLocation = ''; logoutOld(); };
$('productGrid').addEventListener('click', (e) => {
  const id = e.target.closest('#productGrid > div')?.innerHTML.match(/toggleWishlist\('([\w-]+)'\)/)?.[1];
  if (id && currentUser) put({ recent: [id, ...(currentUser.recent || []).filter((x) => x !== id)].slice(0, 10) });
}, true);
const toastOld = showToast;
showToast = (m) => { if (currentUser?.alerts === false && /^Order TK/.test(m)) return; toastOld(m); };

// ===== Lock button for the WhatsApp number =====
const wa = $('settingWhatsapp');
if (wa) {
  if ($('toggleWhatsappLockBtn')) $('toggleWhatsappLockBtn').style.display = 'none';
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mt-1 block text-xs font-bold text-amber-700';
  const set = (locked) => { wa.disabled = wa.readOnly = locked; siteSettings.whatsappLocked = locked; b.textContent = locked ? '🔒 Locked (tap to unlock)' : '🔓 Unlocked (tap to lock)'; };
  b.onclick = () => set(!wa.disabled);
  (wa.parentElement.classList.contains('flex') ? wa.parentElement : wa).after(b); set(true);
  const save2 = saveSiteSettings;
  saveSiteSettings = () => {
    const number = wa.value.replace(/\D/g, '');
    if (!wa.disabled && number.length >= 10) siteSettings.whatsapp = number;
    save2(); set(true); saveState();
  };
}

// ===== Delivery location: GPS or typing with suggestions (Photon / OpenStreetMap) =====
if (!localStorage.getItem('tf_loc_reset')) { currentLocation = ''; localStorage.setItem('tf_loc_reset', '1'); saveState(true); updateBadges(); }
const placeName = (p) => [...new Set([p.name, p.street, p.district, p.city, p.county, p.state, p.postcode].filter(Boolean))].join(', ');
const pickPlace = (text) => { currentLocation = text; saveState(true); updateBadges(); closeModal('locationModal'); };
const geo = async (path) => (await (await fetch('https://photon.komoot.io/' + path)).json()).features || [];
const showPlaces = (names) => {
  const box = $('locationSuggestions');
  box.innerHTML = names.map((n) => `<button type="button" class="w-full text-left px-3 py-2 rounded-xl border text-xs">📍 ${esc(n)}</button>`).join('');
  [...box.children].forEach((b, i) => { b.onclick = () => pickPlace(names[i]); });
};
const gps = document.createElement('button');
gps.type = 'button'; gps.className = 'w-full py-2.5 rounded-xl border border-green-700 text-green-700 font-bold text-sm';
gps.textContent = '🎯 Use my current location';
gps.onclick = () => {
  if (!navigator.geolocation) return showToast('Location type karein');
  showToast('Location dhoondh rahe hain...');
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    try {
      const [f] = await geo(`reverse?lat=${coords.latitude}&lon=${coords.longitude}`);
      if (f) pickPlace(placeName(f.properties)); else showToast('Location type karein');
    } catch (_) { showToast('Location nahi mili, type karein'); }
  }, () => showToast('Location permission nahi mili, type karein'), { enableHighAccuracy: true, timeout: 15000 });
};
$('locationSearchInput').before(gps);
let typing;
handleLocationInput = () => {
  clearTimeout(typing);
  const q = $('locationSearchInput').value.trim();
  if (q.length < 3) return showPlaces([]);
  typing = setTimeout(async () => {
    try {
      const found = await geo(`api/?limit=6&lat=24.65&lon=84.43&q=${encodeURIComponent(q)}`);
      if (q === $('locationSearchInput').value.trim()) showPlaces(found.map((f) => placeName(f.properties)));
    } catch (_) { showPlaces([]); }
  }, 400);
};
openLocationModal = () => { $('locationSearchInput').value = ''; showPlaces([]); openModal('locationModal'); };
if (!sessionStorage.getItem('tf_loc_asked')) { sessionStorage.setItem('tf_loc_asked', '1'); openLocationModal(); }

// ===== Admin: clear all orders from the database =====
clearAllOrders = async () => {
  if (!adminLoggedIn || !adminOrders.length) return showToast('Koi order nahi hai');
  if (prompt(`${adminOrders.length} orders hamesha ke liye delete honge. Pakka karne ke liye CLEAR likhein`) !== 'CLEAR') return;
  try {
    const list = [...adminOrders];
    for (let i = 0; i < list.length; i += 400) {
      const batch = db.batch();
      list.slice(i, i + 400).forEach((o) => batch.delete(db.collection('orders').doc(o._id)));
      await batch.commit();
    }
    showToast('Saare orders delete ho gaye');
  } catch (e) { fail(e); }
};

// ===== Profile photo on the bottom Account button =====
const accountIcon = $('authBtnMobileText').previousElementSibling;
const defaultIcon = accountIcon?.innerHTML;
const badgesOld = updateBadges;
updateBadges = () => {
  badgesOld();
  if (accountIcon) accountIcon.innerHTML = currentUser?.photo ? `<img src="${esc(currentUser.photo)}" alt="" style="width:24px;height:24px;border-radius:50%;object-fit:cover">` : defaultIcon;
};
updateBadges();

// ===== GPS: two map services, then the coordinates themselves =====
gps.onclick = () => {
  if (!navigator.geolocation) return showToast('Location type karein');
  showToast('Location dhoondh rahe hain...');
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    const { latitude: lat, longitude: lon } = coords;
    let name = '';
    try { name = (await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=${lang}`)).json()).display_name || ''; } catch (_) {}
    if (!name) { try { const [f] = await geo(`reverse?lat=${lat}&lon=${lon}&radius=20`); if (f) name = placeName(f.properties); } catch (_) {} }
    pickPlace(name || `GPS ${lat.toFixed(5)}, ${lon.toFixed(5)}`);
  }, () => showToast('Location permission nahi mili, type karein'), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
};

// ===== One language at a time: "shown in code | English (if different) | Hindi" =====
const WORDS = `Apni profile poori karein|Complete your profile|अपनी प्रोफ़ाइल पूरी करें
zaroori hai|required|ज़रूरी है
First Name||पहला नाम
Last Name||अंतिम नाम
Mobile Number||मोबाइल नंबर
Email Address||ईमेल पता
Date of Birth||जन्म तिथि
Gender||लिंग
Male||पुरुष
Female||महिला
Other||अन्य
Address Details||पते की जानकारी
Full Name||पूरा नाम
PIN Code||पिन कोड
House / Flat / Building Number||मकान / फ़्लैट / बिल्डिंग नंबर
Area / Street / Locality||इलाका / गली / मोहल्ला
Landmark||पहचान चिन्ह
Village / City||गाँव / शहर
District||ज़िला
State||राज्य
Country||देश
Address Type||पते का प्रकार
Home||घर
Work||दफ़्तर
Default Address||मुख्य पता
Default||मुख्य
Save & Continue||सेव करें और आगे बढ़ें
Save||सेव करें
Back||वापस
Personal Details / Edit Profile||निजी जानकारी / प्रोफ़ाइल बदलें
Personal Details||निजी जानकारी
Profile Picture||प्रोफ़ाइल फ़ोटो
Address Details / Manage||पते देखें / बदलें
Addresses||पते
Address||पता
Add address||नया पता जोड़ें
Edit||बदलें
Make default||मुख्य बनाएँ
Delete||हटाएँ
Shopping||ख़रीदारी
My Orders||मेरे ऑर्डर
Buy Again||दोबारा ख़रीदें
Wishlist / Saved Products||विशलिस्ट / सेव सामान
My Cart||मेरा कार्ट
Cart||कार्ट
Recently Viewed||हाल में देखा
My Ratings (sirf aapko dikhti hain)|My Ratings (only you can see them)|मेरी रेटिंग (सिर्फ़ आपको दिखती है)
My Ratings||मेरी रेटिंग
Abhi kuch nahi hai|Nothing here yet|अभी कुछ नहीं है
Add||जोड़ें
Out of stock||स्टॉक ख़त्म
Account Settings||अकाउंट सेटिंग
Login & Security||लॉगिन और सुरक्षा
Order alerts: On||ऑर्डर सूचना: चालू
Order alerts: Off||ऑर्डर सूचना: बंद
Language||भाषा
Customer Support||ग्राहक सहायता
Delete Account||अकाउंट हटाएँ
Logout||लॉग आउट
Use my current location||मेरी मौजूदा लोकेशन लें
Location dhoondh rahe hain...|Finding your location...|लोकेशन ढूँढ रहे हैं...
Location type karein|Please type your location|कृपया लोकेशन लिखें
Location permission nahi mili, type karein|Location permission denied. Please type it|लोकेशन की अनुमति नहीं मिली, कृपया लिखें
All Categories||सभी श्रेणियाँ
Invoice PDF||बिल PDF
No orders yet||अभी कोई ऑर्डर नहीं
Pending||लंबित
Approved||स्वीकृत
Delivered||पहुँचा दिया
Unavailable||उपलब्ध नहीं
Naam bharein|Enter your name|अपना नाम भरें
Sahi mobile number bharein|Enter a correct mobile number|सही मोबाइल नंबर भरें
Sahi email bharein|Enter a correct email|सही ईमेल भरें
Address ke * wale khane bharein|Fill the address fields marked *|* वाले पते के खाने भरें
6 ank ka PIN bharein|Enter a 6-digit PIN|6 अंकों का पिन भरें
Ek address zaroori hai|At least one address is required|कम से कम एक पता ज़रूरी है
Photo save ho gayi|Photo saved|फ़ोटो सेव हो गई
Account delete ho gaya|Account deleted|अकाउंट हटा दिया गया
Account aur profile hamesha ke liye delete karein? Dukaan ke order records rahenge.|Delete your account and profile for ever? The shop keeps order records.|अकाउंट और प्रोफ़ाइल हमेशा के लिए हटाएँ? दुकान के ऑर्डर रिकॉर्ड रहेंगे।`.split('\n').map((l) => { const [src, en, hi] = l.split('|'); return [src, en || src, hi]; });
const lookup = new Map(WORDS.flatMap((w) => w.map((v) => [v, w])));
const tr = (text) => {
  const whole = lookup.get(text.trim());
  const [, pre, core, post] = whole ? [0, '', text.trim(), ''] : text.trim().match(/^([^A-Za-z0-9\u0900-\u097F]*)(.*?)([\s*›]*)$/s) || [0, '', '', ''];
  const w = whole || lookup.get(core);
  return w ? text.replace(text.trim(), () => pre + w[lang === 'hi' ? 2 : 1] + post) : text;
};
const translate = (root) => {
  const walk = document.createTreeWalker(root, 4);
  for (let n = root.nodeType === 3 ? root : walk.nextNode(); n; n = walk.nextNode()) {
    if (n.parentElement?.closest('script,style,textarea')) continue;
    if (n.parentElement?.tagName === 'OPTION' && !n.parentElement.hasAttribute('value')) n.parentElement.value = n.nodeValue;
    const next = tr(n.nodeValue);
    if (next !== n.nodeValue) n.nodeValue = next;
  }
};
const watcher = new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(translate)));
watcher.observe(document.body, { childList: true, subtree: true });
const langOld = toggleLang;
toggleLang = () => { langOld(); translate(document.body); };
const ask = window.confirm.bind(window);
window.confirm = (m) => ask(tr(m));
translate(document.body);

// ===== Login is required to order =====
const orderOpen = handlePlaceOrderClick;
const googleUser = () => auth.currentUser?.providerData?.some((p) => p.providerId === 'google.com');
handlePlaceOrderClick = () => {
  if (!googleUser() || !complete()) {
    closeModal('cartModal'); openAuthModal();
    return showToast(lang === 'hi' ? 'ऑर्डर के लिए पहले लॉगिन करें और प्रोफ़ाइल भरें' : 'Please log in and complete your profile to order');
  }
  const started = checkoutStep, before = orders.length;
  orderOpen();
  if (!started && checkoutStep) track('checkout_start');
  if (orders.length > before) { track('order'); track('whatsapp'); }
};
auth.onAuthStateChanged((u) => { if (u) watchOrders(); });

// ===== Activity events =====
const GA_ID = ''; // Google Analytics 4 Measurement ID (G-XXXXXXX)
if (GA_ID) {
  document.head.appendChild(Object.assign(document.createElement('script'), { async: true, src: 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID }));
  window.dataLayer = []; window.gtag = function () { window.dataLayer.push(arguments); };
  gtag('js', new Date()); gtag('config', GA_ID);
}
const ua = navigator.userAgent;
const device = /Mobi|Android/i.test(ua) ? 'Mobile' : 'Desktop';
const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other';
const vid = localStorage.getItem('tf_vid') || Math.random().toString(36).slice(2, 12);
localStorage.setItem('tf_vid', vid);
function track(type, pid = '', uid = auth.currentUser?.uid || '') {
  if (adminLoggedIn) return;
  const a = currentUser?.addresses?.find((x) => x.def) || {};
  try { db.collection('events').add({ type, pid: String(pid), uid, vid, t: Date.now(), device, browser, city: a.city || '', state: a.state || '' }).catch(() => {}); } catch (_) {}
  if (window.gtag) gtag('event', type, { item_id: pid });
}
if (!sessionStorage.getItem('tf_visit')) { sessionStorage.setItem('tf_visit', '1'); track('visit'); }
const addOld = addToCart; addToCart = (id, q) => { addOld(id, q); track('cart_add', id); };
const qtyOld = updateCartQty; updateCartQty = (id, d) => { qtyOld(id, d); track(d > 0 ? 'cart_add' : 'cart_remove', id); };
const removeOld = removeFromCart; removeFromCart = (id) => { removeOld(id); track('cart_remove', id); };
const supportOld = triggerSupportWhatsApp; triggerSupportWhatsApp = () => { supportOld(); track('whatsapp', 'support'); };
$('productGrid').addEventListener('click', (e) => {
  const id = e.target.closest('#productGrid > div')?.innerHTML.match(/toggleWishlist\('([\w-]+)'\)/)?.[1];
  if (id && !e.target.closest('button')) track('view', id);
}, true);
const googleOld = signInWithGoogleDemo;
signInWithGoogleDemo = async () => { await googleOld(); if (googleUser()) track('login', 'google'); };
const outOld = logoutUser;
logoutUser = () => { if (googleUser()) track('logout', 'google'); outOld(); };

// ===== Admin analytics tab =====
const tabBtn = document.createElement('button');
tabBtn.type = 'button'; tabBtn.textContent = '📊 Analytics';
tabBtn.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100';
$('tabSettingsBtn').after(tabBtn);
const board = document.createElement('div');
board.className = 'hidden flex-1 overflow-y-auto p-4 space-y-3 text-xs';
$('adminPanelView').appendChild(board);
const switchOld = switchAdminTab;
switchAdminTab = (t) => { board.classList.add('hidden'); switchOld(t); };
let report = [];
const box = (title, rows) => `<div class="bg-white border rounded-xl p-3"><div class="font-extrabold mb-1">${title}</div>${rows.map(([k, v]) => `<div class="flex justify-between gap-2 border-b py-1"><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('') || 'No data'}</div>`;
const rankBy = (list, key) => Object.entries(list.reduce((m, x) => { const k = key(x) || 'Unknown'; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 10);
const showBoard = async (days = 1) => {
  ['adminProductsTab', 'adminOrdersTab', 'adminSettingsTab'].forEach((i) => $(i).classList.add('hidden'));
  board.classList.remove('hidden'); board.innerHTML = 'Loading...';
  try {
    const since = new Date().setHours(0, 0, 0, 0) - (days - 1) * 864e5;
    const ev = (await db.collection('events').where('t', '>=', since).orderBy('t', 'desc').limit(3000).get()).docs.map((d) => d.data());
    const users = (await db.collection('users').limit(500).get()).docs.map((d) => ({ id: d.id, ...d.data().profile }));
    const who = (id) => users.find((u) => u.id === id)?.name || 'Guest';
    const of = (t) => ev.filter((e) => e.type === t), name = (e) => byId(e.pid)?.en || e.pid;
    const list = adminOrders.filter((o) => o.createdAt >= since), sold = list.filter((o) => o.status !== 'Unavailable');
    const revenue = sold.reduce((s, o) => s + Number(o.total || 0), 0);
    const when = (t) => new Date(Number(t)).toLocaleString();
    report = [['Date', 'Type', 'Customer', 'Detail', 'City', 'State', 'Device', 'Browser'],
      ...ev.map((e) => [when(e.t), e.type, who(e.uid), name(e), e.city, e.state, e.device, e.browser]),
      ...list.map((o) => [when(o.createdAt), 'order_record', o.customer?.name, `${o.id} Rs${o.total} ${o.status}`])];
    board.innerHTML = `<div class="flex gap-2">${[[1, 'Daily'], [7, 'Weekly'], [30, 'Monthly']].map(([d, l]) => `<button type="button" data-days="${d}" class="px-3 py-1.5 rounded-lg font-bold ${d === days ? 'bg-green-700 text-white' : 'bg-white border'}">${l}</button>`).join('')}<button type="button" data-csv class="ml-auto px-3 py-1.5 rounded-lg bg-slate-900 text-white font-bold">⬇ CSV</button></div>` +
      box('Visitors', [['Unique devices', new Set(ev.map((e) => e.vid)).size], ['Visits', of('visit').length], ['WhatsApp intents', of('whatsapp').length]]) +
      box('Sales', [['Orders', list.length], ['Order value (not yet paid-checked)', '₹' + revenue], ['Average order', '₹' + (sold.length ? Math.round(revenue / sold.length) : 0)]]) +
      box('Order status', rankBy(list, (o) => o.status)) +
      box('Checkout', [['Started', of('checkout_start').length], ['Completed', of('order').length]]) +
      box('Cart', [['Added', of('cart_add').length], ['Removed', of('cart_remove').length]]) +
      box('Most viewed', rankBy(of('view'), name)) + box('Most added to cart', rankBy(of('cart_add'), name)) +
      box('Login history', ev.filter((e) => e.type === 'login' || e.type === 'logout').slice(0, 30).map((e) => [`${who(e.uid)} • ${e.type} (${e.pid})`, when(e.t)])) +
      box(`Customers (${users.length})`, users.map((u) => [u.name || u.email, u.phone || u.email])) +
      box('City', rankBy(ev, (e) => e.city)) + box('State', rankBy(ev, (e) => e.state)) + box('Device', rankBy(ev, (e) => e.device)) + box('Browser', rankBy(ev, (e) => e.browser));
    board.dataset.days = days;
  } catch (e) { board.innerHTML = 'Analytics load nahi hua: ' + esc(e.code || e.message); }
};
tabBtn.onclick = () => showBoard();
board.onclick = (e) => {
  const d = e.target.closest('[data-days]');
  if (d) return showBoard(Number(d.dataset.days));
  if (!e.target.closest('[data-csv]')) return;
  const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff' + report.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  link.download = 'transkon-report.csv'; link.click();
};

// ===== Lock for the admin Orders tab: no status change or delete while locked =====
const orderLock = document.createElement('button');
orderLock.type = 'button';
orderLock.className = 'w-full py-2 rounded-lg border text-xs font-bold text-amber-700 bg-amber-50';
let ordersLocked = true;
const setOrderLock = (v) => { ordersLocked = v; orderLock.textContent = v ? '🔒 Orders Locked (tap to unlock)' : '🔓 Orders Unlocked (tap to lock)'; };
orderLock.onclick = () => setOrderLock(!ordersLocked);
setOrderLock(true);
$('adminOrdersTab').prepend(orderLock);
$('adminOrdersTab').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!ordersLocked || !b || b === orderLock || b.dataset.act === 'invoice') return;
  e.stopPropagation(); e.preventDefault();
  showToast(lang === 'hi' ? 'पहले ऑर्डर अनलॉक करें' : 'Unlock orders first');
}, true);
const switchLocked = switchAdminTab;
switchAdminTab = (t) => { setOrderLock(true); switchLocked(t); };

// ===== Invoice: colourful header with logo, no app panels in the PDF =====
(() => {
  document.head.insertAdjacentHTML('beforeend', `<style>
    #invoiceModal, #invoiceModal * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    #invoiceSheetContent thead tr { background: #15803d; } #invoiceSheetContent thead th { color: #fff; }
    #invoiceSheetContent tbody tr:nth-child(even) { background: #f0fdf4; }
    @media print { #mobileBottomDock, #stickyCart, #toast { clip-path: inset(100%) !important; height: 0 !important; padding: 0 !important; border: 0 !important; box-shadow: none !important; } }
  </style>`);
  const drawInvoice = openOrderInvoicePdf;
  openOrderInvoicePdf = (id) => {
    drawInvoice(id);
    try {
      const head = $('invoiceSheetContent').firstElementChild.firstElementChild;
      const info = [...head.lastElementChild.children].map((x) => x.textContent.trim());
      head.className = '';
      head.innerHTML = `<div style="height:8px;background:linear-gradient(90deg,#15803d,#84cc16,#facc15,#f97316,#dc2626)"></div>
        <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:16px 20px;background:linear-gradient(135deg,#f0fdf4,#fefce8)">
          <div style="display:flex;gap:12px;align-items:center">
            <img src="icon-512.png" alt="Transkon Fresh logo" style="width:76px;height:76px;border-radius:16px">
            <div><div style="font-size:26px;font-weight:900;font-style:italic;line-height:1.1"><span style="color:#14532d">Trans</span><span style="color:#65a30d">Kon</span> <span style="color:#ea580c">Fresh</span></div>
              <div style="font-size:11px;font-weight:700;color:#fff;background:#15803d;border-radius:99px;padding:2px 10px;display:inline-block">FRESH VEGETABLES &amp; MORE</div>
              <div style="font-size:11px;font-style:italic;color:#166534">Fresh Choices for a Healthy Lifestyle!</div></div>
          </div>
          <div style="text-align:right"><div style="font-size:12px;font-weight:800;color:#dc2626;letter-spacing:2px">INVOICE</div>
            <div style="font-size:17px;font-weight:900;color:#14532d">${esc(info[1])}</div><div style="font-size:11px;color:#475569">${esc(info[2])}</div></div>
        </div>`;
    } catch (e) { console.error(e); } // the plain invoice stays if this fails
  };
})();

// ===== Google sign-in: retry when the profile read is refused right after login =====
(() => {
  const readProfile = async (user) => {
    for (let n = 1; ; n++) {
      try {
        await user.getIdToken(n > 1);
        return (await db.doc('users/' + user.uid).get()).data()?.profile;
      } catch (e) {
        if (n === 3) throw e;
        await new Promise((r) => setTimeout(r, 1200 * n));
      }
    }
  };
  signInWithGoogleDemo = async () => {
    let user;
    try { ({ user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider())); }
    catch (e) { return showToast('Google sign-in: ' + (e.code || e.message)); }
    try {
      const saved = await readProfile(user);
      currentUser = saved || { name: user.displayName || '', email: user.email, photo: user.photoURL || '', phone: '', address: '' };
      currentLocation = '';
      if (complete()) put({}); else saveProfile();
      openAuthModal();
      track('login', 'google');
    } catch (e) {
      showToast((lang === 'hi' ? 'प्रोफ़ाइल नहीं खुली, दोबारा लॉगिन करें: ' : 'Could not open your profile, please sign in again: ') + (e.code || e.message));
    }
  };
})();

// ===== Delivery boys, delivery code, more analytics =====
(() => {
  let boys = [];
  const tab = document.createElement('button');
  tab.type = 'button'; tab.textContent = '🛵 Delivery';
  tab.className = 'px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100';
  $('tabSettingsBtn').after(tab);
  const panel = document.createElement('div');
  panel.className = 'hidden flex-1 overflow-y-auto p-4 space-y-2 text-xs';
  $('adminPanelView').appendChild(panel);
  const input = (id, hint, type = 'text') => `<input id="${id}" type="${type}" placeholder="${hint}" class="w-full border rounded-lg px-3 py-2 text-sm">`;
  const draw = () => {
    panel.innerHTML = `<div class="bg-white border rounded-xl p-3 space-y-2"><b>New delivery boy</b>${input('dbName', 'Name')}${input('dbPhone', '10-digit mobile (login ID)', 'tel')}${input('dbPass', 'Password (min 8)')}<button type="button" data-new class="w-full py-2 rounded-lg bg-green-700 text-white font-bold">Create login</button>
      <div>Delivery page: <a class="text-green-700 underline" href="delivery.html" target="_blank">delivery.html</a></div></div>` +
      boys.map((b) => `<div class="bg-white border rounded-xl p-3 flex justify-between gap-2"><span><b>${esc(b.name)}</b> ${esc(b.phone)}<br>Delivered: ${adminOrders.filter((o) => o.boy === b.id && o.status === 'Delivered').length}</span><button type="button" data-block="${esc(b.id)}" class="font-bold border rounded-lg px-2">${b.active ? 'Block' : 'Unblock'}</button></div>`).join('');
  };
  const load = async () => {
    try { boys = (await db.collection('delivery').get()).docs.map((d) => ({ id: d.id, ...d.data() })); } catch (e) { fail(e); }
    draw(); renderAdminOrders();
  };
  const hidePrev = switchAdminTab;
  switchAdminTab = (t) => { panel.classList.add('hidden'); hidePrev(t); };
  tab.onclick = () => { switchAdminTab('products'); $('adminProductsTab').classList.add('hidden'); panel.classList.remove('hidden'); load(); };
  $('tabSettingsBtn').parentElement.addEventListener('click', (e) => { if (e.target.textContent.includes('Analytics')) panel.classList.add('hidden'); });
  panel.onclick = async (e) => {
    const block = e.target.closest('[data-block]');
    if (block) { const b = boys.find((x) => x.id === block.dataset.block); await db.doc('delivery/' + b.id).update({ active: !b.active }).catch(fail); return load(); }
    if (!e.target.closest('[data-new]')) return;
    const name = $('dbName').value.trim(), phone = $('dbPhone').value.trim(), pass = $('dbPass').value;
    if (!name || !/^[6-9]\d{9}$/.test(phone) || pass.length < 8) return showToast('Name, mobile aur 8+ password bharein');
    const maker = firebase.apps.find((a) => a.name === 'maker') || firebase.initializeApp(FB, 'maker');
    try {
      await maker.auth().setPersistence(firebase.auth.Auth.Persistence.NONE);
      const { user } = await maker.auth().createUserWithEmailAndPassword(phone + '@delivery.transkonfresh.app', pass);
      await db.doc('delivery/' + user.uid).set({ name, phone, active: true });
      await maker.auth().signOut();
      showToast('Delivery login ban gaya'); load();
    } catch (err) { showToast('Error: ' + (err.code || err.message)); }
  };
  const drawList = renderAdminOrders;
  renderAdminOrders = () => {
    drawList();
    $('adminOrdersList').querySelectorAll('[data-act="delorder"]').forEach((del) => {
      const o = adminOrders.find((x) => x._id === del.dataset.id);
      if (o) del.parentElement.insertAdjacentHTML('beforebegin', `<select data-assign="${esc(o._id)}" class="w-full border rounded-lg p-1"><option value="">Assign delivery boy</option>${boys.filter((b) => b.active || b.id === o.boy).map((b) => `<option value="${esc(b.id)}" ${o.boy === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`);
    });
  };
  $('adminOrdersList').addEventListener('change', (e) => {
    const id = e.target.dataset.assign;
    if (!id) return;
    if (ordersLocked) { showToast('Unlock orders first'); return renderAdminOrders(); }
    db.collection('orders').doc(id).update({ boy: e.target.value }).catch(fail);
  });
  $('tabOrdersBtn').addEventListener('click', () => { if (!boys.length) load(); });

  // Customer: 6-digit delivery code
  const place = handlePlaceOrderClick;
  handlePlaceOrderClick = () => {
    const before = orders.length;
    place();
    const o = orders[0];
    if (orders.length <= before || !o?.ref) return;
    o.code = String(Math.floor(100000 + Math.random() * 900000));
    saveState(true);
    db.doc('otps/' + o.ref).set({ uid: auth.currentUser.uid, code: o.code }).catch(fail);
  };
  new MutationObserver(() => {
    $('cartItemsContainer').querySelectorAll('[onclick^="openOrderInvoicePdf"]').forEach((b) => {
      const o = orders.find((x) => b.getAttribute('onclick').includes(`'${x.id}'`));
      if (o?.code && o.status !== 'Delivered' && !b.parentElement.querySelector('[data-code]')) b.insertAdjacentHTML('beforebegin', `<div data-code class="font-bold text-orange-700">Delivery code: ${esc(o.code)} (sirf saman milne par batayein)</div>`);
    });
  }).observe($('cartItemsContainer'), { childList: true });

  // Analytics: extra boxes and clear button
  new MutationObserver(() => {
    if (!board.querySelector('[data-csv]') || board.querySelector('[data-extra]')) return;
    const since = new Date().setHours(0, 0, 0, 0) - (Number(board.dataset.days || 1) - 1) * 864e5;
    const list = adminOrders.filter((o) => o.createdAt >= since && o.status !== 'Unavailable');
    const sum = (rows) => Object.entries(rows.reduce((m, [k, v]) => { m[k] = (m[k] || 0) + v; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const count = (t) => report.filter((r) => r[1] === t).length;
    board.insertAdjacentHTML('beforeend', `<div data-extra class="space-y-3">` +
      box('Conversion', [['Visit → order %', count('visit') ? Math.round((100 * count('order')) / count('visit')) : 0], ['Checkout abandoned', Math.max(0, count('checkout_start') - count('order'))]]) +
      box('Top sold (quantity)', sum(list.flatMap((o) => [].concat(o.items).filter((i) => i && i.available !== false).map((i) => [i.name, Number(i.qty)])))) +
      box('Top customers (₹)', sum(list.map((o) => [o.customer?.name || 'Guest', Number(o.total)]))) +
      box('Busiest hours', sum(list.map((o) => [new Date(o.createdAt).getHours() + ':00', 1]))) +
      box('Delivery boys (delivered)', sum(list.filter((o) => o.status === 'Delivered').map((o) => [boys.find((b) => b.id === o.boy)?.name || 'Not assigned', 1]))) +
      `<button type="button" data-clear class="w-full py-2 rounded-lg bg-rose-600 text-white font-bold">Clear all analytics data</button></div>`);
  }).observe(board, { childList: true });
  board.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-clear]') || prompt('Analytics data hamesha ke liye delete hoga. CLEAR likhein') !== 'CLEAR') return;
    try {
      for (;;) {
        const docs = (await db.collection('events').limit(400).get()).docs;
        if (!docs.length) break;
        const batch = db.batch();
        docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      showToast('Analytics data clear ho gaya'); tabBtn.click();
    } catch (err) { fail(err); }
  });
})();


// ===== Tab colour, delivery overview, delivery proof, analytics charts =====
(() => {
  const bar = $('tabSettingsBtn').parentElement;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !/Products|All Orders|Settings|Delivery|Analytics|सेटिंग/.test(b.textContent)) return;
    bar.querySelectorAll('button').forEach((x) => { if (/Logout|लॉग/.test(x.textContent)) return; x.classList.toggle('bg-green-700', x === b); x.classList.toggle('text-white', x === b); x.classList.toggle('bg-slate-100', x !== b); });
  });
  const day = (t) => new Date(Number(t) || 0).toDateString();
  const money = (l) => l.reduce((s, o) => s + Number(o.total || 0), 0);
  const tile = (label, value, color) => `<div style="background:${color};color:#fff;border-radius:12px;padding:10px"><div style="font-size:20px;font-weight:900">${esc(value)}</div><div>${label}</div></div>`;
  const grid = (html) => `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${html}</div>`;
  const bars = (title, rows) => { const max = Math.max(1, ...rows.map((r) => r[1])); return `<div class="bg-white border rounded-xl p-3"><b>${title}</b>${rows.map(([k, v]) => `<div class="flex items-center gap-2 mt-1"><span style="width:84px">${esc(k)}</span><span style="height:12px;border-radius:6px;background:#16a34a;width:${(v / max) * 55}%"></span><b>${esc(v)}</b></div>`).join('')}</div>`; };
  const overview = () => {
    const name = $('dbName');
    if (!name || $('dStats')) return;
    const today = day(Date.now()), done = adminOrders.filter((o) => o.status === 'Delivered' && day(o.deliveredAt) === today);
    const timed = done.filter((o) => o.deliveredAt > o.createdAt);
    name.parentElement.insertAdjacentHTML('beforebegin', `<div id="dStats" class="space-y-2">${grid(
      tile('Not assigned', adminOrders.filter((o) => !o.boy && !['Delivered', 'Unavailable'].includes(o.status)).length, '#dc2626') +
      tile('Out for delivery', adminOrders.filter((o) => o.status === 'Out for delivery').length, '#ea580c') +
      tile('Delivered today', done.length, '#15803d') +
      tile('Collect from boys today', '₹' + money(done), '#1d4ed8') +
      tile('Avg order-to-door (min)', timed.length ? Math.round(timed.reduce((s, o) => s + (o.deliveredAt - o.createdAt), 0) / timed.length / 60000) : '-', '#7c3aed'))}</div>`);
  };
  new MutationObserver(overview).observe($('adminPanelView'), { childList: true, subtree: true });
  new MutationObserver(() => {
    if (!board.querySelector('[data-csv]') || board.querySelector('[data-charts]')) return;
    const good = adminOrders.filter((o) => o.status !== 'Unavailable');
    const days = [...Array(7)].map((_, i) => new Date(Date.now() - (6 - i) * 864e5));
    const on = (d) => good.filter((o) => day(o.createdAt) === d.toDateString());
    board.firstElementChild.insertAdjacentHTML('afterend', `<div data-charts class="space-y-2">${grid(
      tile("Today's sales", '₹' + money(on(days[6])), '#15803d') + tile("Yesterday's sales", '₹' + money(on(days[5])), '#475569'))}
      ${bars('Sales, last 7 days (₹)', days.map((d) => [d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }), money(on(d))]))}
      ${bars('Order pipeline', ['Pending', 'Approved', 'Out for delivery', 'Delivered', 'Unavailable'].map((s) => [s, adminOrders.filter((o) => o.status === s).length]))}</div>`);
  }).observe(board, { childList: true });
  const drawOrders3 = renderAdminOrders;
  renderAdminOrders = () => {
    drawOrders3();
    $('adminOrdersList').querySelectorAll('[data-act="delorder"]').forEach((del) => {
      const o = adminOrders.find((x) => x._id === del.dataset.id);
      if (String(o?.sign).startsWith('data:image/')) del.parentElement.insertAdjacentHTML('beforebegin', `<details><summary class="font-bold text-green-700">✍ Delivery proof</summary>Received by: ${esc(o.receivedBy)}<br>${esc(new Date(Number(o.deliveredAt)).toLocaleString())}<img src="${esc(o.sign)}" alt="signature" class="border rounded-lg w-full"></details>`);
    });
  };
})();

// ===== Delivery partner signature, registered by the admin =====
(() => {
  let signs = {};
  const load = async () => { try { (await db.collection('delivery').get()).docs.forEach((d) => { signs[d.id] = d.data().sign || ''; }); } catch (e) { fail(e); } };
  const good = (s) => String(s).startsWith('data:image/');
  const register = (id) => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff;padding:16px';
    box.innerHTML = '<b>Delivery partner signs here, in front of the admin</b><canvas width="600" height="300" style="width:100%;border:2px dashed #15803d;border-radius:12px;touch-action:none;margin:10px 0"></canvas><button type="button" data-s="save" class="w-full py-3 rounded-lg bg-green-700 text-white font-bold">Save signature</button><button type="button" data-s="x" class="w-full py-3">Cancel</button>';
    document.body.appendChild(box);
    const pad = box.querySelector('canvas'), pen = pad.getContext('2d');
    let signed = false;
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, 600, 300);
    const point = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 300 / r.height]; };
    pad.onpointerdown = (e) => { pad.setPointerCapture(e.pointerId); pen.beginPath(); pen.moveTo(...point(e)); };
    pad.onpointermove = (e) => { if (!e.buttons) return; pen.lineWidth = 4; pen.lineCap = 'round'; pen.strokeStyle = '#111'; pen.lineTo(...point(e)); pen.stroke(); signed = true; };
    box.onclick = async (e) => {
      const act = e.target.dataset.s;
      if (!act) return;
      if (act === 'save') {
        if (!signed) return showToast('Signature karein');
        try { const sign = pad.toDataURL('image/jpeg', 0.5); await db.doc('delivery/' + id).update({ sign }); signs[id] = sign; showToast('Signature saved'); } catch (err) { return fail(err); }
      }
      box.remove(); decorate();
    };
  };
  const decorate = () => {
    $('adminPanelView').querySelectorAll('[data-block]').forEach((b) => {
      const card = b.parentElement, id = b.dataset.block;
      card.style.flexWrap = 'wrap';
      card.querySelector('[data-reg]')?.remove();
      card.insertAdjacentHTML('beforeend', `<div data-reg class="w-full">${good(signs[id]) ? `<img src="${esc(signs[id])}" alt="registered signature" style="height:60px;border:1px solid #ddd">` : '<b class="text-rose-600">Signature not registered</b>'} <button type="button" data-sign="${esc(id)}" class="font-bold text-green-700">✍ Register signature</button></div>`);
    });
  };
  new MutationObserver(() => { if ($('adminPanelView').querySelector('[data-block]') && !$('adminPanelView').querySelector('[data-reg]')) load().then(decorate); }).observe($('adminPanelView'), { childList: true, subtree: true });
  $('adminPanelView').addEventListener('click', (e) => { const b = e.target.closest('[data-sign]'); if (b) register(b.dataset.sign); }, true);
  const draw = renderAdminOrders;
  renderAdminOrders = () => {
    draw();
    $('adminOrdersList').querySelectorAll('details').forEach((d) => {
      const id = d.parentElement.querySelector('[data-act="delorder"]')?.dataset.id;
      const o = adminOrders.find((x) => x._id === id);
      if (!o) return;
      d.innerHTML = `<summary class="font-bold text-green-700">✍ Delivery proof (OTP + partner sign)</summary>${esc(new Date(Number(o.deliveredAt)).toLocaleString())}<div>Signed at delivery:</div><img src="${esc(o.sign)}" class="border rounded-lg w-full"><div>Registered with admin:</div>${good(signs[o.boy]) ? `<img src="${esc(signs[o.boy])}" class="border rounded-lg w-full">` : 'Not loaded or not registered'}`;
    });
  };
  $('tabOrdersBtn').addEventListener('click', () => load().then(renderAdminOrders));
})();

// ===== Customer orders come from the database, so updates or cleared data do not lose them =====
(() => {
  let stop = null;
  auth.onAuthStateChanged(async (u) => {
    if (stop) { stop(); stop = null; }
    if (!u || (await u.getIdTokenResult()).signInProvider !== 'google.com') return;
    stop = db.collection('orders').where('uid', '==', u.uid).onSnapshot((q) => {
      const old = new Map(orders.filter((o) => o.ref).map((o) => [o.ref, o]));
      const mine = q.docs.map((d) => ({ ...d.data(), ref: d.id, code: old.get(d.id)?.code }));
      orders = [...mine, ...orders.filter((o) => !o.uid && !mine.some((m) => m.id === o.id))].sort((a, b) => b.createdAt - a.createdAt);
      saveState(true);
      mine.filter((o) => !o.code && o.status !== 'Delivered').forEach(async (o) => {
        try { o.code = (await db.doc('otps/' + o.ref).get()).data()?.code; saveState(true); } catch (_) {}
      });
      if ($('cartModalTitle').textContent === 'My Orders') openCartModal('orders');
    }, (e) => console.error(e));
  });
  const out = logoutUser;
  logoutUser = () => { out(); orders = orders.filter((o) => !o.uid); saveState(true); };
})();
