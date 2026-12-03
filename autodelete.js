const {
  ApplicationIntegrationType, InteractionContextType, MessageFlags,
  PermissionFlagsBits, RESTJSONErrorCodes, SlashCommandBuilder,
} = require("discord.js");
const { readDb, writeDb } = require("./storage");

const command = new SlashCommandBuilder()
  .setName("autodelete")
  .setDescription("Control automatic deletion of a user's new messages in this channel")
  .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
  .setContexts(InteractionContextType.Guild)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages);

for (const [name, description] of [
  ["start", "Start deleting this user's new messages in this channel"],
  ["stop", "Stop deleting this user's new messages in this channel"],
]) {
  command.addSubcommand(sub => sub.setName(name).setDescription(description)
    .addUserOption(option => option.setName("user").setDescription("User to target").setRequired(true)));
}

function createAutoDelete() {
  let active = new Set(readDb().autoDelete ?? []);
  const key = (guildId, channelId, userId) => `${guildId}:${channelId}:${userId}`;

  async function handleCommand(interaction) {
    const reply = content => interaction.reply({
      content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] },
    });
    if (!interaction.guildId || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return reply("You need Manage Messages in this server channel to use this command.");
    }

    const start = interaction.options.getSubcommand() === "start";
    if (start && !interaction.appPermissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageMessages])) {
      return reply("Give me View Channel and Manage Messages in this channel, then try again.");
    }
    const user = interaction.options.getUser("user", true);
    const rule = key(interaction.guildId, interaction.channelId, user.id);
    const state = start ? "on" : "off";
    const scope = `for <@${user.id}> in <#${interaction.channelId}>`;
    if (active.has(rule) === start) return reply(`Auto-delete is already ${state} ${scope}.`);

    const next = new Set(active);
    if (start) next.add(rule);
    else next.delete(rule);
    const db = readDb();
    db.autoDelete = [...next];
    writeDb(db);
    active = next;
    return reply(`Auto-delete is now ${state} ${scope}.`);
  }

  async function handleMessage(message) {
    if (!message.guildId || !active.has(key(message.guildId, message.channelId, message.author.id))) return;
    try {
      await message.delete();
    } catch (error) {
      if (error.code !== RESTJSONErrorCodes.UnknownMessage) {
        console.error(`Auto-delete failed for message ${message.id} in channel ${message.channelId}`, error);
      }
    }
  }

  return { handleCommand, handleMessage };
}

module.exports = { command, createAutoDelete };
