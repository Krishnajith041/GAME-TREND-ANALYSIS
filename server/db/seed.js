"use strict";

require("dotenv").config();
const bcrypt = require("bcrypt");
const { getDb, closeDb } = require("./database");
const { runMigrations } = require("./migrate");

function daysAgoDate(daysAgo) {
  const d = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

async function seed() {
  runMigrations();
  const db = getDb();

  const demoEmail = "demo@gameradar.local";
  const demoPass = "DemoPass123!";
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(demoEmail);

  let userId;
  if (existing) {
    userId = existing.id;
    console.log(`Demo user already exists (${demoEmail}), refreshing sample records...`);
    db.prepare("DELETE FROM videos WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM games WHERE user_id = ?").run(userId);
  } else {
    const hash = await bcrypt.hash(demoPass, 10);
    const info = db
      .prepare("INSERT INTO users (email, password_hash, channel_url, baseline_override) VALUES (?, ?, ?, ?)")
      .run(demoEmail, hash, "https://www.youtube.com/@GameRadarDemo", 4500);
    userId = info.lastInsertRowid;
  }

  const sampleGames = [
    {
      name: "Hades II",
      platform: "PC",
      genre: "Roguelike",
      steamAppId: "1145350",
      epicName: "Hades II",
      canPlay: "Yes",
      notes: "Strong build synergy videos and challenge runs.",
      isPlanned: 1,
      epicStatus: "featured",
      ytCount: 18,
      ytViews: 4250000,
      ytMedian: 145000,
      steamSeries: [39000, 41200, 44500, 46900, 50100, 53400, 56200, 59800, 62400, 65100, 68300, 71900, 75400, 79200]
    },
    {
      name: "Balatro",
      platform: "Mobile",
      genre: "Indie",
      steamAppId: "2379780",
      epicName: "",
      canPlay: "Yes",
      notes: "Joker combos perform well as Shorts + longform.",
      isPlanned: 0,
      epicStatus: "none",
      ytCount: 28,
      ytViews: 3100000,
      ytMedian: 82000,
      steamSeries: [28000, 29100, 30400, 31200, 31800, 32100, 32400, 32200, 32500, 32100, 32300, 32000, 32400, 32200]
    },
    {
      name: "Frostpunk 2",
      platform: "PC",
      genre: "Strategy",
      steamAppId: "1601580",
      epicName: "Frostpunk 2",
      canPlay: "Yes",
      notes: "City survival challenges.",
      isPlanned: 0,
      epicStatus: "free",
      ytCount: 31,
      ytViews: 2950000,
      ytMedian: 76000,
      steamSeries: [22000, 23400, 25100, 26800, 27500, 28100, 28400, 28200, 28600, 28900, 28700, 28500, 28800, 28600]
    },
    {
      name: "Palworld",
      platform: "Console",
      genre: "Survival",
      steamAppId: "1623730",
      epicName: "",
      canPlay: "No",
      notes: "Wait for major expansion before next guide.",
      isPlanned: 0,
      epicStatus: "none",
      ytCount: 112,
      ytViews: 4100000,
      ytMedian: 24000,
      steamSeries: [58000, 56200, 54100, 52000, 50400, 48900, 47200, 45600, 44100, 42800, 41200, 39800, 38500, 37100]
    },
    {
      name: "Lethal Company",
      platform: "PC",
      genre: "Horror",
      steamAppId: "1966720",
      epicName: "",
      canPlay: "Yes",
      notes: "Only 4 days of history seeded to show 'Not enough history yet'.",
      isPlanned: 0,
      epicStatus: "none",
      ytCount: 22,
      ytViews: 2800000,
      ytMedian: 95000,
      steamSeries: [31000, 33500, 35200, 37800] // < 7 days intentionally
    }
  ];

  const gameIds = new Map();
  const insertGame = db.prepare(`
    INSERT INTO games (user_id, name, platform, genre, steam_appid, epic_name, can_play, notes, is_planned)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertSteam = db.prepare(`
    INSERT OR IGNORE INTO steam_daily (game_id, date, players, fetched_at)
    VALUES (?, ?, ?, datetime('now'))
  `);
  const insertEpic = db.prepare(`
    INSERT INTO epic_status (game_id, date, status, source, updated_at)
    VALUES (?, ?, ?, 'manual', datetime('now'))
  `);
  const insertYtComp = db.prepare(`
    INSERT INTO youtube_competition (game_id, collected_at, video_count_sampled, total_views_sampled, median_views)
    VALUES (?, datetime('now'), ?, ?, ?)
  `);

  for (const g of sampleGames) {
    const info = insertGame.run(userId, g.name, g.platform, g.genre, g.steamAppId, g.epicName, g.canPlay, g.notes, g.isPlanned);
    const gid = info.lastInsertRowid;
    gameIds.set(g.name, gid);

    const len = g.steamSeries.length;
    g.steamSeries.forEach((players, idx) => {
      const daysAgo = len - 1 - idx;
      insertSteam.run(gid, daysAgoDate(daysAgo), players);
    });

    insertEpic.run(gid, daysAgoDate(0), g.epicStatus);
    insertYtComp.run(gid, g.ytCount, g.ytViews, g.ytMedian);
  }

  const sampleVideos = [
    {
      ytId: "demoVid0001",
      gameName: "Hades II",
      title: "Hades II Broken Build Melts Every Surface Boss",
      publishedAt: new Date(Date.now() - 18 * 86400000).toISOString(),
      subs: 48200,
      stats: [
        { mark: "1", views: 19400, likes: 1320, comments: 164, imp: 168000, ctr: 8.4, avd: "09:42" },
        { mark: "3", views: 41200, likes: 2890, comments: 312, imp: 390000, ctr: 7.9, avd: "09:18" },
        { mark: "7", views: 62300, likes: 4150, comments: 438, imp: 610000, ctr: 7.4, avd: "09:05" },
        { mark: "14", views: 79400, likes: 5110, comments: 504, imp: 820000, ctr: 7.0, avd: "08:54" }
      ]
    },
    {
      ytId: "demoVid0002",
      gameName: "Hades II",
      title: "I Beat Hades II Without Taking Damage",
      publishedAt: new Date(Date.now() - 10 * 86400000).toISOString(),
      subs: 49600,
      stats: [
        { mark: "1", views: 16800, likes: 1180, comments: 142, imp: 145000, ctr: 8.1, avd: "08:30" },
        { mark: "3", views: 35600, likes: 2410, comments: 268, imp: 320000, ctr: 7.6, avd: "08:15" },
        { mark: "7", views: 54600, likes: 3690, comments: 389, imp: 515000, ctr: 7.2, avd: "08:04" }
      ]
    },
    {
      ytId: "demoVid0003",
      gameName: "Frostpunk 2",
      title: "Can We Survive Frostpunk 2 Without Heating?",
      publishedAt: new Date(Date.now() - 12 * 86400000).toISOString(),
      subs: 47500,
      stats: [
        { mark: "1", views: 10200, likes: 620, comments: 88, imp: 132000, ctr: 5.5, avd: "07:12" },
        { mark: "3", views: 21500, likes: 1210, comments: 145, imp: 285000, ctr: 5.2, avd: "06:58" },
        { mark: "7", views: 34300, likes: 1840, comments: 210, imp: 440000, ctr: 4.9, avd: "06:45" }
      ]
    },
    {
      ytId: "demoVid0004",
      gameName: "Palworld",
      title: "100 Days Solo in Palworld Hardcore Mode",
      publishedAt: new Date(Date.now() - 22 * 86400000).toISOString(),
      subs: 47100,
      stats: [
        { mark: "1", views: 5900, likes: 340, comments: 41, imp: 94000, ctr: 4.2, avd: "06:10" },
        { mark: "3", views: 11800, likes: 650, comments: 72, imp: 192000, ctr: 3.9, avd: "05:55" },
        { mark: "7", views: 17500, likes: 920, comments: 96, imp: 290000, ctr: 3.7, avd: "05:40" }
      ]
    }
  ];

  const insertVideo = db.prepare(`
    INSERT INTO videos (user_id, video_id, game_id, title, url, published_at, subscribers_at_upload)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertStat = db.prepare(`
    INSERT INTO video_stats (video_id, collected_at, day_mark, views, likes, comments)
    VALUES (?, datetime('now'), ?, ?, ?, ?)
  `);
  const insertStudio = db.prepare(`
    INSERT INTO studio_metrics (video_id, day_mark, impressions, ctr, avg_view_duration, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
  `);

  for (const v of sampleVideos) {
    const info = insertVideo.run(
      userId,
      v.ytId,
      gameIds.get(v.gameName),
      v.title,
      `https://www.youtube.com/watch?v=${v.ytId}`,
      v.publishedAt,
      v.subs
    );
    const vidDbId = info.lastInsertRowid;
    for (const st of v.stats) {
      insertStat.run(vidDbId, st.mark, st.views, st.likes, st.comments);
      insertStudio.run(vidDbId, st.mark, st.imp, st.ctr, st.avd);
    }
  }

  console.log(`Seeded Game Radar demo data! Login with ${demoEmail} / ${demoPass}`);
  closeDb();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  closeDb();
  process.exit(1);
});
