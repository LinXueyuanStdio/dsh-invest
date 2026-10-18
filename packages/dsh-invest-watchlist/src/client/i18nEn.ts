/**
 * 英文界面字典:少一条、多一条都是编译错误(`satisfies Record<DictKey, string>`)。
 *
 * @module dsh-invest-watchlist/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'tab.title': 'Watchlist',
  'tab.guide': 'Watchlist',
  'tab.guideDescription': 'Watchlist table with groups, search, sorting, details and quotes.',
  'window.title': 'Watchlist',

  'surface.loading': 'Loading watchlist…',
  'surface.empty': 'The watchlist is empty. Add a code below or import a file.',
  'surface.emptySearch': 'Nothing matches “{q}”.',
  'surface.emptyGroup': '“{group}” has no instruments yet.',
  'surface.error': 'Could not read the watchlist',
  'surface.retry': 'Retry',
  'surface.refresh': 'Refresh now',
  'surface.refreshing': 'Refreshing…',
  'surface.lastUpdated': 'Updated {time}',
  'surface.neverUpdated': 'Not updated yet',
  'surface.sourceBackup': 'The main file is damaged; showing .bak. Fix or delete it, then retry.',
  'surface.sourceDefault': 'No watchlist.json in this workspace yet; an empty one was created.',
  'surface.count': '{n} rows',
  'surface.unique': '{n} instruments',
  'surface.search': 'Search code / name',
  'surface.columns': 'Columns',
  'surface.width': 'Width',
  'surface.groups': 'Groups',
  'surface.selectHint': 'Select a row to see details',
  'surface.close': 'Close',
  'surface.selected': 'Selected {name}',
  'surface.addPlaceholder': 'Enter a symbol, e.g. BTCUSDT or binance:BTCUSDT',
  'surface.add': 'Add',
  'surface.addHint': 'Bare symbols use the active data source; quotes come from the host provider.',

  'group.all': 'All',
  'group.count': '{n}',

  'chrome.waiting': 'Waiting for quotes',
  'chrome.avg': 'Avg {pct}',
  'chrome.more': 'More',
  'chrome.openWindow': 'Open in invest workbench',
  'chrome.import': 'Import JSON…',
  'chrome.export': 'Export JSON',
  'chrome.reset': 'Reset watchlist…',
  'chrome.columns': 'Columns',
  'chrome.refresh': 'Refresh',
  'chrome.sort': 'Sort',

  'column.name': 'Name / Code',
  'column.price': 'Last',
  'column.pct': 'Change %',
  'column.chg': 'Change',
  'column.amount': 'Amount',
  'column.turnover': 'Turnover',
  'column.vr': 'Vol ratio',
  'column.spark': 'Intraday',
  'column.status': 'Status',

  /*
   * 状态列只有 56px(见 grid.ts 的 COLUMN_MIN_WIDTHS):`Delayed` / `No quote` 会
   * 被裁掉,而裁掉的词比缩写更糟。英文一律控制在 5 个字符内;中文三字天然放得下。
   */
  'status.live': 'Live',
  'status.delayed': 'Delay',
  'status.stale': 'Stale',
  'status.noQuote': 'None',
  'status.simulated': 'Sim',

  'detail.empty': 'Select a row to see details.',
  'detail.overview': 'Overview',
  'detail.intraday': 'Intraday',
  'detail.daily': 'Daily',
  'detail.prevClose': 'Prev close',
  'detail.open': 'Open',
  'detail.high': 'High',
  'detail.low': 'Low',
  'detail.volumeLabel': 'Volume',
  'detail.amount': 'Amount',
  'detail.updated': 'Updated',
  'detail.noSpark': 'No intraday data.',
  'detail.noQuote': 'No quote yet.',
  'detail.derived': 'Derived from intraday closes; not real daily candles.',

  'action.remove': 'Remove from watchlist',
  'action.pin': 'Pin',
  'action.unpin': 'Unpin',
  'action.moveTo': 'Move to group…',
  'action.copyCode': 'Copy code',

  'confirm.remove': 'Remove {code} from the watchlist?',
  'confirm.cancel': 'Cancel',
  'confirm.removeAction': 'Remove',

  'notice.added': 'Added {name}',
  'notice.removed': 'Removed',
  'notice.moved': 'Moved',
  'notice.imported': 'Imported {n} rows',
  'notice.reset': 'Watchlist reset',
  'notice.copied': 'Code copied',
  'notice.failed': 'Action failed: {message}',
  'notice.conflict': 'The watchlist changed elsewhere; reloaded.',
  'notice.importInvalid': 'Import failed: not a valid watchlist JSON.',
  'notice.addInvalid': 'Enter a code.',
  'notice.alreadyExists': 'Already in this group.',

  'settings.title': 'Watchlist',
  'settings.refreshSec': 'Refresh interval (seconds)',
  'settings.refreshSecHint': 'Paused while hidden; 1–300 seconds.',
  'settings.density': 'Density',
  'settings.densityCompact': 'Compact',
  'settings.densityComfortable': 'Comfortable',
  'settings.colorScheme': 'Up/down colors',
  'settings.colorSchemeCn': 'China (red up / green down)',
  'settings.colorSchemeIntl': 'International (green up / red down)',
  'settings.defaultGroup': 'Default group',
  'settings.loading': 'Loading settings…',
  'settings.unavailable': 'Settings unavailable; using defaults.',
  'settings.retry': 'Retry',
  'settings.saveFailed': 'Save failed: {message}',

  'command.open': 'Open watchlist',
  'command.add': 'Add a code to the watchlist',
  'shortcut.open': 'Open watchlist',

  'import.title': 'Import watchlist JSON',
  'import.hint': 'Pick a watchlist.json (user intent only, no prices).',
  'import.confirm': 'Import',
  'import.cancel': 'Cancel',

  'error.title': 'Watchlist error',
  'error.unavailable': 'The watchlist is unavailable right now.',
  'error.conflict': 'Version conflict: data changed in another window.',
} as const satisfies Record<DictKey, string>;
