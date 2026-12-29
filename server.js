const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { db, hashPassword, verifyPassword } = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3002;
const SESSION_TTL_DAYS = 7;
const AVATAR_COLORS = ['#4f46e5', '#0ea5e9', '#059669', '#e11d48', '#d97706', '#7c3aed', '#0d9488'];

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return cookies;
}

function getToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return parseCookies(req.headers.cookie).pulsefeed_token || null;
}

function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  res.setHeader(
    'Set-Cookie',
    `pulsefeed_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_DAYS * 86400}`
  );
  return token;
}

function clearSession(token, res) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.setHeader('Set-Cookie', 'pulsefeed_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function sanitizeUser(row, viewerId = null) {
  if (!row) return null;
  const followersCount = db.prepare('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?').get(row.id).c;
  const followingCount = db.prepare('SELECT COUNT(*) AS c FROM follows WHERE follower_id = ?').get(row.id).c;
  const postsCount = db.prepare('SELECT COUNT(*) AS c FROM posts WHERE user_id = ?').get(row.id).c;
  const isFollowing = viewerId && viewerId !== row.id
    ? Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, row.id))
    : false;

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    bio: row.bio || '',
    location: row.location || '',
    website: row.website || '',
    avatarColor: row.avatar_color || '#4f46e5',
    createdAt: row.created_at,
    followersCount,
    followingCount,
    postsCount,
    isFollowing
  };
}

function formatPost(row, viewerId = null) {
  const likesCount = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(row.id).c;
  const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM comments WHERE post_id = ?').get(row.id).c;
  const likedByMe = viewerId
    ? Boolean(db.prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?').get(viewerId, row.id))
    : false;
  const isFollowingAuthor = viewerId && viewerId !== row.user_id
    ? Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(viewerId, row.user_id))
    : false;

  return {
    id: row.id,
    content: row.content,
    tag: row.tag,
    bannerTheme: row.banner_theme,
    createdAt: row.created_at,
    likesCount,
    commentsCount,
    likedByMe,
    isOwner: viewerId === row.user_id,
    author: {
      id: row.user_id,
      username: row.username,
      displayName: row.display_name,
      avatarColor: row.avatar_color,
      isFollowing: isFollowingAuthor
    }
  };
}

function attachUser(req, _res, next) {
  const token = getToken(req);
  if (!token) return next();
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (row && new Date(row.expires_at) > new Date()) {
    req.userRow = row;
    req.user = sanitizeUser(row, row.id);
    req.sessionToken = token;
  } else if (row) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  next();
}

app.use(attachUser);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'PulseFeed Social Media Platform' });
});

// --- Auth ---
app.post('/api/auth/register', (req, res) => {
  const displayName = String(req.body.displayName || '').trim();
  const username = String(req.body.username || '').trim().toLowerCase().replace(/^@/, '');
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (displayName.length < 2) {
    return res.status(400).json({ error: 'Display name must be at least 2 characters.' });
  }
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return res.status(400).json({ error: 'Username must be 3-24 characters (letters, numbers, underscore).' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const clash = db.prepare('SELECT id FROM users WHERE email = ? OR username = ?').get(email, username);
  if (clash) {
    return res.status(409).json({ error: 'Email or username is already taken.' });
  }

  const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
  const result = db
    .prepare(
      'INSERT INTO users (username, display_name, email, password_hash, avatar_color, bio) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(username, displayName, email, hashPassword(password), color, 'New to PulseFeed!');

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  const token = createSession(row.id, res);
  res.status(201).json({ user: sanitizeUser(row, row.id), token });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const row = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(email, email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials.' });
  }

  const token = createSession(row.id, res);
  res.json({ user: sanitizeUser(row, row.id), token });
});

app.post('/api/auth/logout', (req, res) => {
  clearSession(getToken(req), res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user || null });
});

// --- Users & Follow System ---
app.get('/api/users/suggestions', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const rows = viewerId
    ? db.prepare('SELECT * FROM users WHERE id != ? ORDER BY id ASC LIMIT 6').all(viewerId)
    : db.prepare('SELECT * FROM users ORDER BY id ASC LIMIT 6').all();
  res.json({ users: rows.map((r) => sanitizeUser(r, viewerId)) });
});

app.patch('/api/users/me', requireAuth, (req, res) => {
  const displayName = String(req.body.displayName || req.userRow.display_name).trim();
  const bio = String(req.body.bio ?? req.userRow.bio).trim().slice(0, 220);
  const location = String(req.body.location ?? req.userRow.location).trim().slice(0, 80);
  const website = String(req.body.website ?? req.userRow.website).trim().slice(0, 120);

  if (displayName.length < 2) {
    return res.status(400).json({ error: 'Display name must be at least 2 characters.' });
  }

  db.prepare(
    'UPDATE users SET display_name = ?, bio = ?, location = ?, website = ? WHERE id = ?'
  ).run(displayName, bio, location, website, req.user.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: sanitizeUser(updated, req.user.id) });
});

app.get('/api/users/:username', (req, res) => {
  const username = String(req.params.username || '').trim().toLowerCase();
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!row) {
    return res.status(404).json({ error: 'User not found.' });
  }
  const viewerId = req.user ? req.user.id : null;
  res.json({ user: sanitizeUser(row, viewerId) });
});

app.post('/api/users/:username/follow', requireAuth, (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE username = ?').get(req.params.username.toLowerCase());
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }
  if (target.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot follow yourself.' });
  }

  const existing = db
    .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user.id, target.id);

  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user.id, target.id);
  } else {
    db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(req.user.id, target.id);
  }

  res.json({
    following: !existing,
    user: sanitizeUser(target, req.user.id)
  });
});

app.get('/api/users/:username/followers', (req, res) => {
  const target = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username.toLowerCase());
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const viewerId = req.user ? req.user.id : null;
  const rows = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ?
       ORDER BY f.created_at DESC`
    )
    .all(target.id);
  res.json({ users: rows.map((r) => sanitizeUser(r, viewerId)) });
});

app.get('/api/users/:username/following', (req, res) => {
  const target = db.prepare('SELECT id FROM users WHERE username = ?').get(req.params.username.toLowerCase());
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const viewerId = req.user ? req.user.id : null;
  const rows = db
    .prepare(
      `SELECT u.* FROM follows f
       JOIN users u ON u.id = f.following_id
       WHERE f.follower_id = ?
       ORDER BY f.created_at DESC`
    )
    .all(target.id);
  res.json({ users: rows.map((r) => sanitizeUser(r, viewerId)) });
});

// --- Posts ---
app.get('/api/posts', (req, res) => {
  const viewerId = req.user ? req.user.id : null;
  const feed = String(req.query.feed || 'all');
  const author = String(req.query.author || '').trim().toLowerCase();
  const likedBy = String(req.query.likedBy || '').trim().toLowerCase();
  const q = String(req.query.q || '').trim().toLowerCase();
  const tag = String(req.query.tag || '').trim();

  const clauses = [];
  const params = [];

  if (feed === 'following') {
    if (!viewerId) return res.json({ posts: [] });
    clauses.push('(p.user_id = ? OR p.user_id IN (SELECT following_id FROM follows WHERE follower_id = ?))');
    params.push(viewerId, viewerId);
  }
  if (author) {
    clauses.push('LOWER(u.username) = ?');
    params.push(author);
  }
  if (likedBy) {
    clauses.push('p.id IN (SELECT l.post_id FROM likes l JOIN users lu ON lu.id = l.user_id WHERE LOWER(lu.username) = ?)');
    params.push(likedBy);
  }
  if (tag) {
    clauses.push('LOWER(p.tag) = LOWER(?)');
    params.push(tag);
  }
  if (q) {
    clauses.push('(LOWER(p.content) LIKE ? OR LOWER(u.username) LIKE ? OR LOWER(u.display_name) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.avatar_color
       FROM posts p
       JOIN users u ON u.id = p.user_id
       ${whereSql}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 60`
    )
    .all(...params);

  res.json({ posts: rows.map((r) => formatPost(r, viewerId)) });
});

app.post('/api/posts', requireAuth, (req, res) => {
  const content = String(req.body.content || '').trim();
  const tag = String(req.body.tag || '').trim().slice(0, 24) || null;
  const allowedThemes = new Set(['indigo', 'sky', 'emerald', 'rose', 'amber']);
  const bannerTheme = allowedThemes.has(req.body.bannerTheme) ? req.body.bannerTheme : null;

  if (!content) {
    return res.status(400).json({ error: 'Post content cannot be empty.' });
  }
  if (content.length > 500) {
    return res.status(400).json({ error: 'Posts cannot exceed 500 characters.' });
  }

  const result = db
    .prepare('INSERT INTO posts (user_id, content, tag, banner_theme) VALUES (?, ?, ?, ?)')
    .run(req.user.id, content, tag, bannerTheme);

  const row = db
    .prepare(
      `SELECT p.*, u.username, u.display_name, u.avatar_color
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ post: formatPost(row, req.user.id) });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM posts WHERE id = ?').get(postId);
  if (!existing) return res.status(404).json({ error: 'Post not found.' });
  if (existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own posts.' });
  }
  db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
  res.json({ ok: true });
});

app.post('/api/posts/:id/like', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  const existing = db
    .prepare('SELECT 1 FROM likes WHERE user_id = ? AND post_id = ?')
    .get(req.user.id, postId);

  if (existing) {
    db.prepare('DELETE FROM likes WHERE user_id = ? AND post_id = ?').run(req.user.id, postId);
  } else {
    db.prepare('INSERT INTO likes (user_id, post_id) VALUES (?, ?)').run(req.user.id, postId);
  }

  const likesCount = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE post_id = ?').get(postId).c;
  res.json({ liked: !existing, likesCount });
});

// --- Comments ---
app.get('/api/posts/:id/comments', (req, res) => {
  const postId = Number(req.params.id);
  const viewerId = req.user ? req.user.id : null;
  const rows = db
    .prepare(
      `SELECT c.*, u.username, u.display_name, u.avatar_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC, c.id ASC`
    )
    .all(postId);

  res.json({
    comments: rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      content: r.content,
      createdAt: r.created_at,
      isOwner: viewerId === r.user_id,
      author: {
        id: r.user_id,
        username: r.username,
        displayName: r.display_name,
        avatarColor: r.avatar_color
      }
    }))
  });
});

app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const content = String(req.body.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Comment cannot be empty.' });
  if (content.length > 280) return res.status(400).json({ error: 'Comment cannot exceed 280 characters.' });

  const post = db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  const result = db
    .prepare('INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)')
    .run(postId, req.user.id, content);

  const row = db
    .prepare(
      `SELECT c.*, u.username, u.display_name, u.avatar_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`
    )
    .get(result.lastInsertRowid);

  const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM comments WHERE post_id = ?').get(postId).c;
  res.status(201).json({
    commentsCount,
    comment: {
      id: row.id,
      postId: row.post_id,
      content: row.content,
      createdAt: row.created_at,
      isOwner: true,
      author: {
        id: row.user_id,
        username: row.username,
        displayName: row.display_name,
        avatarColor: row.avatar_color
      }
    }
  });
});

app.delete('/api/comments/:id', requireAuth, (req, res) => {
  const commentId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id, post_id FROM comments WHERE id = ?').get(commentId);
  if (!existing) return res.status(404).json({ error: 'Comment not found.' });
  if (existing.user_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own comments.' });
  }
  db.prepare('DELETE FROM comments WHERE id = ?').run(commentId);
  const commentsCount = db.prepare('SELECT COUNT(*) AS c FROM comments WHERE post_id = ?').get(existing.post_id).c;
  res.json({ ok: true, postId: existing.post_id, commentsCount });
});

// --- Notifications (derived from real DB activity) ---
app.get('/api/notifications', requireAuth, (req, res) => {
  const likes = db
    .prepare(
      `SELECT 'like' AS type, l.created_at, u.username, u.display_name, u.avatar_color, p.id AS post_id, substr(p.content, 1, 50) AS preview
       FROM likes l
       JOIN posts p ON p.id = l.post_id
       JOIN users u ON u.id = l.user_id
       WHERE p.user_id = ? AND l.user_id != ?
       ORDER BY l.created_at DESC LIMIT 8`
    )
    .all(req.user.id, req.user.id);

  const comments = db
    .prepare(
      `SELECT 'comment' AS type, c.created_at, u.username, u.display_name, u.avatar_color, c.post_id, substr(c.content, 1, 60) AS preview
       FROM comments c
       JOIN posts p ON p.id = c.post_id
       JOIN users u ON u.id = c.user_id
       WHERE p.user_id = ? AND c.user_id != ?
       ORDER BY c.created_at DESC LIMIT 8`
    )
    .all(req.user.id, req.user.id);

  const follows = db
    .prepare(
      `SELECT 'follow' AS type, f.created_at, u.username, u.display_name, u.avatar_color, NULL AS post_id, '' AS preview
       FROM follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ?
       ORDER BY f.created_at DESC LIMIT 8`
    )
    .all(req.user.id);

  const items = [...likes, ...comments, ...follows]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 15);

  res.json({ notifications: items });
});

// --- Trending hashtags ---
app.get('/api/trending', (_req, res) => {
  const posts = db.prepare('SELECT content, tag FROM posts').all();
  const counts = new Map();
  for (const row of posts) {
    const matches = String(row.content).match(/#[a-zA-Z0-9_]+/g) || [];
    for (const m of matches) {
      const key = m.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const tags = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tag, count]) => ({ tag, count }));
  res.json({ tags });
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.listen(PORT, () => {
  console.log(`PulseFeed Social Media Platform running at http://localhost:${PORT}`);
});
