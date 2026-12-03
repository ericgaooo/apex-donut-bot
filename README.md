# Apex counters

Keep `/apex` open while playing. Choose up to three squad members, then use each player's **+ Down** and **+ Donut** buttons. The panel is private, updates in place, remembers your squad across restarts, and has **Undo last** for misclicks. Counts are manual: a down means a time the player was knocked, not an enemy knocked.

- `/down` logs one down for you and posts an animated card. Add `user` for a teammate or `amount` for a batch (1–100). **+1 down** and **Undo** update that same card.
- `/downs` shows the animated downed leaderboard. Add `user` to view someone's card without changing their total.
- `/apex` has a leaderboard button as well as the live counters. Other people open their own panel; only the person who logged an action can undo it.

Existing donut commands and graphics remain available. Down totals are separate for each Discord server. Donut buttons use the existing donut totals and history (which remain shared across servers, as before). Undo subtracts only the selected action, preserving other people's additions. The most recent 1,000 actions per server can be undone; an absolute donut correction or removal invalidates older undo actions for that counter.

## Channel moderation

In the channel or thread you want to moderate, run `/autodelete start user:@name`. The bot deletes each new message it receives from that user there, including messages from other moderators. Earlier messages stay in place. Run `/autodelete stop user:@name` in the same channel to turn it off for that user. Each rule survives bot restarts.

You need **Manage Messages** in that channel. The bot needs **View Channel** and **Manage Messages**. Command confirmations are private.

## Running and deploying

Use Node 20 and `npm ci`. Configure `DISCORD_TOKEN`, `CLIENT_ID`, and `DATA_DIR`. `DATA_DIR` must point to a persistent Railway volume, especially across deployments. Existing `DATA_DIR/donuts.json` files are read without a reset or migration command. `donuts.sqlite` is a legacy file and is not the active store. Run only one bot instance per data directory.

Run `npm run deploy-commands` to register commands, then `npm start`. Commands are global; Discord clients can take a little time to show changes. For Railway GitHub auto-deploy, push this repository to the connected branch and check deployment logs for `Logged in as …`. There are no new dependencies or privileged intents.

Run `npm test` for storage, interaction, and real GIF-rendering checks. Tests use temporary directories and never connect to Discord. `npm run preview` writes sample PNGs and GIFs to the ignored `previews/` directory. Animation encoding runs in worker threads; the squad panel stays lightweight, and saved totals/controls still work if a graphic cannot be rendered.
