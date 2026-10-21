const path = require("node:path");
const { isMainThread, parentPort, workerData } = require("node:worker_threads");
const { createCanvas, loadImage, registerFont } = require("canvas");
const GIFEncoder = require("gif-encoder-2");

registerFont(path.join(__dirname, "assets/fonts/Nunito-Bold.ttf"), { family: "FloorFont", weight: "bold" });
registerFont(path.join(__dirname, "assets/fonts/Nunito-Regular.ttf"), { family: "FloorFont", weight: "normal" });

const C = { ink: "#493660", muted: "#816792", paper: "#FFF5F8", purple: "#9571C1", pink: "#F5A3BF", gold: "#FFD875", outline: "#533B68" };

function box(ctx, x, y, w, h, r, color) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function text(ctx, value, x, y, size, color = C.ink, maxWidth = 800) {
  ctx.font = `bold ${size}px FloorFont`;
  ctx.fillStyle = color;
  let label = String(value).replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "").trim() || "Player";
  if (ctx.measureText(label).width > maxWidth) {
    while (label.length && ctx.measureText(`${label}…`).width > maxWidth) label = label.slice(0, -1);
    label += "…";
  }
  ctx.fillText(label, x, y);
}

function ellipse(ctx, x, y, rx, ry, color, stroke = false) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = C.outline; ctx.lineWidth = 4; ctx.stroke(); }
}

function limb(ctx, points, color, width = 18) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const [stroke, weight] of [[C.outline, width + 7], [color, width]]) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
}

// A tiny armored teammate shuffling on their knees, reaching for a revive.
// The loop is drawn locally so it can use each player's actual avatar.
function crawler(ctx, x, y, scale, phase, avatar, begging = false) {
  const wobble = Math.sin(phase);
  ctx.save();
  ctx.translate(x + wobble * 4 * scale, y);
  ctx.scale(scale, scale);
  ellipse(ctx, 0, 62, 102, 12, "rgba(73,54,96,0.13)");
  limb(ctx, [[-20, 5], [-56 + wobble * 8, 51], [-94 + wobble * 8, 53]], "#B59BD3", 19);
  limb(ctx, [[16, 10], [-11 - wobble * 8, 57], [-48 - wobble * 8, 58]], C.purple, 22);
  box(ctx, -105 + wobble * 8, 44, 30, 18, 8, C.outline);
  box(ctx, -61 - wobble * 8, 48, 31, 19, 8, C.outline);

  ctx.save();
  ctx.translate(0, wobble * 3);
  ctx.rotate(begging ? -0.30 : 0.2);
  box(ctx, -48, -45, 35, 49, 12, C.outline);
  box(ctx, -44, -41, 28, 38, 9, C.gold);
  box(ctx, -32, -50, 72, 75, 22, C.outline);
  box(ctx, -27, -45, 62, 64, 18, C.purple);
  box(ctx, -18, -36, 40, 25, 7, "#C5A8E5");
  box(ctx, -12, -5, 35, 9, 4, C.gold);
  if (begging) {
    limb(ctx, [[23, -25], [46, -3], [64, -35 + wobble * 8]], C.pink, 14);
    limb(ctx, [[-13, -23], [32, -1], [61, -34 + wobble * 8]], "#B99AD8", 14);
    ellipse(ctx, 65, -38 + wobble * 8, 10, 16, "#FFD9B4", true);
    for (let n = 0; n < 3; n++) {
      limb(ctx, [[83 + n * 9, -50], [87 + n * 11, -59 - wobble * 3]], C.gold, 2);
    }
  } else {
    limb(ctx, [[23, -22], [49, 21], [85 + wobble * 12, 26 - wobble * 9]], C.pink, 15);
    ellipse(ctx, 91 + wobble * 12, 26 - wobble * 9, 15, 9, "#FFD9B4", true);
    limb(ctx, [[-8, -19], [20, 43], [54, 48]], "#B99AD8", 14);
    ellipse(ctx, 60, 48, 14, 8, "#FFD9B4", true);
  }

  const hx = 32, hy = -68;
  ellipse(ctx, hx, hy, 34, 34, C.outline);
  if (avatar) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(hx, hy, 29, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatar, hx - 29, hy - 29, 58, 58);
    ctx.restore();
  } else {
    ellipse(ctx, hx, hy, 29, 29, "#FFD9B4");
    ellipse(ctx, hx + 1, hy - 1, 3, 5, C.outline);
    ellipse(ctx, hx + 18, hy - 1, 3, 5, C.outline);
    ctx.beginPath();
    ctx.arc(hx + 11, hy + 17, 6, Math.PI, Math.PI * 2);
    ctx.strokeStyle = C.outline;
    ctx.lineWidth = 3;
    ctx.stroke();
    // The helmet has a slightly unhelpful antenna.
    box(ctx, hx - 34, hy - 33, 62, 19, 9, C.purple);
    limb(ctx, [[hx - 15, hy - 32], [hx - 20, hy - 47]], C.outline, 3);
    ellipse(ctx, hx - 20, hy - 48, 6, 6, C.gold);
  }
  ctx.restore();
  ctx.restore();
}

function background(ctx, width, height, phase) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#F4C5D9");
  gradient.addColorStop(1, "#C6B9EA");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const colors = [C.paper, C.gold, C.purple, C.pink, "#ABDDD3"];
  for (let i = 0; i < 48; i++) {
    const x = (i * 193 + Math.sin(phase + i) * 9) % width;
    const y = ((i * 97 + phase / (Math.PI * 2) * height) % height + height) % height;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(i + phase);
    box(ctx, -3, -7, 6, 14, 3, colors[i % colors.length]);
    ctx.restore();
  }
}

function drawCard(ctx, data, avatar, phase) {
  background(ctx, 900, 440, phase);
  box(ctx, 24, 24, 852, 392, 28, "rgba(255,245,248,0.88)");
  text(ctx, data.heading || "DOWNED COUNT", 56, 78, 24, C.muted);
  text(ctx, data.name, 56, 125, 34, C.ink, 475);
  text(ctx, String(data.count), 51, 249, 102, C.ink, 470);
  text(ctx, data.count === 1 ? "time downed" : "times downed", 58, 281, 21, C.muted);
  box(ctx, 56, 309, 420, 46, 14, "#E9DCF2");
  text(ctx, `${data.rank ? `#${data.rank}  ·  ` : ""}${data.title}`, 74, 339, 22, C.ink, 384);
  text(ctx, `${data.donuts} donuts`, 58, 389, 18, C.muted);

  box(ctx, 597, 62, 193, 54, 19, C.gold);
  ctx.beginPath(); ctx.moveTo(643, 112); ctx.lineTo(650, 132); ctx.lineTo(666, 113); ctx.fillStyle = C.gold; ctx.fill();
  text(ctx, "a little help?", 614, 97, 22);
  crawler(ctx, 670, 284, 1.34, phase, avatar, true);
}

function drawBoard(ctx, rows, avatars, width, height, phase) {
  background(ctx, width, height, phase);
  box(ctx, 22, 22, width - 44, 105, 25, "rgba(255,245,248,0.88)");
  text(ctx, "DOWNED LEADERBOARD", 48, 69, 31, C.ink, 640);
  text(ctx, "The floor is getting crowded.", 49, 101, 18, C.muted);
  crawler(ctx, 808, 86, 0.37, phase, null);
  text(ctx, "PLAYER", 106, 157, 14, C.ink);
  text(ctx, "DOWNS", 565, 157, 14, C.ink);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const y = 174 + i * 97;
    box(ctx, 22, y, width - 44, 84, 18, i === 0 ? "#76538F" : "rgba(255,245,248,0.85)");
    const foreground = i === 0 ? C.paper : C.ink;
    box(ctx, 39, y + 24, 49, 36, 12, i === 0 ? C.gold : "#E8DAF1");
    text(ctx, String(i + 1).padStart(2, "0"), 50, y + 50, 21);
    text(ctx, row.name, 106, y + 35, 24, foreground, 415);
    text(ctx, row.title, 107, y + 62, 16, i === 0 ? "#E6D5ED" : C.muted, 410);
    text(ctx, row.count, 565, y + 54, 32, i === 0 ? C.gold : C.ink, 140);
    crawler(ctx, 796, y + 49, 0.43, phase + i * 0.8, avatars[i], i === 0);
  }
  text(ctx, "More downs, higher rank. Unfortunate.", 31, height - 19, 16, C.ink);
}

async function renderArt(data, { still = false } = {}) {
  const width = 900;
  const height = data.kind === "board" ? 216 + data.rows.length * 97 : 440;
  const players = data.kind === "board" ? data.rows : [data];
  const avatars = await Promise.all(players.map(async p => {
    try { return p.avatar ? await loadImage(Buffer.from(p.avatar)) : null; } catch { return null; }
  }));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const draw = phase => data.kind === "board"
    ? drawBoard(ctx, data.rows, avatars, width, height, phase)
    : drawCard(ctx, data, avatars[0], phase);
  if (still) { draw(0); return canvas.toBuffer("image/png"); }
  const encoder = new GIFEncoder(width, height, "octree", true);
  encoder.start();
  encoder.setRepeat(0);
  encoder.setDelay(100);
  encoder.setQuality(12);
  for (let i = 0; i < 16; i++) {
    draw(i / 16 * Math.PI * 2);
    encoder.addFrame(ctx);
  }
  encoder.finish();
  return encoder.out.getData();
}

if (!isMainThread) {
  renderArt(workerData).then(buffer => parentPort.postMessage(buffer)).catch(error => { throw error; });
}

module.exports = { renderArt };
