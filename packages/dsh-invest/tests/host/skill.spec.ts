/** 交易 playbook：内容要对得上动作面，接线要失败开放。 */

import { describe, expect, it } from 'vitest';
import {
  registerInvestSkill,
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_NAME,
  SKILL_WHEN_TO_USE,
} from '../../src/host/skill.ts';

describe('invest skill', () => {
  it('注册的是清单里那个名字，正文覆盖开场三步', () => {
    const calls: Array<Record<string, unknown>> = [];
    const dispose = registerInvestSkill({ register(skill: Record<string, unknown>) { calls.push(skill); return () => {}; } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ name: SKILL_NAME, description: SKILL_DESCRIPTION, whenToUse: SKILL_WHEN_TO_USE });
    const content = String(calls[0]?.['content']);
    expect(content).toContain('auto_open_path');
    expect(content).toContain('account.create');
    expect(content).toContain('strategy.create');
    expect(content).toContain('run.start');
    expect(content).toContain('trade.place');
    expect(content).toContain('human-approval');
    // 自审批不在动作面上：正文必须说清楚，否则模型会去猜一个不存在的动作。
    expect(content).toContain('approval.decide');
    // 缺配置时用宿主的结构化提问，而不是把问题堆给用户。
    expect(content).toContain('ask_user_question');
    // 白名单为空 = 一单都下不了：这是建账户时最容易漏、且最晚才暴露的一条。
    expect(content).toContain('symbolAllowlist');
    // 「跑成了但没过门」与「调用没跑成」是两种结果，正文必须教模型分开读。
    expect(content).toContain('未完成');
    expect(typeof dispose).toBe('function');
  });

  it('服务缺失/形状不符/注册抛错都只是少一份说明书', () => {
    // 没有服务时返回的 disposer 也会被挂进清理链，必须可调用。
    expect(() => registerInvestSkill(undefined)()).not.toThrow();
    expect(() => registerInvestSkill({})()).not.toThrow();
    const fallback = registerInvestSkill({ register() { throw new Error('taken'); } });
    // 失败时也必须给出一个可调用的 disposer：调用方会无条件地把它挂进清理链。
    expect(() => fallback()).not.toThrow();
    // 宿主抛的不一定是 Error（cordis 里也见过字符串），日志不能因此再炸一次。
    expect(() => registerInvestSkill({ register() { throw 'taken'; } })).not.toThrow();
  });

  it('正文里的动作名都在清单里能查到', async () => {
    const { readFile } = await import('node:fs/promises');
    // 动作分散在两个注册文件里：交易面 + 设置面。
    const sources = await Promise.all([
      readFile(new URL('../../src/host/trading/actions.ts', import.meta.url), 'utf8'),
      readFile(new URL('../../src/host/actions/settings.ts', import.meta.url), 'utf8'),
    ]);
    const source = sources.join('\n');
    const referenced = [...SKILL_CONTENT.matchAll(/"name":\s*"([a-z_]+\.[a-z_]+)"/g)]
      .map((match) => match[1] as string)
      // list_actions 不是注册的动作，它是对工具的起手式。
      .filter((name) => name !== 'list_actions');
    expect(referenced.length).toBeGreaterThan(5);
    for (const name of referenced) {
      expect(source).toContain(`name: '${name}'`);
    }
  });
});
