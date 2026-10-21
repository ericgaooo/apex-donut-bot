const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle,
  EmbedBuilder, MessageFlags, SlashCommandBuilder, UserSelectMenuBuilder, escapeMarkdown,
} = require("discord.js");
const store = require("./apex-store");
const { avatarBytes, renderGraphic } = require("./apex-render");

const commands = [
  new SlashCommandBuilder().setName("apex")
    .setDescription("Quick squad controls: downs, donuts, and undo. Only you see the panel.")
    .setDMPermission(false),
  new SlashCommandBuilder().setName("down")
    .setDescription("Log a time downed. Defaults to you and +1.")
    .setDMPermission(false)
    .addUserOption(o => o.setName("user").setDescription("Who needs a revive? Defaults to you."))
    .addIntegerOption(o => o.setName("amount").setDescription("How many? Defaults to 1.").setMinValue(1).setMaxValue(100)),
  new SlashCommandBuilder().setName("downs")
    .setDescription("See the animated downed leaderboard, or pick a player for their card.")
    .setDMPermission(false)
    .addUserOption(o => o.setName("user").setDescription("Optional: show this player's downed card.")),
];

const silent = { parse: [] };
const queues = new Map();
const safe = value => escapeMarkdown(String(value));
const actor = interaction => player(interaction.user, interaction.member);

function player(user, member) {
  return { id: user.id, name: member?.displayName || member?.nick || user.globalName || user.username };
}

function button(id, label, style = ButtonStyle.Secondary, disabled = false) {
  return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
}

function row(...buttons) { return new ActionRowBuilder().addComponents(buttons); }

function panel(interaction, notice = "") {
  const owner = interaction.user.id;
  const squad = store.getSquad(interaction.guildId, actor(interaction));
  const last = store.getLastAction(interaction.guildId, owner);
  const embed = new EmbedBuilder().setColor(0xBA94D4).setTitle("Squad counters")
    .setDescription("Pick your squad, then tap a counter. Downs count **times knocked**.\nThese controls are only visible to you; totals are shared.")
    .addFields(squad.map(p => {
      const stats = store.getStats(interaction.guildId, p.id);
      return { name: p.name, value: `**${stats.downs}** downs · **${stats.donuts}** donuts`, inline: true };
    }))
    .setFooter({ text: notice || "Saved automatically. /down posts a card · /downs shows the leaderboard" });
  const select = new UserSelectMenuBuilder().setCustomId(`apx:squad:${owner}`)
    .setPlaceholder("Choose 1–3 squad members")
    .setMinValues(1).setMaxValues(3).setDefaultUsers(...squad.map(p => p.id));
  const components = [row(select)];
  for (const p of squad) {
    components.push(row(
      button(`apx:down:${owner}:${p.id}`, `+ Down · ${p.name}`.slice(0, 80), ButtonStyle.Danger),
      button(`apx:donut:${owner}:${p.id}`, `+ Donut · ${p.name}`.slice(0, 80)).setEmoji("🍩"),
    ));
  }
  components.push(row(
    button(`apx:panelundo:${owner}:${last?.id || "none"}`, "Undo last", ButtonStyle.Secondary, !last),
    button(`apx:board:${owner}`, "Downed leaderboard"),
    button(`apx:refresh:${owner}`, "Refresh"),
  ));
  return { content: "", embeds: [embed], components, attachments: [], allowedMentions: silent };
}

function publicControls(owner, target, event) {
  const buttons = [];
  if (event) {
    buttons.push(button(`apx:again:${owner}:${target}`, "+1 down", ButtonStyle.Danger));
    buttons.push(button(`apx:publicundo:${owner}:${event.id}`, "Undo", ButtonStyle.Secondary, event.undone));
  }
  buttons.push(button("apx:open", "Open squad controls"));
  return [row(...buttons)];
}

async function card(interaction, target, user, event = null, undone = false) {
  const stats = store.getStats(interaction.guildId, target.id);
  const name = safe(target.name);
  const content = undone
    ? `↩️ Undone. **${name}** · **${stats.downs}** down${stats.downs === 1 ? "" : "s"}.`
    : event
      ? `**${name}** · +${event.amount} down${event.amount === 1 ? "" : "s"} · **${stats.downs}** total`
      : `**${name}** · **${stats.downs}** down${stats.downs === 1 ? "" : "s"} · ${stats.title}`;
  const payload = { content, embeds: [], components: publicControls(interaction.user.id, target.id, event), attachments: [], allowedMentions: silent };
  try {
    const buffer = await renderGraphic({
      kind: "card", name: target.name, count: stats.downs, ...stats,
      heading: event && !undone ? "DOWN AGAIN." : "DOWNED COUNT",
      avatar: await avatarBytes(user),
    });
    payload.files = [new AttachmentBuilder(buffer, { name: "downed.gif" })];
  } catch (error) {
    // Counts and undo still work if Discord's CDN or image encoding is busy.
    console.warn("Downed graphic unavailable:", error.message);
  }
  return payload;
}

async function board(interaction, privatePanel = false) {
  const rows = store.getDownLeaderboard(interaction.guildId);
  const embed = new EmbedBuilder().setTitle("Downed leaderboard").setColor(0xBA94D4)
    .setDescription(rows.length
      ? rows.map((r, i) => `**${i + 1}. ${safe(r.username)}** — **${r.count}** · ${store.getDownTitle(r.count)}`).join("\n")
      : "No downs logged yet. Suspiciously good squad.\nUse **/down** or the squad controls to log the first one.")
    .setFooter({ text: "Times knocked in this server · highest count first" });
  const payload = {
    content: "", embeds: [embed], attachments: [], allowedMentions: silent,
    components: [row(privatePanel
      ? button(`apx:refresh:${interaction.user.id}`, "Back to squad")
      : button("apx:open", "Open squad controls"))],
  };
  if (!rows.length) return payload;
  try {
    const players = await Promise.all(rows.map(async r => ({
      name: r.username, count: r.count, title: store.getDownTitle(r.count),
      avatar: await avatarBytes(interaction.client.users.cache.get(r.user_id)),
    })));
    const buffer = await renderGraphic({ kind: "board", rows: players });
    payload.files = [new AttachmentBuilder(buffer, { name: "downed-leaderboard.gif" })];
    embed.setImage("attachment://downed-leaderboard.gif");
    // Retain an accessible text version of every total.
  } catch (error) { console.warn("Downed leaderboard graphic unavailable:", error.message); }
  return payload;
}

async function privateNotice(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral, allowedMentions: silent };
  if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
  return interaction.reply(payload);
}

// Serialize edits on each message so rapid taps cannot leave stale totals on it.
async function queueMessage(interaction, work) {
  await interaction.deferUpdate();
  const key = interaction.message.id;
  const previous = queues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  queues.set(key, current);
  try { await current; } finally { if (queues.get(key) === current) queues.delete(key); }
}

async function handleComponent(interaction) {
  const [, action, owner, targetId] = interaction.customId.split(":");
  if (action === "open") {
    await interaction.reply({ ...panel(interaction), flags: MessageFlags.Ephemeral });
    return;
  }
  if (owner !== interaction.user.id) {
    await privateNotice(interaction, "These buttons belong to the person who opened them. Use /apex for your own controls.");
    return;
  }
  await queueMessage(interaction, async () => {
    if (action === "squad" && interaction.isUserSelectMenu()) {
      const users = interaction.values.map(id => interaction.users.get(id));
      if (users.some(user => !user || user.bot)) {
        await privateNotice(interaction, "Pick human teammates for your squad.");
        return;
      }
      store.saveSquad(interaction.guildId, owner, users.map(user => player(user, interaction.members?.get(user.id))));
      await interaction.editReply(panel(interaction, "Squad saved. You can reopen /apex any time."));
      return;
    }
    if (action === "refresh") {
      await interaction.editReply(panel(interaction));
      return;
    }
    if (action === "board") {
      await interaction.editReply(await board(interaction, true));
      return;
    }
    if (action === "down" || action === "donut") {
      const target = store.getSquad(interaction.guildId, actor(interaction)).find(p => p.id === targetId);
      if (!target) {
        await interaction.editReply(panel(interaction, "Your squad changed. Use the current player buttons."));
        return;
      }
      store.recordAction({ guildId: interaction.guildId, actorId: owner, userId: target.id, username: target.name, metric: action, id: interaction.id });
      await interaction.editReply(panel(interaction, `Saved +1 ${action} for ${target.name}.`));
      return;
    }
    if (action === "panelundo" || action === "publicundo") {
      const result = store.undoAction(interaction.guildId, owner, targetId);
      if (!result.ok) { await privateNotice(interaction, result.message); return; }
      if (action === "panelundo") {
        await interaction.editReply(panel(interaction, `Undid +${result.event.amount} ${result.event.metric} for ${result.event.username}.`));
      } else {
        const event = result.event;
        await interaction.editReply(await card(interaction, { id: event.userId, name: event.username }, interaction.client.users.cache.get(event.userId), event, true));
      }
      return;
    }
    if (action === "again") {
      const user = await interaction.client.users.fetch(targetId);
      if (user.bot) { await privateNotice(interaction, "Pick a human teammate."); return; }
      const target = player(user, interaction.guild.members.cache.get(user.id));
      const event = store.recordAction({ guildId: interaction.guildId, actorId: owner, userId: target.id, username: target.name, metric: "down", id: interaction.id });
      await interaction.editReply(await card(interaction, target, user, event));
      return;
    }
    await privateNotice(interaction, "Open /apex for fresh controls.");
  });
}

async function handleApexInteraction(interaction) {
  const isCommand = interaction.isChatInputCommand() && ["apex", "down", "downs"].includes(interaction.commandName);
  const isComponent = (interaction.isButton() || interaction.isUserSelectMenu()) && interaction.customId.startsWith("apx:");
  if (!isCommand && !isComponent) return false;
  try {
    if (!interaction.guildId) { await privateNotice(interaction, "Use these counters in a server."); return true; }
    if (isComponent) { await handleComponent(interaction); return true; }
    if (interaction.commandName === "apex") {
      await interaction.reply({ ...panel(interaction), flags: MessageFlags.Ephemeral });
      return true;
    }
    const user = interaction.options.getUser("user") || (interaction.commandName === "down" ? interaction.user : null);
    if (user?.bot) { await privateNotice(interaction, "Pick a human teammate."); return true; }
    await interaction.deferReply();
    if (!user) { await interaction.editReply(await board(interaction)); return true; }
    const target = player(user, interaction.options.getMember("user") || (user.id === interaction.user.id ? interaction.member : null));
    const event = interaction.commandName === "down"
      ? store.recordAction({ guildId: interaction.guildId, actorId: interaction.user.id, userId: target.id, username: target.name, metric: "down", amount: interaction.options.getInteger("amount") ?? 1, id: interaction.id })
      : null;
    await interaction.editReply(await card(interaction, target, user, event));
  } catch (error) {
    console.error("Apex interaction failed:", error);
    const content = "Couldn't finish that response. Open /apex to check your saved totals before trying again.";
    if (interaction.deferred && isCommand) {
      await interaction.editReply({ content, allowedMentions: silent }).catch(() => {});
    } else {
      await privateNotice(interaction, content).catch(() => {});
    }
  }
  return true;
}

module.exports = { commands, panel, handleApexInteraction };
