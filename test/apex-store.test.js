const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "apex-store-"));
process.env.DATA_DIR = directory;
const store = require("../apex-store");
const db = require("../db");
const file = path.join(directory, "donuts.json");
const legacy = { users: { old: { user_id: "old", username: "Existing player", count: 12 } }, history: { old: [{ count: 12, at: "2026-01-01T00:00:00.000Z", source: "adddonut" }] } };
beforeEach(() => fs.writeFileSync(file, JSON.stringify(legacy)));
after(() => fs.rmSync(directory, { recursive: true, force: true }));

function action(overrides = {}) {
  return store.recordAction({ guildId: "guild", actorId: "actor", userId: "old", username: "Existing player", metric: "down", id: "event", ...overrides });
}

test("adds downs without changing legacy donuts or history; persists on disk", () => {
  action({ amount: 3 });
  const saved = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(saved.users, legacy.users);
  assert.deepEqual(saved.history, legacy.history);
  assert.equal(saved.apex.guild.users.old.count, 3);
  assert.equal(store.getStats("guild", "old").downs, 3);
  assert.equal(store.getStats("other", "old").downs, 0);
});

test("retries are idempotent and undo preserves someone else's additions", () => {
  action({ amount: 2 });
  action({ amount: 2 });
  action({ actorId: "other", id: "second" });
  assert.equal(store.getStats("guild", "old").downs, 3);
  assert.equal(store.undoAction("guild", "other", "event").ok, false);
  assert.equal(store.undoAction("other", "actor", "event").ok, false);
  assert.equal(store.undoAction("guild", "actor", "event").ok, true);
  assert.equal(store.getStats("guild", "old").downs, 1);
  assert.equal(store.undoAction("guild", "actor", "event").ok, false);
  action({ amount: 2 });
  assert.equal(store.getStats("guild", "old").downs, 1);
});

test("panel donuts update the existing count and history and can be undone", async () => {
  action({ metric: "donut" });
  await db.addDonuts("old", "Existing player", 2);
  assert.equal(await db.getUserCount("old"), 15);
  assert.equal(store.undoAction("guild", "actor", "event").ok, true);
  assert.equal(await db.getUserCount("old"), 14);
  assert.equal((await db.getUserHistory("old")).at(-1).count, 14);
});

test("an absolute correction or removal prevents an old donut undo", async () => {
  action({ metric: "donut" });
  await db.setDonuts("old", "Existing player", 99);
  assert.equal(store.undoAction("guild", "actor", "event").ok, false);
  assert.equal(await db.getUserCount("old"), 99);
  action({ metric: "donut", id: "new" });
  await db.removeUser("old");
  await db.addDonuts("old", "Existing player", 10);
  assert.equal(store.undoAction("guild", "actor", "new").ok, false);
  assert.equal(await db.getUserCount("old"), 10);
});

test("rejects invalid amounts and never creates negative counters", () => {
  for (const amount of [-1, 0, 0.5, 101, NaN, Infinity, "2"]) {
    assert.throws(() => action({ amount }));
  }
  action();
  store.undoAction("guild", "actor", "event");
  store.undoAction("guild", "actor", "event");
  assert.equal(store.getStats("guild", "old").downs, 0);
  assert.deepEqual(store.getDownLeaderboard("guild"), []);
  assert.equal(store.getStats("guild", "old").rank, null);
});

test("leaderboards sort deterministically, exclude zeroes and stop at ten", () => {
  for (let i = 0; i < 12; i++) action({ userId: `user${i}`, username: `Player ${i}`, amount: i + 1, id: `event${i}` });
  const rows = store.getDownLeaderboard("guild");
  assert.equal(rows.length, 10);
  assert.equal(rows[0].count, 12);
  assert.equal(store.getStats("guild", "user0").rank, 12);
  assert.deepEqual(store.getDownLeaderboard("other"), []);
});

test("squad preferences are isolated by server and owner", () => {
  const owner = { id: "actor", name: "Eric" };
  const squad = [{ id: "a", name: "Alex" }, { id: "b", name: "Jordan" }];
  assert.deepEqual(store.getSquad("guild", owner), [owner]);
  store.saveSquad("guild", owner.id, squad);
  assert.deepEqual(store.getSquad("guild", owner), squad);
  assert.deepEqual(store.getSquad("other", owner), [owner]);
  assert.throws(() => store.saveSquad("guild", owner.id, []));
  assert.throws(() => store.saveSquad("guild", owner.id, [owner, owner]));
});

test("old receipts expire without corrupting counters or recent undo", () => {
  for (let i = 0; i < 1002; i++) action({ id: `event${i}` });
  const saved = JSON.parse(fs.readFileSync(file));
  assert.equal(Object.keys(saved.apex.guild.events).length, 1000);
  assert.equal(store.undoAction("guild", "actor", "event0").ok, false);
  assert.equal(store.getLastAction("guild", "actor").id, "event1001");
  assert.equal(store.undoAction("guild", "actor", "event1001").ok, true);
  assert.equal(store.getStats("guild", "old").downs, 1001);
});
