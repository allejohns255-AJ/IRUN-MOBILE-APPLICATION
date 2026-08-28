const express = require('express');
const http = require('node:http');
const { Server } = require('socket.io');
const cors = require('cors');
const { db } = require('./db');

const PORT = process.env.PORT || 3001;
const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true } });

// ---------------------------------------------------------------------------
// Live runners (in-memory): bots + connected devices
// ---------------------------------------------------------------------------
const live = new Map();

function botPositions() {
  const bases = [
    { name: 'Amara O.', id: 'bot-amara', lat: -6.7884, lng: 39.2113 },
    { name: 'Kofi M.', id: 'bot-kofi', lat: -6.7962, lng: 39.2041 },
    { name: 'Zara I.', id: 'bot-zara', lat: -6.7701, lng: 39.2455 },
    { name: 'David N.', id: 'bot-david', lat: -6.7815, lng: 39.2228 },
    { name: 'Lena K.', id: 'bot-lena', lat: -6.7906, lng: 39.1992 },
    { name: 'Ben T.', id: 'bot-ben', lat: -6.8008, lng: 39.2164 },
  ];
  bases.forEach((b) => {
    if (!live.has(b.id)) live.set(b.id, { id: b.id, name: b.name, lat: b.lat, lng: b.lng, active: true, bot: true, updatedAt: Date.now() });
  });
}

function broadcastLive() {
  const list = [...live.values()].filter((r) => Date.now() - r.updatedAt < 30000);
  io.emit('live:runners', list);
}

// Move bots on a slow random walk
setInterval(() => {
  live.forEach((r) => {
    if (!r.bot) return;
    r.lat += (Math.random() - 0.5) * 0.0009;
    r.lng += (Math.random() - 0.5) * 0.0009;
    r.updatedAt = Date.now();
  });
  broadcastLive();
}, 4000);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function publicUser(u) {
  return {
    id: u.id, name: u.name, handle: u.handle, emoji: u.emoji, level: u.level,
    level_color: u.level_color, streak: u.streak, total_km: u.total_km, runs: u.runs,
    followers: u.followers, following: u.following, is_me: !!u.is_me,
  };
}

function publicPost(row) {
  return {
    id: row.id, user: row.name, handle: row.handle, time: relTime(row.created_at),
    txt: row.txt, km: row.km, pace: row.pace, elev: row.elev,
    likes: row.likes, liked: !!row.liked, comments: row.comments, user_id: row.user_id,
  };
}

function relTime(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function getMe(req) {
  const { deviceId } = req.body ?? {};
  let user = deviceId
    ? db.prepare('SELECT * FROM users WHERE device_id = ?').get(deviceId)
    : null;
  if (!user) {
    user = db.prepare('SELECT * FROM users WHERE is_me = 1 AND device_id IS NULL').get();
    if (user && deviceId) {
      db.prepare('UPDATE users SET device_id = ? WHERE id = ?').run(deviceId, user.id);
      user.device_id = deviceId;
    }
  }
  if (!user && deviceId) {
    const name = (req.body?.name || 'Alex Runner').slice(0, 40);
    const handle = (req.body?.handle || '@' + name.toLowerCase().replace(/[^a-z0-9]/g, '.')).slice(0, 30);
    const r = db.prepare('INSERT INTO users (name, handle, device_id, is_me) VALUES (?,?,?,1)').run(name, handle, deviceId);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(r.lastInsertRowid);
  }
  return user ?? null;
}

// ---------------------------------------------------------------------------
// REST API
// ---------------------------------------------------------------------------
app.get('/health', (_req, res) => res.json({ ok: true, live: live.size }));

app.post('/me', (req, res) => {
  const user = getMe(req);
  if (!user) return res.status(400).json({ error: 'deviceId required' });
  res.json({ user: publicUser(user) });
});

app.get('/feed', (req, res) => {
  const userId = Number(req.query.userId || 0);
  const rows = db.prepare(`
    SELECT p.*, u.name, u.handle,
      EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked
    FROM posts p JOIN users u ON u.id = p.user_id
    ORDER BY p.created_at DESC, p.id DESC
  `).all(userId);
  res.json(rows.map(publicPost));
});

app.post('/feed', (req, res) => {
  const { userId, txt, km, pace, elev } = req.body ?? {};
  if (!userId || typeof txt !== 'string') return res.status(400).json({ error: 'userId & txt required' });
  const r = db.prepare('INSERT INTO posts (user_id, txt, km, pace, elev) VALUES (?,?,?,?,?)')
    .run(userId, txt.slice(0, 280), Number(km) || 0, pace || '--:--', Number(elev) || 0);
  const row = db.prepare(`
    SELECT p.*, u.name, u.handle, 0 AS liked FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?
  `).get(r.lastInsertRowid);
  const post = publicPost(row);
  io.emit('feed:new', post);
  res.json(post);
});

app.post('/feed/:id/like', (req, res) => {
  const postId = Number(req.params.id);
  const userId = Number(req.body?.userId || 0);
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'post not found' });
  const existing = db.prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?').get(postId, userId);
  let liked;
  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(postId, userId);
    db.prepare('UPDATE posts SET likes = MAX(0, likes - 1) WHERE id = ?').run(postId);
    liked = false;
  } else {
    db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)').run(postId, userId);
    db.prepare('UPDATE posts SET likes = likes + 1 WHERE id = ?').run(postId);
    liked = true;
  }
  const likes = db.prepare('SELECT likes FROM posts WHERE id = ?').get(postId).likes;
  io.emit('feed:like', { id: postId, likes, liked });
  res.json({ id: postId, likes, liked });
});

app.get('/groups', (req, res) => {
  const userId = Number(req.query.userId || 0);
  const rows = db.prepare(`
    SELECT g.*, EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = ?) AS joined
    FROM groups g ORDER BY g.id
  `).all(userId);
  res.json(rows.map((g) => ({ ...g, joined: !!g.joined })));
});

app.post('/groups/:id/join', (req, res) => {
  const groupId = Number(req.params.id);
  const userId = Number(req.body?.userId || 0);
  const grp = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!grp) return res.status(404).json({ error: 'group not found' });
  const member = db.prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId);
  if (!member && grp.p < grp.max) {
    db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?,?)').run(groupId, userId);
    db.prepare('UPDATE groups SET p = p + 1 WHERE id = ?').run(groupId);
  }
  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  io.emit('group:update', { id: updated.id, p: updated.p, joined: true });
  res.json({ id: updated.id, p: updated.p, joined: true });
});

app.post('/groups/:id/leave', (req, res) => {
  const groupId = Number(req.params.id);
  const userId = Number(req.body?.userId || 0);
  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  db.prepare('UPDATE groups SET p = MAX(0, p - 1) WHERE id = ?').run(groupId);
  const updated = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  io.emit('group:update', { id: updated.id, p: updated.p, joined: false });
  res.json({ id: updated.id, p: updated.p, joined: false });
});

app.get('/profile/:userId', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.userId));
  if (!u) return res.status(404).json({ error: 'user not found' });
  const week = db.prepare('SELECT day, km FROM week_runs ORDER BY day').all();
  const totalWeek = week.reduce((s, r) => s + r.km, 0);
  res.json({ user: publicUser(u), week: week.map((r) => r.km), totalWeek });
});

app.post('/runs', (req, res) => {
  const { userId, km, pace, secs, kcal } = req.body ?? {};
  if (!userId) return res.status(400).json({ error: 'userId required' });
  db.prepare('INSERT INTO runs (user_id, km, pace, secs, kcal) VALUES (?,?,?,?,?)')
    .run(userId, Number(km) || 0, pace || '--:--', Number(secs) || 0, Number(kcal) || 0);
  db.prepare('UPDATE users SET total_km = total_km + ?, runs = runs + 1 WHERE id = ?').run(Number(km) || 0, userId);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  res.json({ user: publicUser(u) });
});

app.get('/routes', (_req, res) => {
  res.json(db.prepare('SELECT id, name, dist, elev, rating, runners, diff, color, path, target_lat, target_lng FROM routes ORDER BY id').all());
});

app.get('/runners', (_req, res) => {
  const rows = db.prepare(`
    SELECT r.user_id AS id, u.name, r.dist_label AS dist, r.pace_label AS pace, u.level
    FROM runners r JOIN users u ON u.id = r.user_id
  `).all();
  res.json(rows.map((r) => ({
    ...r,
    active: live.has(`bot-${r.name.split(' ')[0].toLowerCase()}`) || false,
    lc: r.level === 'Pro' ? '#B4FF00' : r.level === 'Intermediate' ? '#4FA8FF' : '#FF8C42',
  })));
});

app.get('/live', (_req, res) => {
  res.json([...live.values()].filter((r) => Date.now() - r.updatedAt < 30000));
});

// ---------------------------------------------------------------------------
// Socket.IO
// ---------------------------------------------------------------------------
io.on('connection', (socket) => {
  socket.on('runner:update', (data) => {
    const { deviceId, name, lat, lng } = data ?? {};
    if (!deviceId || lat == null || lng == null) return;
    live.set(deviceId, {
      id: deviceId, name: name || 'Runner', lat, lng, active: true, bot: false, updatedAt: Date.now(),
    });
    broadcastLive();
  });

  socket.on('runner:leave', (data) => {
    if (data?.deviceId) live.delete(data.deviceId);
    broadcastLive();
  });

  socket.on('disconnect', () => {
    const now = Date.now();
    for (const [key, r] of live) if (!r.bot && now - r.updatedAt > 30000) live.delete(key);
    broadcastLive();
  });
});

botPositions();
broadcastLive();

server.listen(PORT, () => {
  console.log(`iRUN API listening on http://localhost:${PORT}`);
});