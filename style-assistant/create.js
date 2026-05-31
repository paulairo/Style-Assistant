const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
fs.mkdirSync('data', { recursive: true });
const db = new DatabaseSync(path.join('data', 'shop.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  price REAL NOT NULL,
  rating REAL NOT NULL DEFAULT 4.0,
  badge TEXT,
  image_emoji TEXT,
  stock INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  style_tags TEXT NOT NULL DEFAULT 'casual,classic',
  gender_tags TEXT NOT NULL DEFAULT 'unisex',
  sizes_available TEXT NOT NULL DEFAULT 'XS,S,M,L,XL',
  role_tags TEXT NOT NULL DEFAULT 'top',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE TABLE IF NOT EXISTS carts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS cart_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cart_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (cart_id) REFERENCES carts(id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
for (const sql of [
  `ALTER TABLE products ADD COLUMN style_tags TEXT NOT NULL DEFAULT 'casual,classic'`,
  `ALTER TABLE products ADD COLUMN gender_tags TEXT NOT NULL DEFAULT 'unisex'`,
  `ALTER TABLE products ADD COLUMN sizes_available TEXT NOT NULL DEFAULT 'XS,S,M,L,XL'`,
  `ALTER TABLE products ADD COLUMN role_tags TEXT NOT NULL DEFAULT 'top'`
]) { try { db.exec(sql); } catch (e) {} }
console.log('Database schema created at data/shop.db');
