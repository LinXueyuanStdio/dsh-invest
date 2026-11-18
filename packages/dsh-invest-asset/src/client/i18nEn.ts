/**
 * 英文界面字典:少一条、多一条都是编译错误(`satisfies Record<DictKey, string>`)。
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

  'asset.loading': 'Loading assets…',
  'asset.refreshing': 'Refreshing…',
  'asset.refresh': 'Refresh now',
  'asset.retry': 'Retry',
  'asset.updated': 'Updated {time}',
  'asset.neverUpdated': 'Not loaded yet',
  'asset.autoHint': 'Refreshes every {sec}s',
  'asset.notify.refreshed': 'Assets refreshed.',

  'asset.empty': 'No accounts or strategy portfolios yet.',
  'asset.emptyHint': 'Create an account or start a run on the Strategy page and its assets will appear here.',
  'asset.emptySlice': 'No portfolios in this category yet.',

  'asset.kpi.equity': 'Total equity',
  'asset.kpi.cash': 'Cash',
  'asset.kpi.gross': 'Gross exposure',
  'asset.kpi.net': 'Net exposure',
  'asset.kpi.unrealized': 'Unrealized P&L',
  'asset.kpi.realized': 'Realized P&L',
  'asset.kpi.sub.cash': 'Cash {value}',
  'asset.kpi.sub.gross': 'Gross {value}',
  'asset.kpi.sub.net': 'Net {value}',
  'asset.kpi.sub.positions': 'Position rows {n}',
  'asset.kpi.sub.accounts': 'Accounts {n}',
  'asset.kpi.sub.strategies': 'Strategies {n}',

  'asset.slice.account': 'Accounts',
  'asset.slice.strategy': 'Strategies',
  'asset.slice.count': '{n}',

  'asset.list.label': 'Portfolios',
  'asset.card.equity': 'Equity',
  'asset.card.cash': 'Cash',
  'asset.card.gross': 'Gross',
  'asset.card.positions': 'Rows {n}',
  'asset.card.asOf': 'As of {time}',

  'asset.detail.positions': 'Positions',
  'asset.detail.positionsCount': 'Rows {n}',
  'asset.detail.noPositions': 'No open positions.',
  'asset.detail.noSelection': 'Select a portfolio to inspect its positions.',
  'asset.detail.net': 'Net exposure',
  'asset.detail.gross': 'Gross exposure',
  'asset.detail.realized': 'Realized',
  'asset.detail.unrealized': 'Unrealized',
  'asset.detail.id': 'ID {id}',
  'asset.detail.scope.account': 'Account',
  'asset.detail.scope.strategy': 'Strategy',

  'asset.col.instrument': 'Instrument',
  'asset.col.qty': 'Qty',
  'asset.col.avgPrice': 'Avg price',
  'asset.col.markPrice': 'Mark',
  'asset.col.notional': 'Value',
  'asset.col.weight': 'Weight',
  'asset.col.unrealized': 'Unrealized',

  'asset.side.long': 'Long',
  'asset.side.short': 'Short',
  'asset.side.flat': 'Flat',

  'asset.recon.title': 'Reconciliation drift ({n})',
  'asset.recon.hint': 'Venue quantities differ from locally derived fills; this can come from activity outside this system.',
  'asset.recon.instrument': 'Instrument',
  'asset.recon.ours': 'Ours',
  'asset.recon.venue': 'Venue',
  'asset.recon.diff': 'Diff',

  'asset.failures.title': 'Failed portfolios: {n}',
  'asset.error.title': 'Failed to load assets',
  'asset.error.code': 'Code {code}',
  'asset.error.stale': 'Showing the last data read; it may be stale.',

  'settings.title': 'Assets',
  'settings.loading': 'Loading settings…',
  'settings.unavailable': 'Settings are unavailable; defaults are in effect.',
  'settings.refreshSec': 'Refresh interval (seconds)',
  'settings.refreshSecHint': '1–300 seconds; paused while hidden.',
  'settings.density': 'Density',
  'settings.densityComfortable': 'Comfortable',
  'settings.densityCompact': 'Compact',
  'settings.defaultSlice': 'Default section',
  'settings.sliceAccount': 'Accounts',
  'settings.sliceStrategy': 'Strategies',
  'settings.showReconciliation': 'Show reconciliation drift',
  'settings.showReconciliationHint': 'Warn when venue quantities disagree with local fills.',
  'asset.emptyAction': 'Let the guide set up a paper account',
} satisfies Record<DictKey, string>;
