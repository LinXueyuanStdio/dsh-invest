/**
 * 发布通道判据:tag 映射、版本先后、两条通道各自的准入,以及晋升条件。
 *
 * 全部是纯函数,不碰 git / npm / registry。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHANNEL_TAGS, channelPublishProblem, compareVersions, dualOccupancyProblem,
  isPrerelease, parseChannel, promoteProblem, tagOfChannel,
} from './channels.mjs';

test('通道名就是 npm dist-tag', () => {
  assert.equal(tagOfChannel('latest'), 'latest');
  assert.equal(tagOfChannel('next'), 'next');
  assert.equal(CHANNEL_TAGS.latest, 'latest');
  assert.equal(CHANNEL_TAGS.next, 'next');
  assert.throws(() => parseChannel('stable'), /不认识的发布通道/u);
});

test('版本先后按 SemVer 判:预发布低于同号正式版', () => {
  assert.equal(compareVersions('0.5.0', '0.6.0'), -1);
  assert.equal(compareVersions('0.6.0', '0.6.0'), 0);
  assert.equal(compareVersions('0.6.1', '0.6.0'), 1);
  assert.equal(compareVersions('0.6.0-rc.1', '0.6.0'), -1);
  assert.equal(compareVersions('0.6.0-rc.1', '0.6.0-rc.2'), -1);
  assert.equal(compareVersions('0.6.0-alpha.1', '0.6.0-rc.1'), -1);
  assert.throws(() => compareVersions('next', '0.6.0'), /版本号形态不认识/u);
  assert.equal(isPrerelease('0.6.0-rc.1'), true);
  assert.equal(isPrerelease('0.6.0'), false);
});

test('latest 通道:只收非预发布版本号,且不能在 next 上', () => {
  const tags = new Map([['latest', '0.5.0']]);
  assert.equal(channelPublishProblem({ channel: 'latest', version: '0.6.0', tags, published: false }), undefined);
  assert.match(
    channelPublishProblem({ channel: 'latest', version: '0.6.0-rc.1', tags, published: false }),
    /预发布版本号/u,
  );
  assert.match(
    channelPublishProblem({ channel: 'latest', version: '0.6.0', tags: new Map([['next', '0.6.0'], ['latest', '0.5.0']]), published: true }),
    /不能同时占两个通道/u,
  );
});

test('latest 通道:已发布版本不能借发布挂 tag,往回挪也不行', () => {
  assert.match(
    channelPublishProblem({ channel: 'latest', version: '0.6.0', tags: new Map([['latest', '0.5.0']]), published: true }),
    /请用 promote/u,
  );
  assert.match(
    channelPublishProblem({ channel: 'latest', version: '0.4.0', tags: new Map([['latest', '0.5.0']]), published: false }),
    /不允许往回挪/u,
  );
  // 幂等:latest 已经指向它,发布链会按 integrity 跳过。
  assert.equal(
    channelPublishProblem({ channel: 'latest', version: '0.5.0', tags: new Map([['latest', '0.5.0']]), published: true }),
    undefined,
  );
});

test('next 通道:候选必须高于 latest,next 只能往前挪', () => {
  const tags = new Map([['latest', '0.5.0'], ['next', '0.6.0']]);
  assert.equal(channelPublishProblem({ channel: 'next', version: '0.7.0', tags, published: false }), undefined);
  assert.match(
    channelPublishProblem({ channel: 'next', version: '0.4.0', tags: new Map([['latest', '0.5.0']]), published: false }),
    /必须高于 latest/u,
  );
  assert.match(
    channelPublishProblem({ channel: 'next', version: '0.5.5', tags: new Map([['latest', '0.4.0'], ['next', '0.6.0']]), published: false }),
    /往回挪/u,
  );
  // 没有正式 tag 时(仓库第一次发布)不拦候选。
  assert.equal(channelPublishProblem({ channel: 'next', version: '0.1.0', tags: new Map(), published: false }), undefined);
});

test('晋升:只接受正被 next 命名的同一版本', () => {
  const tags = new Map([['latest', '0.5.0'], ['next', '0.6.0']]);
  assert.equal(promoteProblem({ version: '0.6.0', tags }), undefined);
  assert.match(promoteProblem({ version: '0.6.1', tags }), /不在 next 上/u);
  assert.match(promoteProblem({ version: '0.6.0-rc.1', tags: new Map([['next', '0.6.0-rc.1']]) }), /预发布版本号/u);
  assert.match(
    promoteProblem({ version: '0.6.0', tags: new Map([['latest', '0.7.0'], ['next', '0.6.0']]) }),
    /不允许往回挪/u,
  );
  // 上一条命令搬到一半:两边都指向它,允许收尾(再跑一次会删掉 next)。
  assert.equal(promoteProblem({ version: '0.6.0', tags: new Map([['latest', '0.6.0'], ['next', '0.6.0']]) }), undefined);
});

test('同一个版本不能同时被两个通道命名', () => {
  assert.equal(dualOccupancyProblem(new Map([['latest', '0.6.0'], ['next', '0.7.0']])), undefined);
  assert.match(dualOccupancyProblem(new Map([['latest', '0.6.0'], ['next', '0.6.0']])), /同时被/u);
});
