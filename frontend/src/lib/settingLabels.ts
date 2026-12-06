import type { Strings } from '../i18n';

/**
 * Label of every setting by its API name, taken from the strings the settings pages show, so the activity log and the
 * server's notices name a setting exactly like the page where it is changed.
 */
export function settingLabels(t: Strings): Record<string, string> {
  return {
    plexUrl: t.plexServer.url,
    plexToken: t.plexServer.token,
    inactivityDays: t.rules.inactivityDays,
    scanIntervalDays: t.rules.scanIntervalDays,
    dryRun: t.deletion.dryRun,
    autoDeleteOnScan: t.deletion.autoDelete,
    deleteEmptyFolders: t.deletion.emptyFolders,
    discordWebhookUrl: t.discord.title,
    appPublicUrl: t.discord.publicUrl,
    pathMappings: t.paths.title,
    excludedLibraries: t.rules.librariesTitle,
    updateChannel: t.updates.channel,
    deletionMethod: t.deletion.methodTitle,
    protectionRule: t.rules.protectionTitle,
    protectInProgress: t.rules.protectInProgress,
    perUserStateEnabled: t.rules.perUserState,
    watchlistProtection: t.rules.watchlist,
    notificationLanguage: t.discord.language,
  };
}
