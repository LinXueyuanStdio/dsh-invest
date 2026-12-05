/**
 * 英文界面字典。
 *
 * `satisfies Record<DictKey, string>` 把「与中文那份 key 集合一致」变成编译错误。
 *
 * @module dsh-invest-asset/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'nav.title': 'Assets',
  'nav.description': 'Positions, exposure and P&L across accounts and strategies',
  'window.title': 'Assets',
  'command.open': 'Open the assets page',
  'shortcut.open': 'Open the assets page',

  'asset.loading': 'Reading assets…',
  'asset.refresh': 'Refresh',
  'asset.retry': 'Retry',
  'asset.updated': 'Updated {time}',
  'asset.neverUpdated': 'Not read yet',
  'asset.subscriptionUnavailable': 'Asset subscription is unavailable.',
  'asset.timeout': 'The host did not respond; try again.',
  'asset.quotes.stopped': 'Live prices stopped; positions show ledger marks.',
  'asset.notify.refreshed': 'Assets refreshed.',

  'asset.slices.label': 'Categories',
  'asset.slice.account': 'Accounts',
  'asset.slice.strategy': 'Strategies',

  'asset.empty': 'No portfolios to show yet.',
  'asset.emptyHint': 'Create an account or run a session on the Strategies page and its assets will appear here.',
  'asset.emptyAction': 'Have the guide run a paper account',
  'asset.empty.accounts.title': 'No accounts to show',
  'asset.empty.accounts.hint': 'Paper accounts live inside executor sessions — see Strategies.',
  'asset.empty.strategies.title': 'No strategies yet',
  'asset.empty.strategies.hint': 'Run a strategy and its positions and P&L will appear here.',
  'asset.empty.showAccounts': 'View accounts',
  'asset.empty.showStrategies': 'View strategies',
  'asset.empty.switchedToStrategy': 'No accounts yet. Showing strategies.',
  'asset.empty.switchedToAccount': 'No strategies yet. Showing accounts.',

  'asset.hero.equity': 'Total equity',
  'asset.hero.gross': 'Gross exposure',
  'asset.hero.cash': 'Cash {value}',
  'asset.hero.net': 'Net exposure {value}',
  'asset.hero.accounts': '{n} accounts',
  'asset.hero.strategies': '{n} strategies combined',

  'asset.composition.long': 'Long {pct}',
  'asset.composition.short': 'Short {pct}',
  'asset.composition.aria': 'Long {long}, short {short}',

  'asset.stat.cash': 'Cash',
  'asset.stat.gross': 'Gross exposure',
  'asset.stat.net': 'Net exposure',
  'asset.stat.unrealized': 'Unrealized P&L',
  'asset.stat.realized': 'Realized P&L',
  'asset.stat.leverage': 'Exposure / equity',
  'asset.stat.concentration': 'Largest position',

  'asset.book.label': 'Portfolios',
  'asset.book.asOf': 'As of {time}',
  'asset.book.col.equity': 'Equity',

  'asset.col.instrument': 'Instrument',
  'asset.col.notional': 'Market value',
  'asset.col.weight': 'Weight',
  'asset.col.unrealized': 'Unrealized',

  'asset.positions.title': 'Positions',
  'asset.positions.countFiltered': '{n} / {total}',
  'asset.positions.qtyAvg': '{qty} @ {avg}',
  'asset.positions.mark': 'Mark {price}',
  'asset.positions.empty': 'No open positions.',
  'asset.positions.filteredEmpty': 'No positions match the filter.',
  'asset.positions.sort': 'Sort',
  'asset.positions.sortBy': 'Sort positions by',
  'asset.positions.sortExposure': 'Exposure',
  'asset.positions.sortPnl': 'P&L',
  'asset.positions.sideBy': 'Filter positions by side',
  'asset.positions.sideAll': 'All',

  'asset.side.long': 'Long',
  'asset.side.short': 'Short',
  'asset.side.flat': 'Flat',

  'asset.recon.title': 'Reconciliation',
  'asset.recon.portfolio': 'Account',
  'asset.recon.instrument': 'Instrument',
  'asset.recon.ours': 'Local',
  'asset.recon.venue': 'Venue',
  'asset.recon.diff': 'Difference',
  'asset.recon.expires': 'Closes in {sec}s',
  'asset.recon.dismiss': 'Dismiss reconciliation',

  'asset.live.open': 'Live',
  'asset.live.running': 'Live · running',
  'asset.live.opening': 'Opening…',
  'asset.live.noAccounts': 'No live exchange is connected.',
  'asset.live.busy': 'A live account is in use by another session.',
  'asset.live.terminal': 'The live session is not running.',
  'asset.live.failed': 'Failed to open the live session',
  'asset.live.dismiss': 'Close',
  'asset.live.force': 'Take over',
  'asset.live.lockedTitle': 'The live session is in use by another instance',
  'asset.live.lockedLocal': 'Another DSH instance on this machine (process {pid}) is running it.',
  'asset.live.lockedRemote': 'A DSH instance on another machine (host {host}, process {pid}) is running it.',
  'asset.live.forceHint': 'If that instance is no longer in use, you can take over: it will be disconnected from the session and can no longer place orders.',
  'asset.live.takeoverNoOwner': 'Could not find the DSH instance running the live session.',
  'asset.live.takeoverNoEndpoint': 'A DSH instance on this machine (process {pid}) is running it, but its endpoint record is missing, so it cannot be asked to release.',
  'asset.live.takeoverRemote': 'A DSH instance on another machine (host {host}, process {pid}) is running it, so this machine cannot ask it to release.',
  'asset.live.takeoverReleaseFailed': 'Could not get that DSH instance (process {pid}) to release the live session; close it and retry.',
  'asset.live.takeoverLinkFailed': 'The lock was released, but this process could not acquire it: {detail}',
  'asset.live.readFailed': 'Failed to read the live session status.',

  'asset.failures.title': 'Portfolio read failed',
  'asset.error.title': 'Failed to read assets',
  'asset.error.code': 'Error {code}',
  'asset.error.stale': 'Showing the last data read; it may be stale.',

  'settings.title': 'Assets',
  'settings.loading': 'Reading settings…',
  'settings.unavailable': 'Settings service unavailable; showing defaults.',
  'settings.density': 'Density',
  'settings.densityComfortable': 'Comfortable',
  'settings.densityCompact': 'Compact',
  'settings.defaultSlice': 'Default category',
  'settings.sliceAccount': 'Accounts',
  'settings.sliceStrategy': 'Strategies',
  'settings.showReconciliation': 'Show reconciliation',
  'settings.showReconciliationHint': 'Warn when venue quantities disagree with local fills.',
} satisfies Record<DictKey, string>;
