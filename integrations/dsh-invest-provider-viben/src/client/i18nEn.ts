/**
 * 英文界面字典(与中文键集合逐条对齐)。
 *
 * @module dsh-invest-provider-viben/client/i18nEn
 */

import type { DictKey } from './i18nZh.ts';

export const DICT_EN = {
  'tab.following': 'Following',
  'tab.discover': 'Discover',
  'tab.recommended': 'For you',
  'tab.hot': 'Trending',

  'account.label': 'Viben account',
  'account.email': 'Email',
  'account.emailPlaceholder': 'name@example.com',
  'account.password': 'Password',
  'account.signIn': 'Sign in',
  'account.signingIn': 'Signing in…',
  'account.signInHint': 'Credentials go only to the Viben deployment you configured; this machine stores no password.',
  'account.missingFields': 'Enter both email and password',
  'account.accepted': 'Signed in',

  'feed.loading': 'Loading…',
  'feed.empty': 'Nothing here yet',
  'feed.emptyHint': 'Follow some creators, or switch to Discover.',
  'feed.searchEmpty': 'No matching items',
  'feed.searchEmptyHint': 'Try another word, or clear the search.',
  'feed.error': 'Could not load the feed',
  'feed.retry': 'Retry',
  'feed.more': 'Load more',
  'feed.loadingMore': 'Loading…',
  'feed.open': 'Open original',
  'feed.stats': '{likes} likes · {comments} comments',
  'feed.loginRequired': 'Sign in to see Following',
  'feed.loginRequiredHint': 'Use the avatar in the top-left corner to sign in to Viben.',

  'hot.loading': 'Loading trending…',
  'hot.empty': 'No trending data yet',
  'hot.emptyHint': 'The deployment has not produced a ranking snapshot yet; check again later.',
  'hot.error': 'Could not load trending',
  'hot.retry': 'Retry',
  'hot.source.hotSearch': 'No ranking snapshot yet — showing hot searches',
  'hot.open': 'Open',

  'error.network': 'Network unreachable — check the Viben base URL',
  'error.session-unreadable': 'Could not read the sign-in state',
  'error.login-required': 'Sign-in required',
  'error.invalid-credentials': 'Wrong email or password',
  'error.login-failed': 'Sign-in failed',
  'error.no-session-cookie': 'The deployment returned no session',
  'error.no-session-user': 'The deployment returned no user',
  'error.feed-failed': 'Could not load the feed',
  'error.hot-failed': 'Could not load trending',
  'error.server': 'The deployment is temporarily unavailable',
  'error.unknown': 'Unknown error',
} satisfies Record<DictKey, string>;
