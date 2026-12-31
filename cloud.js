/**
 * Transkon Fresh — Cloud / Edge Sync Worker (cloud.js)
 * Compatible with Cloudflare Workers (ES Module)
 *
 * Operational Locks:
 * - Official WhatsApp order/support number is hardcoded to 919341378100 (non-editable).
 * - CORS supports Google Sites / embedded iframes cleanly.
 *
 * Expected KV Binding (optional, in wrangler.toml):
 *   TF_KV  (Namespace for products, orders, settings)
 */

const LOCKED_WHATSAPP_NUMBER = '919341378100';
const ADMIN_PASSCODE = 'Transkon@2026';

const DEFAULT_SETTINGS = {
  storeName: 'Transkon Fresh',
  tagline: 'Fresh Choices for a Healthy Lifestyle! • 60+ Daily Essentials • Direct WhatsApp Order',
  whatsapp: LOCKED_WHATSAPP_NUMBER,
  whatsappLocked: true,
  deliveryFee: 25,
  apkUrl: 'https://appdropper.in/transkon-fresh',
  themeColor: '#15803d',
  address: 'Ramesh Chowk, Deo, Aurangabad, Bihar — 824202'
};

function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function jsonResponse(data, status = 200, origin = '*') {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(origin)
  });
}

function isAuthorized(request, env) {
  const key = request.headers.get('X-Admin-Key') || '';
  const expected = (env && env.ADMIN_KEY) || ADMIN_PASSCODE;
  return key.length > 0 && key === expected;
}

async function kvGetJson(env, key, fallback) {
  if (!env || !env.TF_KV) return fallback;
  try {
    const raw = await env.TF_KV.get(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

async function kvPutJson(env, key, value) {
  if (!env || !env.TF_KV) return false;
  await env.TF_KV.put(key, JSON.stringify(value));
  return true;
}

function buildWhatsAppOrderUrl(order) {
  const customer = order.customer || {};
  const items = Array.isArray(order.items) ? order.items : [];
  const lines = items
    .filter((i) => i.available !== false)
    .map((i) => `• ${i.name} (${i.unit || 'unit'} x ${i.qty}) = ₹${Number(i.price || 0) * Number(i.qty || 1)}`)
    .join('\n');

  const text = [
    `*Transkon Fresh Order: ${order.id}*`,
    `Name: ${customer.name || ''}`,
    `Phone: ${customer.phone || ''}`,
    `Address: ${customer.address || ''}`,
    order.slot ? `Slot: ${order.slot}` : '',
    '',
    lines,
    `Delivery Fee: ₹${Number(order.fee || 0)}`,
    `*Total: ₹${Number(order.total || 0)}*`
  ]
    .filter(Boolean)
    .join('\n');

  return `https://wa.me/${LOCKED_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // Health check
      if (path === '/api/health' && request.method === 'GET') {
        return jsonResponse({
          ok: true,
          service: 'Transkon Fresh Cloud API',
          whatsappLocked: LOCKED_WHATSAPP_NUMBER,
          kvConnected: Boolean(env && env.TF_KV),
          timestamp: new Date().toISOString()
        }, 200, origin);
      }

      // Public settings (WhatsApp always locked to 919341378100)
      if (path === '/api/settings' && request.method === 'GET') {
        const stored = await kvGetJson(env, 'tf_settings', {});
        const settings = Object.assign({}, DEFAULT_SETTINGS, stored, {
          whatsapp: LOCKED_WHATSAPP_NUMBER,
          whatsappLocked: true
        });
        return jsonResponse({ ok: true, settings }, 200, origin);
      }

      // Update settings (Admin only; WhatsApp cannot be changed)
      if (path === '/api/settings' && request.method === 'PUT') {
        if (!isAuthorized(request, env)) {
          return jsonResponse({ ok: false, error: 'Unauthorized' }, 401, origin);
        }
        const body = await request.json().catch(() => ({}));
        const stored = await kvGetJson(env, 'tf_settings', {});
        const nextSettings = Object.assign({}, DEFAULT_SETTINGS, stored, {
          storeName: String(body.storeName || stored.storeName || DEFAULT_SETTINGS.storeName).trim(),
          tagline: String(body.tagline || stored.tagline || DEFAULT_SETTINGS.tagline).trim(),
          deliveryFee: Number.isFinite(Number(body.deliveryFee)) ? Number(body.deliveryFee) : DEFAULT_SETTINGS.deliveryFee,
          apkUrl: String(body.apkUrl || stored.apkUrl || DEFAULT_SETTINGS.apkUrl).trim(),
          themeColor: String(body.themeColor || stored.themeColor || DEFAULT_SETTINGS.themeColor).trim(),
          address: String(body.address || stored.address || DEFAULT_SETTINGS.address).trim(),
          whatsapp: LOCKED_WHATSAPP_NUMBER,
          whatsappLocked: true
        });
        await kvPutJson(env, 'tf_settings', nextSettings);
        return jsonResponse({ ok: true, settings: nextSettings }, 200, origin);
      }

      // Catalog GET / PUT
      if (path === '/api/products' && request.method === 'GET') {
        const products = await kvGetJson(env, 'tf_products', []);
        return jsonResponse({ ok: true, products }, 200, origin);
      }

      if (path === '/api/products' && request.method === 'PUT') {
        if (!isAuthorized(request, env)) {
          return jsonResponse({ ok: false, error: 'Unauthorized' }, 401, origin);
        }
        const body = await request.json().catch(() => ({}));
        const products = Array.isArray(body.products) ? body.products : [];
        await kvPutJson(env, 'tf_products', products);
        return jsonResponse({ ok: true, count: products.length }, 200, origin);
      }

      // Orders GET (Admin) / POST (Customer)
      if (path === '/api/orders' && request.method === 'GET') {
        if (!isAuthorized(request, env)) {
          return jsonResponse({ ok: false, error: 'Unauthorized' }, 401, origin);
        }
        const orders = await kvGetJson(env, 'tf_orders', []);
        return jsonResponse({ ok: true, orders }, 200, origin);
      }

      if (path === '/api/orders' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const customer = body.customer || {};
        const items = Array.isArray(body.items) ? body.items : [];

        if (!customer.name || !customer.phone || !customer.address || !items.length) {
          return jsonResponse({
            ok: false,
            error: 'Missing required order fields (name, phone, address, items)'
          }, 400, origin);
        }

        const settings = Object.assign({}, DEFAULT_SETTINGS, await kvGetJson(env, 'tf_settings', {}));
        const fee = Number(body.fee ?? settings.deliveryFee ?? 25);
        const subtotal = items.reduce((sum, i) => sum + Number(i.price || 0) * Number(i.qty || 1), 0);
        const total = subtotal + fee;

        const order = {
          id: body.id || ('TK' + String(Math.floor(100000 + Math.random() * 900000))),
          createdAt: Date.now(),
          status: 'Pending',
          slot: body.slot || 'Morning (7 AM - 10 AM)',
          customer: {
            name: String(customer.name).trim(),
            phone: String(customer.phone).trim(),
            address: String(customer.address).trim()
          },
          items: items.map((i) => ({
            id: i.id || '',
            name: String(i.name || ''),
            unit: String(i.unit || ''),
            price: Number(i.price || 0),
            qty: Number(i.qty || 1),
            available: i.available !== false
          })),
          fee,
          total,
          whatsappTarget: LOCKED_WHATSAPP_NUMBER
        };

        const orders = await kvGetJson(env, 'tf_orders', []);
        orders.unshift(order);
        await kvPutJson(env, 'tf_orders', orders);

        return jsonResponse({
          ok: true,
          order,
          whatsappUrl: buildWhatsAppOrderUrl(order)
        }, 201, origin);
      }

      // Update order status / item availability (Admin)
      if (path.startsWith('/api/orders/') && request.method === 'PUT') {
        if (!isAuthorized(request, env)) {
          return jsonResponse({ ok: false, error: 'Unauthorized' }, 401, origin);
        }
        const orderId = decodeURIComponent(path.replace('/api/orders/', ''));
        const body = await request.json().catch(() => ({}));
        const orders = await kvGetJson(env, 'tf_orders', []);
        const idx = orders.findIndex((o) => o.id === orderId);
        if (idx === -1) {
          return jsonResponse({ ok: false, error: 'Order not found' }, 404, origin);
        }

        if (body.status) orders[idx].status = String(body.status);
        if (Array.isArray(body.items)) {
          orders[idx].items = body.items;
          const sub = body.items.reduce((s, i) => s + (i.available !== false ? Number(i.price || 0) * Number(i.qty || 1) : 0), 0);
          orders[idx].total = sub + Number(orders[idx].fee || 0);
        }

        await kvPutJson(env, 'tf_orders', orders);
        return jsonResponse({
          ok: true,
          order: orders[idx],
          whatsappUrl: buildWhatsAppOrderUrl(orders[idx])
        }, 200, origin);
      }

      return jsonResponse({
        ok: false,
        error: 'Route not found',
        endpoints: [
          'GET /api/health',
          'GET|PUT /api/settings',
          'GET|PUT /api/products',
          'GET|POST /api/orders',
          'PUT /api/orders/:id'
        ]
      }, 404, origin);
    } catch (err) {
      return jsonResponse({
        ok: false,
        error: err && err.message ? err.message : 'Internal server error'
      }, 500, origin);
    }
  }
};
