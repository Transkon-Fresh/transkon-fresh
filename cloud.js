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
  adminLoggedIn = !!user && (await db.doc('admins/' + user.uid).get().then((d) => d.exists).catch(() => false));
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
      Object.assign(mine, { status, items, total });
      saveState(true);
      showToast(`Order ${mine.id}: ${mine.status}`);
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
    ${row('orders', '📦 My Orders')}${row('wish', '♥ Wishlist')}${row('edit', '👤 Edit profile')}${row('loc', '📍 Delivery location')}${row('lang', 'अ Change language')}${row('help', '💬 Help on WhatsApp')}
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
auth.onAuthStateChanged((u) => { if (u?.providerData?.some((p) => p.providerId === 'password') && stale()) auth.signOut(); });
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
