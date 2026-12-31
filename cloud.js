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
  if (orders.length > before) db.collection('orders').doc().set(orders[0]).catch(fail);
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
    `<div class="bg-white border rounded-xl p-3 text-xs space-y-1"><div class="flex justify-between font-extrabold"><span>#${esc(o.id)}</span><span>₹${Number(o.total)}</span></div><div>${esc(o.customer?.name)} • ${esc(o.customer?.phone)}<br>${esc(o.customer?.address)}</div><div>${[].concat(o.items).map((i) => `${esc(i?.name)} × ${esc(i?.qty)}`).join(', ')}</div><div class="flex gap-1 items-center">${btn('Approve', 'Approved', o._id)}${btn('Delivered', 'Delivered', o._id)}${btn('Delete', 'delorder', o._id, 'text-rose-600')}<span>${esc(o.status)}</span></div></div>`).join('') || 'No orders';
};

$('adminPanelView').addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const { act, id } = el.dataset, ref = () => db.collection('orders').doc(id);
  if (act === 'Approved' || act === 'Delivered') return ref().update({ status: act }).catch(fail);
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
