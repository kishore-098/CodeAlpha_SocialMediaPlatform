const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const db = new DatabaseSync(path.join(dataDir, 'social.db'));
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, originalHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      avatar_color TEXT NOT NULL DEFAULT '#4f46e5',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      tag TEXT,
      banner_theme TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS likes (
      user_id INTEGER NOT NULL,
      post_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, post_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id INTEGER NOT NULL,
      following_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (follower_id, following_id),
      CHECK (follower_id != following_id),
      FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (username, display_name, email, password_hash, bio, location, website, avatar_color)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const demoPass = hashPassword('Demo@1234');
    const maya = insertUser.run(
      'maya', 'Maya Nair', 'maya@pulsefeed.demo', demoPass,
      'Full-stack developer building clean web apps & sharing daily engineering notes.',
      'Bengaluru, IN', 'https://github.com/maya-dev', '#4f46e5'
    ).lastInsertRowid;

    const rohan = insertUser.run(
      'rohan', 'Rohan Verma', 'rohan@pulsefeed.demo', demoPass,
      'UI designer obsessed with typography, spacing systems, and crisp micro-interactions.',
      'Mumbai, IN', 'https://rohan.design', '#0ea5e9'
    ).lastInsertRowid;

    const elena = insertUser.run(
      'elena', 'Elena Torres', 'elena@pulsefeed.demo', demoPass,
      'Backend engineer writing about APIs, SQLite internals, and distributed systems.',
      'Austin, TX', 'https://elenatorres.dev', '#059669'
    ).lastInsertRowid;

    const marcus = insertUser.run(
      'marcus', 'Marcus Chen', 'marcus@pulsefeed.demo', demoPass,
      'Open-source contributor & CS grad documenting full-stack projects and tutorials.',
      'Singapore', 'https://marcuschen.io', '#e11d48'
    ).lastInsertRowid;

    // Seed follows
    const insertFollow = db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)');
    insertFollow.run(maya, rohan);
    insertFollow.run(maya, elena);
    insertFollow.run(rohan, maya);
    insertFollow.run(elena, maya);
    insertFollow.run(marcus, maya);
    insertFollow.run(marcus, elena);
    insertFollow.run(rohan, elena);

    // Seed posts
    const insertPost = db.prepare(`
      INSERT INTO posts (user_id, content, tag, banner_theme, created_at)
      VALUES (?, ?, ?, ?, datetime('now', ?))
    `);
    const p1 = insertPost.run(
      maya,
      'Just wrapped up my full-stack build with Express.js and built-in SQLite! Zero native compilation issues and blazing fast local queries. #webdev #nodejs',
      'Engineering', 'indigo', '-6 hours'
    ).lastInsertRowid;
    const p2 = insertPost.run(
      rohan,
      'Quick UI tip: give your cards generous breathing room (20px+ padding), keep shadows ultra-subtle, and limit each screen to one primary accent color. #design #css',
      'Design', 'sky', '-4 hours'
    ).lastInsertRowid;
    const p3 = insertPost.run(
      elena,
      'Parameterized SQL queries + salted scrypt password hashing + strict ownership checks should be default day-one habits on every backend project. #security #backend',
      'Backend', 'emerald', '-2 hours'
    ).lastInsertRowid;
    const p4 = insertPost.run(
      marcus,
      'What small project taught you the most about full-stack architecture? For me it was building a mini social feed with real likes, follows, and nested comments! #codealpha',
      'Discussion', null, '-55 minutes'
    ).lastInsertRowid;
    const p5 = insertPost.run(
      maya,
      'Weekend reading list: HTTP caching headers, accessible modal dialogs, and database indexing basics. Drop your favorite engineering blogs below! #learning',
      'Community', null, '-20 minutes'
    ).lastInsertRowid;

    // Seed likes
    const insertLike = db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?, ?)');
    insertLike.run(rohan, p1);
    insertLike.run(elena, p1);
    insertLike.run(marcus, p1);
    insertLike.run(maya, p2);
    insertLike.run(marcus, p2);
    insertLike.run(maya, p3);
    insertLike.run(rohan, p3);
    insertLike.run(elena, p4);
    insertLike.run(rohan, p5);

    // Seed comments
    const insertComment = db.prepare(
      "INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, datetime('now', ?))"
    );
    insertComment.run(p1, elena, 'Built-in SQLite in modern Node is such a clean developer experience!', '-5 hours');
    insertComment.run(p1, rohan, 'Love how snappy the REST endpoints feel when paired with WAL mode.', '-4 hours');
    insertComment.run(p2, maya, 'Subtle borders instead of heavy shadows changed my UI game instantly.', '-3 hours');
    insertComment.run(p3, marcus, 'Huge +1 on scrypt with timingSafeEqual for password verification.', '-90 minutes');
    insertComment.run(p4, maya, 'Agreed! Handling follow graphs and comment counts is great SQL practice.', '-40 minutes');
  }
}

initDatabase();

module.exports = {
  db,
  hashPassword,
  verifyPassword
};
