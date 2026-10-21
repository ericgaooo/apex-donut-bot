const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DB_FILE = path.join(DATA_DIR, "donuts.json");

function readDb() {
  if (!fs.existsSync(DB_FILE)) return { users: {}, history: {} };
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  db.users ??= {};
  db.history ??= {};
  return db;
}

// Keep the previous complete file intact if writing is interrupted.
// All mutations are synchronous; run one bot process per DATA_DIR.
function writeDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const temporary = `${DB_FILE}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(temporary, DB_FILE);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

module.exports = { readDb, writeDb };
