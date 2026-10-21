const { randomUUID } = require("node:crypto");
const { readDb, writeDb } = require("./storage");
const { addHistoryPoint } = require("./db");

const MAX_COUNT = 1_000_000_000;
const EVENT_LIMIT = 1000;

function server(db, guildId) {
  if (!guildId) throw new Error("Open this in a server.");
  db.apex ??= {};
  db.apex[guildId] ??= { users: {}, squads: {}, events: {}, lastActions: {} };
  return db.apex[guildId];
}

function getDownTitle(count) {
  if (count === 0) return "Still standing";
  if (count < 10) return "Floor inspector";
  if (count < 25) return "Crawl main";
  if (count < 50) return "Grounded";
  if (count < 100) return "Needs supervision";
  return "Permanent resident";
}

function getStats(guildId, userId) {
  const db = readDb();
  const state = server(db, guildId);
  const rows = sortedDowns(state);
  const rank = rows.findIndex(row => row.user_id === userId);
  const downs = state.users[userId]?.count ?? 0;
  return {
    downs,
    donuts: db.users[userId]?.count ?? 0,
    rank: rank < 0 ? null : rank + 1,
    title: getDownTitle(downs),
  };
}

function sortedDowns(state) {
  return Object.values(state.users)
    .filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count || a.username.localeCompare(b.username) || a.user_id.localeCompare(b.user_id));
}

function getDownLeaderboard(guildId) {
  return sortedDowns(server(readDb(), guildId)).slice(0, 10);
}

function getSquad(guildId, actor) {
  return server(readDb(), guildId).squads[actor.id] ?? [actor];
}

function saveSquad(guildId, actorId, players) {
  if (players.length < 1 || players.length > 3 || new Set(players.map(p => p.id)).size !== players.length) {
    throw new Error("Pick one to three different players.");
  }
  const db = readDb();
  server(db, guildId).squads[actorId] = players.map(({ id, name }) => ({ id, name }));
  writeDb(db);
}

function getLastAction(guildId, actorId) {
  const state = server(readDb(), guildId);
  const event = state.events[state.lastActions[actorId]];
  return event && !event.undone ? event : null;
}

// The Discord interaction ID makes a retried delivery harmless. No await may
// occur between this read and write, including when adding legacy donuts.
function recordAction({ guildId, actorId, userId, username, metric, amount = 1, id }) {
  if (!["down", "donut"].includes(metric) || !Number.isSafeInteger(amount) || amount < 1 || amount > 100) {
    throw new Error("Add between 1 and 100 at a time.");
  }
  if (!id || !actorId || !userId) throw new Error("Missing action details.");
  const db = readDb();
  const state = server(db, guildId);
  if (state.events[id]) return state.events[id];
  const users = metric === "down" ? state.users : db.users;
  const row = users[userId] ?? { user_id: userId, count: 0, revision: randomUUID() };
  if (row.count + amount > MAX_COUNT) throw new Error("That counter has reached its limit.");
  row.count += amount;
  row.username = username;
  row.updated_at = new Date().toISOString();
  users[userId] = row;
  if (metric === "donut") addHistoryPoint(db, userId, row.count, "apex-panel", row.updated_at);
  const event = {
    id, actorId, userId, username, metric, amount,
    revision: row.revision ?? "legacy",
    at: row.updated_at,
    undone: false,
  };
  state.events[id] = event;
  state.lastActions[actorId] = id;
  // Retain recent undo receipts without growing the file indefinitely.
  const oldIds = Object.keys(state.events).slice(0, -EVENT_LIMIT);
  for (const oldId of oldIds) delete state.events[oldId];
  writeDb(db);
  return event;
}

function undoAction(guildId, actorId, id) {
  const db = readDb();
  const state = server(db, guildId);
  const event = state.events[id];
  if (!event) return { ok: false, message: "That undo has expired. Open /apex for your latest controls." };
  if (event.actorId !== actorId) return { ok: false, message: "Only the person who logged this can undo it." };
  if (event.undone) return { ok: false, message: "Already undone. The count has not changed." };
  const row = (event.metric === "down" ? state.users : db.users)[event.userId];
  if (!row || (row.revision ?? "legacy") !== event.revision || row.count < event.amount) {
    return { ok: false, message: "This counter was corrected or removed after that click, so it cannot be undone." };
  }
  // Subtract this action only, preserving increments by other people.
  row.count -= event.amount;
  row.updated_at = new Date().toISOString();
  event.undone = true;
  if (event.metric === "donut") addHistoryPoint(db, event.userId, row.count, "apex-undo", row.updated_at);
  if (state.lastActions[actorId] === id) delete state.lastActions[actorId];
  writeDb(db);
  return { ok: true, event };
}

module.exports = { getDownTitle, getStats, getDownLeaderboard, getSquad, saveSquad, getLastAction, recordAction, undoAction };
