const { test } = require("node:test");
const assert = require("node:assert/strict");
// The real bot already has canvas loaded when it starts a graphics worker.
const { createCanvas, registerFont } = require("canvas");
const path = require("node:path");
registerFont(path.join(__dirname, "../assets/fonts/Nunito-Bold.ttf"), { family: "DonutFont", weight: "bold" });
const { renderGraphic } = require("../apex-render");

test("worker renders a complete ten-player animated board within Discord's file limit", { timeout: 30_000 }, async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ name: `Player ${i} with a long display name`, count: 100 - i, title: "Permanent resident", avatar: Buffer.from("invalid avatar") }));
  const buffer = await renderGraphic({ kind: "board", rows });
  assert.equal(buffer.subarray(0, 6).toString(), "GIF89a");
  assert.equal(buffer.readUInt16LE(6), 900);
  assert.equal(buffer.readUInt16LE(8), 1186);
  assert.equal(buffer.at(-1), 0x3b);
  assert.ok(buffer.length < 10 * 1024 * 1024);
});

test("two cards render concurrently alongside the bot's canvas, including avatar images", { timeout: 30_000 }, async () => {
  const avatarCanvas = createCanvas(128, 128);
  const ctx = avatarCanvas.getContext("2d");
  ctx.fillStyle = "#FF8866";
  ctx.fillRect(0, 0, 128, 128);
  const data = { kind: "card", name: "A long player name with an emoji 🍩", count: 7, rank: 2, title: "Floor inspector", donuts: 4, avatar: avatarCanvas.toBuffer("image/png") };
  const buffers = await Promise.all([renderGraphic(data), renderGraphic(data)]);
  for (const buffer of buffers) {
    assert.equal(buffer.subarray(0, 6).toString(), "GIF89a");
    assert.equal(buffer.readUInt16LE(8), 440);
    assert.ok(buffer.length < 10 * 1024 * 1024);
  }
});
