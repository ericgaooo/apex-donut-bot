const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PermissionsBitField, PermissionFlagsBits } = require("discord.js");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "apex-autodelete-"));
process.env.DATA_DIR = directory;
after(() => fs.rmSync(directory, { recursive: true, force: true }));
const { createAutoDelete } = require("../autodelete");
const { commands } = require("../deploy-commands");
const manage = new PermissionsBitField([PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ViewChannel]);
const none = new PermissionsBitField();

function interaction(action, user, overrides = {}) {
  return {
    guildId: "server", channelId: "channel", memberPermissions: manage, appPermissions: manage,
    options: { getSubcommand: () => action, getUser: () => ({ id: user }) },
    reply: async payload => payload,
    ...overrides,
  };
}

test("registered auto-delete command targets one user and defaults to moderators", () => {
  const command = commands.find(entry => entry.name === "autodelete");
  assert.equal(command.default_member_permissions, String(PermissionFlagsBits.ManageMessages));
  assert.deepEqual(command.options.map(option => option.name), ["start", "stop"]);
  assert.ok(command.options.every(option => option.options[0].name === "user" && option.options[0].required));
});

test("permissions, channel scope, persistence and independent stop controls", async () => {
  let handler = createAutoDelete();
  const deleted = [];
  async function send(user, channelId = "channel", guildId = "server") {
    await handler.handleMessage({ author: { id: user }, guildId, channelId, delete: async () => deleted.push(user) });
  }
  for (const overrides of [{ memberPermissions: none }, { appPermissions: none }, { guildId: null }]) {
    await handler.handleCommand(interaction("start", "target", overrides));
    await send("target");
  }
  assert.deepEqual(deleted, []);
  const result = await handler.handleCommand(interaction("start", "target"));
  assert.equal(result.flags, 64);
  assert.deepEqual(result.allowedMentions.parse, []);
  assert.match((await handler.handleCommand(interaction("start", "target"))).content, /already on/);
  await handler.handleCommand(interaction("start", "second"));
  handler = createAutoDelete();
  await send("target", "sibling");
  await send("target", "channel", "other-server");
  await send("target", "channel", null);
  await send("bystander");
  await handler.handleCommand(interaction("stop", "target", { memberPermissions: none }));
  await send("target");
  await send("target");
  await handler.handleCommand(interaction("stop", "target", { appPermissions: none }));
  handler = createAutoDelete();
  await send("target");
  await send("second");
  assert.deepEqual(deleted, ["target", "target", "second"]);
  assert.match((await handler.handleCommand(interaction("stop", "target"))).content, /already off/);
});
