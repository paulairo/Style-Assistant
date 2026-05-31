const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = 3000;
const ROOT = __dirname;
const DB_PATH = path.join(ROOT, 'data', 'shop.db');
const PAGES = path.join(ROOT, 'pages');
const PUBLIC = path.join(ROOT, 'public');

function db() { return new DatabaseSync(DB_PATH); }
function esc(v='') { return String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;'); }
function price(v) { return Number(v || 0).toFixed(2); }
function stars(r) { const f = Math.round(Number(r || 0)); return '★'.repeat(f) + '☆'.repeat(Math.max(0, 5 - f)); }
function loadPage(file) { return fs.readFileSync(path.join(PAGES, file), 'utf8'); }
function send(res, html, status=200) { res.statusCode = status; res.setHeader('Content-Type', 'text/html'); res.end(html); }
function sendJSON(res, obj, status=200) { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); }
function redirect(res, loc) { res.statusCode = 302; res.setHeader('Location', loc); res.end(); }

function parseBody(req, cb) {
  let data = '';
  req.on('data', c => data += c);
  req.on('end', () => {
    const obj = {};
    for (const [k, v] of new URLSearchParams(data)) obj[k] = v;
    cb(obj);
  });
}

function parseJSON(req, cb) {
  let data = '';
  req.on('data', c => data += c);
  req.on('end', () => {
    try { cb(JSON.parse(data)); }
    catch (e) { cb({}); }
  });
}

function getSession(req, res) {
  const cookies = req.headers.cookie || '';
  const match = cookies.match(/session_id=([^;]+)/);
  if (match) return match[1];
  const id = crypto.randomBytes(16).toString('hex');
  res.setHeader('Set-Cookie', `session_id=${id}; Path=/; HttpOnly`);
  return id;
}

function ensureCart(sessionId) {
  const conn = db();
  let cart = conn.prepare('SELECT * FROM carts WHERE session_id=?').get(sessionId);
  if (!cart) {
    conn.prepare('INSERT INTO carts (session_id) VALUES (?)').run(sessionId);
    cart = conn.prepare('SELECT * FROM carts WHERE session_id=?').get(sessionId);
  }
  conn.close();
  return cart.id;
}

function cartCount(cartId) {
  const conn = db();
  const r = conn.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM cart_items WHERE cart_id=?').get(cartId);
  conn.close();
  return r.n;
}

function cartTotals(cartId) {
  const conn = db();
  const items = conn.prepare(`
    SELECT ci.id, ci.quantity, p.id AS product_id, p.name, p.price, p.image_emoji
    FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    WHERE ci.cart_id=?
    ORDER BY ci.id DESC
  `).all(cartId);
  conn.close();
  const subtotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const shipping = subtotal > 75 ? 0 : (items.length ? 9.95 : 0);
  return { items, subtotal, shipping, total: subtotal + shipping };
}

function injectBase(html, cartCountVal) {
  return html.replace(/\{\{CART_COUNT\}\}/g, String(cartCountVal));
}

function productCard(p) {
  return `
  <div class="col">
    <div class="product-card">
      <div class="prod-img">${esc(p.image_emoji || '🛍️')}</div>
      <div class="card-body">
        <div class="card-title">${esc(p.name)}</div>
        <div class="text-muted">${esc(p.category_name)} · ${esc(p.gender_tags || 'unisex')} · ${esc(p.role_tags || 'item')}</div>
        <div class="stars">${stars(p.rating)}</div>
        <div class="price-current">$${price(p.price)}</div>
        <form method="post" action="/cart/add">
          <input type="hidden" name="product_id" value="${p.id}">
          <input type="hidden" name="quantity" value="1">
          <button class="btn-primary-custom w-100">Add to Cart</button>
        </form>
      </div>
    </div>
  </div>`;
}

function matchGender(p, gender) {
  const pg = (p.gender_tags || 'unisex').toLowerCase();
  if (!gender || gender === 'all') return true;
  return pg === 'unisex' || pg === gender;
}

function matchSize(p, size) {
  if (!size || size === 'ONE') return true;
  return (p.sizes_available || '')
    .split(',')
    .map(x => x.trim().toUpperCase())
    .includes(size.toUpperCase()) || (p.sizes_available || '').includes('ONE');
}

function score(p, occasion, style, gender) {
  const tags = (p.style_tags || '').toLowerCase().split(',').map(x => x.trim());
  let s = 0;
  if (tags.includes(String(occasion || '').toLowerCase())) s += 4;
  if (tags.includes(String(style || '').toLowerCase())) s += 3;
  if (matchGender(p, gender)) s += 1;
  s += Number(p.rating || 0);
  return s;
}

function pickVariant(pool, role, budgetLeft, occasion, style, gender, excludeIds = []) {
  const candidates = pool
    .filter(p => p.role_tags === role && p.price <= budgetLeft && !excludeIds.includes(p.id))
    .sort((a, b) => score(b, occasion, style, gender) - score(a, occasion, style, gender) || Number(b.rating) - Number(a.rating));

  if (!candidates.length) return null;

  const topBand = candidates.slice(0, Math.min(8, candidates.length));
  return topBand[Math.floor(Math.random() * topBand.length)];
}

function buildLook(body) {
  const { gender, occasion, budget, style, size, excludeIds = [] } = body;
  const maxBudget = parseFloat(budget) || 9999;

  const conn = db();
  const all = conn.prepare(`
    SELECT p.*, c.name AS category_name
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.is_active = 1 AND p.stock > 0
    ORDER BY p.rating DESC
  `).all();
  conn.close();

  const pool = all.filter(p => matchGender(p, gender) && matchSize(p, size));
  let budgetLeft = maxBudget;
  const chosen = [];
  let roles = ['top', 'bottom', 'shoes', 'accessory'];

  if (gender === 'women' && ['party', 'date', 'formal', 'beach'].includes(String(occasion || ''))) {
    roles = ['dress', 'shoes', 'accessory'];
  }

  for (const role of roles) {
    const item = pickVariant(
      pool.filter(p => !chosen.find(c => c.id === p.id)),
      role,
      budgetLeft,
      occasion,
      style,
      gender,
      excludeIds
    );

    if (item) {
      chosen.push(item);
      budgetLeft -= item.price;
    }
  }

  const extras = pool
    .filter(p => !chosen.find(c => c.id === p.id) && !excludeIds.includes(p.id))
    .sort((a, b) => score(b, occasion, style, gender) - score(a, occasion, style, gender));

  for (const e of extras) {
    if (chosen.length >= 4) break;
    if (e.price <= budgetLeft || maxBudget > 500) {
      chosen.push(e);
      budgetLeft -= Math.min(budgetLeft, e.price);
    }
  }

  const total = chosen.reduce((s, p) => s + Number(p.price), 0);
  const genderLabel = gender === 'all' ? 'men and women' : (gender || 'all shoppers');

  return {
    title: `Styled ${occasion || ''} ${style || ''} look for ${genderLabel}`.replace(/\s+/g, ' ').trim(),
    subtitle: 'Alternative look generated from top matching items, excluding the previous outfit when possible.',
    total,
    products: chosen.slice(0, 4)
  };
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = parsed.pathname;
  const sessionId = getSession(req, res);
  const cartId = ensureCart(sessionId);
  const count = cartCount(cartId);

  if (req.method === 'GET' && (pathname.endsWith('.css') || pathname.endsWith('.js'))) {
    const file = path.join(PUBLIC, path.basename(pathname));
    if (fs.existsSync(file)) {
      res.statusCode = 200;
      res.setHeader('Content-Type', pathname.endsWith('.css') ? 'text/css' : 'application/javascript');
      return res.end(fs.readFileSync(file));
    }
  }

  if (req.method === 'POST' && pathname === '/api/style-assistant') {
    return parseJSON(req, body => sendJSON(res, buildLook(body)));
  }

  if (req.method === 'POST' && pathname === '/cart/add') {
    return parseBody(req, body => {
      const conn = db();
      const product = conn.prepare('SELECT * FROM products WHERE id=? AND is_active=1').get(parseInt(body.product_id));
      if (!product) {
        conn.close();
        return redirect(res, '/cart');
      }

      const existing = conn.prepare('SELECT * FROM cart_items WHERE cart_id=? AND product_id=?').get(cartId, product.id);
      if (existing) {
        conn.prepare('UPDATE cart_items SET quantity=quantity+? WHERE id=?').run(parseInt(body.quantity) || 1, existing.id);
      } else {
        conn.prepare('INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?,?,?)').run(cartId, product.id, parseInt(body.quantity) || 1);
      }

      const newCount = conn.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM cart_items WHERE cart_id=?').get(cartId).n;
      conn.close();

      if ((req.headers.accept || '').includes('application/json')) {
        return sendJSON(res, { success: true, cart_count: newCount });
      }
      return redirect(res, '/cart');
    });
  }

  if (req.method === 'GET' && pathname === '/') {
    const conn = db();
    const featured = conn.prepare(`
      SELECT p.*, c.name AS category_name
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE p.is_active = 1
      ORDER BY p.rating DESC
      LIMIT 12
    `).all();
    conn.close();

    let html = injectBase(loadPage('index.html'), count)
      .replace('{{FEATURED_CARDS}}', featured.map(productCard).join(''));
    return send(res, html);
  }

  if (req.method === 'GET' && pathname === '/shop') {
    const q = (parsed.searchParams.get('q') || '').trim();
    const conn = db();
    let where = 'p.is_active=1';
    const params = [];

    if (q) {
      where += ' AND (p.name LIKE ? OR p.description LIKE ? OR p.style_tags LIKE ? OR p.gender_tags LIKE ? OR p.role_tags LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }

    const total = conn.prepare(`
      SELECT COUNT(*) AS n
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE ${where}
    `).get(...params).n;

    const products = conn.prepare(`
      SELECT p.*, c.name AS category_name
      FROM products p
      JOIN categories c ON c.id = p.category_id
      WHERE ${where}
      ORDER BY p.rating DESC, p.id DESC
      LIMIT 60
    `).all(...params);
    conn.close();

    const cards = products.length ? products.map(productCard).join('') : '<div class="empty-box">No products found.</div>';
    let html = injectBase(loadPage('shop.html'), count)
      .replace('{{SEARCH_Q}}', esc(q))
      .replace('{{PRODUCT_COUNT}}', String(products.length))
      .replace('{{PRODUCT_TOTAL}}', String(total))
      .replace('{{PRODUCT_CARDS}}', cards);
    return send(res, html);
  }

  if (req.method === 'GET' && pathname === '/cart') {
    const { items, subtotal, shipping, total } = cartTotals(cartId);
    const itemsHtml = items.length
      ? '<table><thead><tr><th>Product</th><th>Price</th><th>Qty</th><th>Total</th></tr></thead><tbody>' +
        items.map(i => `<tr><td>${esc(i.image_emoji || '🛍️')} ${esc(i.name)}</td><td>$${price(i.price)}</td><td>${i.quantity}</td><td>$${price(i.price * i.quantity)}</td></tr>`).join('') +
        '</tbody></table>'
      : '<div class="empty-box">Your cart is empty.</div>';

    let html = injectBase(loadPage('cart.html'), count)
      .replace('{{CART_ITEMS_HTML}}', itemsHtml)
      .replace('{{SUBTOTAL}}', price(subtotal))
      .replace('{{SHIPPING_LABEL}}', shipping === 0 ? (items.length ? 'FREE' : '$0.00') : `$${price(shipping)}`)
      .replace('{{TOTAL}}', price(total));
    return send(res, html);
  }

  res.statusCode = 404;
  res.end('404 Not Found');
});

server.listen(PORT, () => console.log(`\n✅ RealStyle Shop running at http://localhost:${PORT}\n`));
