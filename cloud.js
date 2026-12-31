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
    `<div class="bg-white border rounded-xl p-3 text-xs space-y-1"><div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div><div>${new Date(o.createdAt).toLocaleString()} • <b>${esc(o.status)}</b></div><div>${o.items.map((i) => `${esc(i.name)} × ${Number(i.qty)}`).join(', ')}</div><button type="button" onclick="openOrderInvoicePdf('${esc(o.id)}')" class="w-full py-2 rounded-lg bg-green-700 text-white font-bold">📄 Invoice PDF</button></div>`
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
      if (!mine || !d.exists || mine.status === d.data().status) return;
      mine.status = d.data().status;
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
