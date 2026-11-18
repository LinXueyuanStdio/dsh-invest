/**
 * 英文界面字典。`satisfies Record<DictKey, string>` 让缺译与多余 key 都是编译错误。
 *
 * @module dsh-invest-home/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'nav.title': 'Home',
  'nav.description': 'Account avatar, search, messages, and a content tab strip injected by downstream plugins.',

  'account.signIn': 'Sign in',
  'account.signOut': 'Sign out',
  'account.menu': 'Account and sign-in',
  'account.loading': 'Reading sign-in state…',
  'account.unavailable': 'Sign-in unavailable',
  'account.unavailableHint': 'The sign-in state could not be read; try again later.',
  'account.noProvider': 'No plugin provides a sign-in method yet',
  'account.noProviderHint': 'Install a plugin with an account capability (for example dsh-invest-provider-viben) and its sign-in entry appears here.',
  'account.noForm': 'This sign-in method has no form',
  'account.noFormHint': 'The account provider supplied no sign-in surface, so signing in here is not possible.',
  'account.close': 'Close account panel',
  'account.retry': 'Retry',
  'account.signedInAs': 'Signed in as {name}',

  'search.open': 'Search',
  'search.placeholder': 'Search this tab',
  'search.clear': 'Clear search',
  'search.cancel': 'Cancel',

  'messages.open': 'Messages',
  'messages.title': 'Messages',
  'messages.empty': 'No new messages',
  'messages.close': 'Close messages',

  'tabs.label': 'Home content tabs',
  'tabs.empty': 'No content source yet',
  'tabs.emptyHint': 'Let the guide pick a few names for your markets and walk you through the five pages.',
  'tabs.emptyAction': 'Restart the guide',

  'tab.discover': 'Discover',

  'cards.label': 'Home cards',
  'cards.customize': 'Customize home',
  'cards.allHidden': 'All home cards are turned off',
  'cards.allHiddenHint': 'Use "Customize home" to turn the cards you want back on.',

  'card.loading': 'Loading…',
  'card.empty': 'No data',
  'card.error': 'Could not load: {message}',
  'card.retry': 'Retry',
  'card.stale': 'Data may be out of date',
  'card.placeholder.title': 'Data source not installed',
  'card.placeholder.hint': 'Install the {provider} data source plugin',
  'card.componentMissing': 'Card component not loaded',
  'card.componentMissingHint': 'The data source is registered, but this version has no card component.',
} satisfies Record<DictKey, string>;
