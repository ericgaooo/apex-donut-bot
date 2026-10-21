const path = require("node:path");
const { Worker } = require("node:worker_threads");

let active = 0;

async function avatarBytes(user) {
  if (!user?.displayAvatarURL) return null;
  try {
    const response = await fetch(user.displayAvatarURL({ extension: "png", size: 128, forceStatic: true }), {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    return Buffer.from(await response.arrayBuffer());
  } catch { return null; }
}

// Encoding never blocks Discord heartbeats or the instant counter buttons.
// When busy, the caller still sends the saved totals and usable controls.
function renderGraphic(data) {
  if (active >= 2) return Promise.reject(new Error("Graphics are busy"));
  active++;
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(path.join(__dirname, "apex-art.js"), { workerData: data });
    } catch (error) {
      active--;
      reject(error);
      return;
    }
    const timer = setTimeout(() => finish(new Error("Graphic rendering timed out")), 20_000);
    let settled = false;
    function finish(error, buffer) {
      if (settled) return;
      settled = true;
      active--;
      clearTimeout(timer);
      worker.terminate();
      if (error) reject(error);
      else resolve(Buffer.from(buffer));
    }
    worker.once("message", buffer => finish(null, buffer));
    worker.once("error", error => finish(error));
    worker.once("exit", code => { if (!settled) finish(new Error(`Graphic worker exited (${code})`)); });
  });
}

module.exports = { avatarBytes, renderGraphic };
