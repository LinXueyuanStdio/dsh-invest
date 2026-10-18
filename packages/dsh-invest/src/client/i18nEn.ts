/**
 * English dictionary.
 *
 * `satisfies Record<DictKey, string>` makes key-set parity with the Chinese
 * dictionary a **compile-time** invariant: a missing translation and a stale
 * extra key both fail the typecheck.
 * @module dsh-invest/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'tab.invest': 'Invest',
  'sidebar.guideDescription': 'See the three stages of the investment lifecycle.',

  'page.intro':
    'An investment walks three stages from lead to trade. Each stage has artifacts it must '
    + 'produce and mistakes it is prone to — drop the artifacts and the process decays into '
    + 'ritual; forget the mistakes and the same losses come back.',
  'page.banner':
    'The three-stage model is in place. Quotes, positions and trade records are not connected '
    + 'yet, so the artifacts and pitfalls below are this process’s checklist, not your account data.',
  'page.artifacts': 'Artifacts',
  'page.pitfalls': 'Common mistakes',
  'page.chip': 'v{v} · static data',
  'page.footer':
    '{name} · v{v} · Quotes, positions and trade records are not connected yet; '
    + 'they will attach to this stage table here.',
  'page.pending': 'Preparing the chart…',
  'page.readonly': 'A newer connection took over; this page is read-only.',

  'settings.title': 'Invest workbench',
  'settings.hint': 'These preferences only change how the panel is drawn; they never change the stage model itself.',
  'settings.groupDisplay': 'Display',
  'settings.showArtifacts': 'Artifacts',
  'settings.showArtifactsHint': 'List what each stage must produce.',
  'settings.showPitfalls': 'Common mistakes',
  'settings.showPitfallsHint': 'List what each stage most often gets wrong.',
  'settings.density': 'Density',
  'settings.densityHint': 'Compact tightens the spacing so more stages fit on one screen.',
  'settings.densityComfortable': 'Comfortable',
  'settings.densityCompact': 'Compact',
  'settings.show': 'Show',
  'settings.hide': 'Hide',
  'settings.loading': 'Reading the current settings…',
  'settings.unavailable': 'These settings are not writable right now (the Host serves no dsh-invest namespace, or the connection is read-only).',
  'settings.open': 'Open settings',

  'chart.guide.unavailable': 'Check the network or proxy, or switch data source in Settings, then refresh.',
  'chart.guide.unresolved': 'This symbol cannot be resolved; check the data source in Settings or refresh.',
  'chart.action.settings': 'Open settings',
  'chart.action.refresh': 'Refresh',
  'chart.status.loading': 'Loading',
  'chart.status.ready': 'Ready',
  'chart.status.unavailable': 'Data source unavailable',
  'chart.status.unresolved': 'Symbol not resolvable',
  'chart.toolbar.provider': 'Source {provider}',
  'chart.toolbar.settings': 'Data source settings',
  'chart.notice.switchFailed': 'Could not switch market: {reason}',
  'chart.document.default': 'Default document',
  'chart.document.backup': 'Using backup',
  'chart.document.degraded': 'Document unreadable, using defaults',
  'chart.status.detail': '{message}',
  'chart.notice.initFailed': 'Chart failed to initialise: {reason}',
  'chart.notice.restoreFailed': 'Chart drawings/studies were not restored: {reason}',
  'chart.notice.saveFailed': 'Drawings not saved: {message}',
  'chart.notice.drawingsDisabled': 'Document unread — drawings will not be saved (refresh to retry)',
  'chart.notice.marketFailed': 'Market change was not saved; a refresh reverts to the market in the document',

  'prefs.close': 'Close',
  'prefs.title': 'Data sources',
  'prefs.tabs': 'Settings sections',
  'prefs.tab.proxy': 'Proxy',
  'prefs.tab.data': 'Market data',
  'prefs.tab.about': 'About',
  'prefs.cancel': 'Cancel',
  'prefs.save': 'Save',
  'prefs.saving': 'Saving…',
  'prefs.loading': 'Reading the settings…',
  'prefs.retry': 'Retry',
  'prefs.loadFailed': 'Could not read the settings: {message}',
  'prefs.saveFailed': 'Could not save: {message}',
  'prefs.invalidProxy': 'The proxy must be a valid http:// URL, for example http://127.0.0.1:7890.',
  'prefs.invalidProvider': 'The endpoint for {id} must be a valid http(s) URL.',
  'prefs.proxy.enabled': 'Enable HTTP proxy',
  'prefs.proxy.url': 'Proxy URL',
  'prefs.proxy.hint': 'The proxy only applies to Host-side market-data requests (quotes and update checks); browser traffic is unaffected.',
  'prefs.proxy.socks': 'Only HTTP proxies (http://) are supported. SOCKS is out of scope; such a value falls back to a direct connection with a warning.',
  'prefs.data.intro': 'The checkboxes decide which sources are available; “Set current” decides which one the chart switches to after saving (the ticker stays the same). Quotes are fetched and cached by the host; the last successful time appears only in Settings.',
  'prefs.data.label': 'Label',
  'prefs.data.baseUrl': 'Endpoint (baseUrl)',
  'prefs.data.template': 'URL template',
  'prefs.data.enabled': 'Enabled',
  'prefs.data.builtin': 'Built-in',
  'prefs.data.custom': 'Custom',
  'prefs.data.active': 'Current',
  'prefs.data.setActive': 'Set current',
  'prefs.data.remove': 'Remove',
  'prefs.data.removeNamed': 'Remove data source {id}',
  'prefs.data.addTitle': 'Add a custom data source',
  'prefs.data.addAction': 'Add',
  'prefs.data.id': 'Identifier (id)',
  'prefs.data.idHint': 'Starts with a lowercase letter; a-z 0-9 _ - only, for example myapi.',
  'prefs.data.invalidId': 'The id must start with a lowercase letter, use only a-z 0-9 _ -, and be at most 24 characters.',
  'prefs.data.duplicateId': 'The id {id} already exists.',
  'prefs.data.tooMany': 'At most {max} custom data sources are allowed.',
  'prefs.data.empty': 'No data source is enabled, so the chart cannot load quotes.',
  'prefs.data.contract': 'Generic contract: GET <urlTemplate> with the placeholders {ticker} {timeframe} {from} {to} {limit}. The response is a JSON array or {"bars": [...]}, each row [time, open, high, low, close, volume] with time in epoch milliseconds.',
  'prefs.about.version': 'Version',
  'prefs.about.build': 'Build',
  'prefs.about.license': 'License',
  'prefs.about.author': 'Author',
  'prefs.about.website': 'Website',
  'prefs.about.github': 'GitHub',
  'prefs.about.changelog': 'Changelog',
  'prefs.about.issues': 'Issues',
  'prefs.about.check': 'Check for updates',
  'prefs.about.checking': 'Checking…',
  'prefs.about.retry': 'Check again',
  'prefs.about.release': 'Open the release',
  'prefs.about.upToDate': 'Up to date (v{current}).',
  'prefs.about.newer': 'Version v{latest} is available.',
  'prefs.about.failed': 'Update check failed: {message}',

  'error.title': 'This panel failed to render',
  'error.body': 'The panel threw while rendering. The stage model itself is unaffected; retrying usually recovers.',
  'error.retry': 'Retry',

  'window.close': 'Close window',
  'window.orphan': 'This window type has been unregistered. The window is kept — its state is still here, so move it aside or close it.',
} satisfies Record<DictKey, string>;
