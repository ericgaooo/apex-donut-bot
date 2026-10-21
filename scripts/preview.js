const fs = require("node:fs/promises");
const path = require("node:path");
const { renderArt } = require("../apex-art");
const { getDownTitle } = require("../apex-store");

async function main() {
  const directory = path.join(__dirname, "../previews");
  await fs.mkdir(directory, { recursive: true });
  const examples = {
    "downed-card": { kind: "card", name: "Eric", heading: "DOWN AGAIN.", count: 24, rank: 1, donuts: 12, title: getDownTitle(24) },
    "downed-leaderboard": { kind: "board", rows: [
      { name: "Eric", count: 24, title: getDownTitle(24) },
      { name: "Alex", count: 17, title: getDownTitle(17) },
      { name: "Jordan", count: 9, title: getDownTitle(9) },
    ] },
  };
  for (const [name, data] of Object.entries(examples)) {
    for (const still of [true, false]) {
      const buffer = await renderArt(data, { still });
      const file = path.join(directory, `${name}.${still ? "png" : "gif"}`);
      await fs.writeFile(file, buffer);
      console.log(`${file} (${Math.round(buffer.length / 1024)} KB)`);
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
