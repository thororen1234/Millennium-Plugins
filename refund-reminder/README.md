# Refund Reminder

Copy `com.thororen.refund-reminder.star` into Millennium's plugins folder. Restart Steam, enable Refund Reminder and open it in Millennium Quick Access.

Steam's [standard refund policy](https://store.steampowered.com/steam_refunds/) covers games bought on Steam within two weeks of purchase and played for less than two hours. Exceptions include preorders and bundles. These reminders do not determine eligibility or request refunds.

The plugin checks at startup and every 15 seconds while Steam runs. By default it sends a Steam notification with 48 hours or 15 minutes left. Adjust either lead time or turn it off in Quick Access. If several games need reminders, one game is shown per check. Each threshold fires once per game while it is inside both limits.

Steam's library date can include free games and keys bought elsewhere. **Dismiss** hides a game and silences it. Use **Dismissed** to restore it. Search your library to find a game with a missing or incorrect date. Expand its date, enter the purchase time in local time and select **Save date**. Changing the date resets that game's alerts.

Playtime uses Steam's lifetime total and a local session estimate while a game is running. Steam may report playtime late. The plugin skips borrowed and unreleased games. Settings, date corrections, dismissals and sent reminders stay in local browser storage per Steam account.

## Development

Use Node.js 22.6 or later and pnpm. Build on x64 Windows or Linux.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm test
pnpm run build
```
