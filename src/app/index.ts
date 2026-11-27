import {
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
} from "discord.js";
import { commands } from "./commands.js";
import { loadConfig } from "./config.js";
import { PlaybackController } from "./playback.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const playback = new PlaybackController(
    config.streamUserToken,
    config.videoUrl,
  );
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  });

  const rest = new REST({ version: "10" }).setToken(config.botToken);
  await rest.put(Routes.applicationCommands(config.applicationId), {
    body: commands,
  });
  console.log("Registered /hello and /goodbye globally.");

  client.once(Events.ClientReady, (readyClient) => {
    console.log(`DFS is online as ${readyClient.user.tag}.`);
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const explicitlyAllowed = config.allowedUserIds.has(interaction.user.id);
      const hasManageGuild = interaction.memberPermissions?.has(
        PermissionFlagsBits.ManageGuild,
      );
      if (
        config.allowedUserIds.size > 0
          ? !explicitlyAllowed
          : !hasManageGuild
      ) {
        await interaction.editReply(
          "You are not allowed to control this stream.",
        );
        return;
      }

      if (!interaction.inCachedGuild()) {
        await interaction.editReply(
          "This command can only be used in a server.",
        );
        return;
      }

      if (interaction.commandName === "hello") {
        const channel = interaction.member.voice.channel;
        if (!channel) {
          await interaction.editReply("Join a voice channel first.");
          return;
        }

        if (config.streamUserToken === config.botToken) {
          await interaction.editReply(
            "Discord не дозволяє офіційним ботам запускати Go Live. " +
              "Для відеотрансляції цей проєкт потребує окремого user token, " +
              "використання якого порушує правила Discord і може призвести до блокування акаунта.",
          );
          return;
        }

        try {
          await playback.start(interaction.guildId, channel.id);
          await interaction.editReply(
            `Starting the looping video in **${channel.name}**.`,
          );
        } catch (error) {
          console.error("Failed to start playback.", error);
          await interaction.editReply(
            "Could not start the stream. Check the bot logs and account access.",
          );
        }
        return;
      }

      if (interaction.commandName === "goodbye") {
        const stopped = await playback.stop();
        await interaction.editReply(
          stopped
            ? "Stopped the stream and left voice."
            : "Nothing is playing.",
        );
      }
    } catch (error) {
      console.error("Failed to handle interaction.", error);
    }
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("Shutting down DFS...");
    await playback.destroy();
    client.destroy();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await client.login(config.botToken);
}

main().catch((error) => {
  console.error("DFS failed to start.", error);
  process.exitCode = 1;
});
