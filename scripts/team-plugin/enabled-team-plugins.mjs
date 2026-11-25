export function marketplaceName(marketplace) {
  return typeof marketplace?.name === 'string' ? marketplace.name : null;
}

export function enabledTeamPlugins(settings, marketplace) {
  const name = marketplaceName(marketplace);
  if (name === null) return [];
  const enabled = settings?.enabledPlugins ?? {};
  return Object.entries(enabled)
    .filter(([key, value]) => value === true && key.endsWith(`@${name}`))
    .map(([key]) => key);
}

export function teamPluginFindings(file, settings, marketplace) {
  return enabledTeamPlugins(settings, marketplace).map(
    (key) => `${file} enables ${key}; a team plugin is switched on in .claude/settings.local.json only`,
  );
}
