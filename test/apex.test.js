const { test, beforeEach, after, mock } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "apex-ui-"));
process.env.DATA_DIR = directory;
const renderer = require("../apex-render");
mock.method(renderer, "avatarBytes", async () => null);
const renderMock = mock.method(renderer, "renderGraphic", async () => Buffer.from("GIF89a"));
const { commands, handleApexInteraction } = require("../apex");
const { commands: allCommands } = require("../deploy-commands");
const store = require("../apex-store");
const file = path.join(directory, "donuts.json");
const user = { id: "111111111111111111", username: "Eric", bot: false };
const teammate = { id: "222222222222222222", username: "Jordan", bot: false };
let sequence = 0;
beforeEach(() => fs.writeFileSync(file, JSON.stringify({ users: {}, history: {} })));
after(() => fs.rmSync(directory, { recursive: true, force: true }));

function interaction(overrides = {}) {
  const calls = [];
  const i = {
    id: String(++sequence), user, member: { displayName: "Eric" }, guildId: "333333333333333333",
    commandName: "apex", message: { id: "444444444444444444" }, calls,
    client: { users: { cache: new Map([[user.id, user], [teammate.id, teammate]]), fetch: async id => id === user.id ? user : teammate } },
    guild: { members: { cache: new Map() } },
    options: { getUser: () => null, getMember: () => null, getInteger: () => null },
    isChatInputCommand() { return !this.customId; },
    isButton() { return Boolean(this.customId) && !this.values; },
    isUserSelectMenu() { return Boolean(this.values); },
    async reply(payload) { this.replied = true; calls.push(["reply", payload]); },
    async deferReply() { this.deferred = true; calls.push(["deferReply"]); },
    async deferUpdate() { this.deferred = true; calls.push(["deferUpdate"]); },
    async editReply(payload) { calls.push(["editReply", payload]); },
    async followUp(payload) { calls.push(["followUp", payload]); },
    ...overrides,
  };
  return i;
}

test("command definitions preserve old commands and expose three simple entry points", () => {
  assert.deepEqual(commands.map(c => c.toJSON().name), ["apex", "down", "downs"]);
  assert.ok(allCommands.some(c => c.name === "donutleaderboardanimated"));
  assert.equal(new Set(allCommands.map(c => c.name)).size, allCommands.length);
  assert.equal(commands[1].toJSON().options[1].min_value, 1);
});

test("panel is private and three-player controls fit Discord's five-row limit", async () => {
  const i = interaction();
  store.saveSquad(i.guildId, user.id, [user, teammate, { id: "555555555555555555", username: "Alex" }].map(u => ({ id: u.id, name: u.username })));
  await handleApexInteraction(i);
  const payload = i.calls.at(-1)[1];
  assert.equal(payload.flags, 64);
  assert.equal(payload.components.length, 5);
  for (const row of payload.components) {
    const json = row.toJSON();
    for (const component of json.components) assert.ok(component.custom_id.length <= 100);
  }
  assert.equal(payload.embeds[0].toJSON().fields.length, 3);
});

test("counter buttons save once, refresh the same message and offer working undo", async () => {
  const i = interaction({ customId: `apx:down:${user.id}:${user.id}` });
  await handleApexInteraction(i);
  assert.equal(i.calls[0][0], "deferUpdate");
  assert.equal(i.calls[1][0], "editReply");
  assert.equal(store.getStats(i.guildId, user.id).downs, 1);
  const undo = interaction({ customId: `apx:panelundo:${user.id}:${i.id}` });
  await handleApexInteraction(undo);
  assert.equal(store.getStats(i.guildId, user.id).downs, 0);
});

test("other users cannot operate someone's panel", async () => {
  const i = interaction({ user: teammate, customId: `apx:down:${user.id}:${user.id}` });
  await handleApexInteraction(i);
  assert.equal(i.calls[0][1].flags, 64);
  assert.equal(store.getStats(i.guildId, user.id).downs, 0);
});

test("selecting players persists and a stale squad button changes nothing", async () => {
  const i = interaction({ customId: `apx:squad:${user.id}`, values: [teammate.id], users: new Map([[teammate.id, teammate]]), members: new Map() });
  await handleApexInteraction(i);
  assert.equal(store.getSquad(i.guildId, { id: user.id })[0].id, teammate.id);
  await handleApexInteraction(interaction({ customId: `apx:down:${user.id}:${user.id}` }));
  assert.equal(store.getStats(i.guildId, user.id).downs, 0);
});

test("/down defaults to self +1, and repeat/undo update the public card", async () => {
  const first = interaction({ commandName: "down" });
  await handleApexInteraction(first);
  assert.equal(first.calls[0][0], "deferReply");
  assert.equal(store.getStats(first.guildId, user.id).downs, 1);
  assert.ok(first.calls.at(-1)[1].files);
  const again = interaction({ customId: `apx:again:${user.id}:${user.id}` });
  await handleApexInteraction(again);
  assert.equal(store.getStats(first.guildId, user.id).downs, 2);
  const undo = interaction({ customId: `apx:publicundo:${user.id}:${again.id}` });
  await handleApexInteraction(undo);
  assert.equal(store.getStats(first.guildId, user.id).downs, 1);
  assert.match(undo.calls.at(-1)[1].content, /Undone/);
});

test("/downs handles an empty board and viewing never adds a down", async () => {
  const i = interaction({ commandName: "downs" });
  await handleApexInteraction(i);
  assert.match(i.calls.at(-1)[1].embeds[0].toJSON().description, /No downs/);
  assert.equal(store.getStats(i.guildId, user.id).downs, 0);
});

test("rapid clicks serialize message edits and preserve both increments", async () => {
  const edits = [];
  const make = () => interaction({ customId: `apx:down:${user.id}:${user.id}`, async editReply(payload) {
    await new Promise(resolve => setTimeout(resolve, 10));
    edits.push(payload.embeds[0].toJSON().fields[0].value);
  } });
  await Promise.all([handleApexInteraction(make()), handleApexInteraction(make())]);
  assert.match(edits[0], /^\*\*1\*\*/);
  assert.match(edits[1], /^\*\*2\*\*/);
});

test("render failures still return saved totals and undo controls", async () => {
  renderMock.mock.mockImplementationOnce(async () => { throw new Error("Test renderer unavailable"); });
  const i = interaction({ commandName: "down" });
  await handleApexInteraction(i);
  assert.equal(store.getStats(i.guildId, user.id).downs, 1);
  assert.match(i.calls.at(-1)[1].content, /1\*\* total/);
  assert.equal(i.calls.at(-1)[1].components[0].toJSON().components.length, 3);
});
