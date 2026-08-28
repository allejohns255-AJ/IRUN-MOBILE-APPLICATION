const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DB_PATH = path.join(__dirname, 'irun.db');
const DB_EXISTS = fs.existsSync(DB_PATH);

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  handle TEXT NOT NULL,
  emoji TEXT DEFAULT '🏃‍♂️',
  level TEXT DEFAULT 'Intermediate',
  level_color TEXT DEFAULT '#4FA8FF',
  streak INTEGER DEFAULT 7,
  total_km REAL DEFAULT 234,
  runs INTEGER DEFAULT 47,
  followers INTEGER DEFAULT 128,
  following INTEGER DEFAULT 94,
  device_id TEXT UNIQUE,
  is_me INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  txt TEXT NOT NULL,
  km REAL NOT NULL,
  pace TEXT NOT NULL,
  elev INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS post_likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  route TEXT NOT NULL,
  time TEXT NOT NULL,
  dist REAL NOT NULL,
  p INTEGER NOT NULL,
  max INTEGER NOT NULL,
  org TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  dist REAL NOT NULL,
  elev INTEGER NOT NULL,
  rating REAL NOT NULL,
  runners INTEGER NOT NULL,
  diff TEXT NOT NULL,
  color TEXT NOT NULL,
  path TEXT NOT NULL,
  target_lat REAL NOT NULL,
  target_lng REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  km REAL NOT NULL,
  pace TEXT NOT NULL,
  secs INTEGER NOT NULL,
  kcal INTEGER NOT NULL,
  started_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS week_runs (
  day INTEGER NOT NULL,
  km REAL NOT NULL,
  PRIMARY KEY (day)
);

CREATE TABLE IF NOT EXISTS runners (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  dist_label TEXT NOT NULL,
  pace_label TEXT NOT NULL
);
`);

function seed() {
  const insert = db.prepare('INSERT INTO users (name, handle, emoji, level, level_color, streak, total_km, runs, followers, following, device_id, is_me) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  insert.run('Alex Runner', '@alex.runs', '🏃‍♂️', 'Intermediate', '#4FA8FF', 7, 234, 47, 128, 94, null, 1);
  insert.run('Amara Osei', '@amara', '👤', 'Pro', '#B4FF00', 21, 820, 130, 512, 340, null, 0);
  insert.run('Kofi Mensah', '@kofi.m', '👤', 'Intermediate', '#4FA8FF', 14, 410, 88, 230, 180, null, 0);
  insert.run('Zara Ibrahim', '@zara_runs', '👤', 'Pro', '#B4FF00', 30, 1040, 175, 720, 460, null, 0);
  insert.run('David N.', '@david.n', '👤', 'Beginner', '#FF8C42', 3, 62, 18, 45, 60, null, 0);
  insert.run('Lena K.', '@lena.k', '👤', 'Intermediate', '#4FA8FF', 9, 300, 64, 150, 120, null, 0);
  insert.run('Ben T.', '@ben.t', '👤', 'Beginner', '#FF8C42', 1, 25, 7, 30, 25, null, 0);
  insert.run('Sara M.', '@sara.m', '👤', 'Pro', '#B4FF00', 17, 590, 101, 400, 300, null, 0);
  insert.run('Tom O.', '@tom.o', '👤', 'Intermediate', '#4FA8FF', 6, 150, 33, 80, 95, null, 0);

  const post = db.prepare('INSERT INTO posts (user_id, txt, km, pace, elev, likes, comments, created_at) VALUES (?,?,?,?,?,?,?,?)');
  post.run(2, 'Morning 10K done! 🔥 Smashed my personal best on the coastal route.', 10.2, '5:12', 85, 24, 5, datetime(2));
  post.run(3, 'Saturday group run was AMAZING — 12 runners, perfect weather ☀️', 15.0, '5:45', 120, 38, 9, datetime(4));
  post.run(4, 'Trail run through the forest. Elevation was brutal but views? Incredible 🌿', 8.5, '6:15', 310, 56, 14, datetime(6));
  post.run(2, 'Sunrise tempo work by the beach. Legs feeling fresh for the weekend 💪', 6.8, '4:58', 40, 41, 7, datetime(10));

  const like = db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?,?)');
  like.run(2, 1);

  const grp = db.prepare('INSERT INTO groups (name, route, time, dist, p, max, org) VALUES (?,?,?,?,?,?,?)');
  const g1 = grp.run('Saturday Sunrise Run', 'Coastal Loop 10K', 'Sat 6:00 AM', 10, 12, 20, 'Amara O.');
  const g2 = grp.run('Evening Easy 5K', 'City Center', 'Thu 6:30 PM', 5, 8, 15, 'Kofi M.');
  grp.run('Weekend Warriors', 'Forest Trail', 'Sun 7:00 AM', 12, 6, 10, 'Zara I.');
  db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?,?)').run(g1.lastInsertRowid, 2);
  db.prepare('INSERT INTO group_members (group_id, user_id) VALUES (?,?)').run(g2.lastInsertRowid, 1);

  const rt = db.prepare('INSERT INTO routes (name, dist, elev, rating, runners, diff, color, path, target_lat, target_lng) VALUES (?,?,?,?,?,?,?,?,?,?)');
  rt.run('Coastal Loop', 5.2, 45, 4.8, 95, 'Easy', '#B4FF00', 'M0,50 Q50,38 100,32 T200,28 T300,18', -6.7547, 39.2602);
  rt.run('City Center', 7.8, 120, 4.6, 67, 'Medium', '#4FA8FF', 'M0,50 Q40,42 100,22 T200,30 T300,12', -6.777, 39.209);
  rt.run('Forest Trail', 12.0, 280, 4.9, 34, 'Hard', '#FF8C42', 'M0,50 Q30,45 100,16 T200,8 T300,4', -6.8783, 39.144);

  const wk = db.prepare('INSERT INTO week_runs (day, km) VALUES (?,?)');
  [[0, 3.2], [1, 5.5], [2, 0], [3, 8.1], [4, 4.2], [5, 10.3], [6, 6.7]].forEach(([d, k]) => wk.run(d, k));

  const rn = db.prepare('INSERT INTO runners (user_id, dist_label, pace_label) VALUES (?,?,?)');
  rn.run(2, '0.8km', '5:30');
  rn.run(3, '1.2km', '6:10');
  rn.run(4, '2.4km', '4:55');
  rn.run(5, '3.0km', '7:00');
  rn.run(6, '0.6km', '5:05');
  rn.run(7, '1.8km', '6:40');
  rn.run(8, '2.1km', '5:20');
  rn.run(9, '1.5km', '6:00');
}

function datetime(hoursAgo) {
  const d = new Date(Date.now() - hoursAgo * 3600 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

if (!DB_EXISTS) {
  seed();
  console.log('[db] seeded fresh database');
} else {
  const me = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_me = 1').get();
  if (me.c === 0) {
    db.prepare('INSERT INTO users (name, handle, emoji, level, level_color, streak, total_km, runs, followers, following, device_id, is_me) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run('Alex Runner', '@alex.runs', '🏃‍♂️', 'Intermediate', '#4FA8FF', 7, 234, 47, 128, 94, null, 1);
    console.log('[db] restored missing "me" user');
  }
}

module.exports = { db };