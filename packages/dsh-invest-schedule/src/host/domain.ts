/**
 * 自动化任务的 domain 声明。
 *
 * 一个 domain、两张表、`per-record`:
 *  · `tasks` —— 一条任务一个文档;数量少、读多写少;
 *  · `runs` —— 一次执行一个文档;会随运行增长,由服务按任务裁剪。
 *
 * 两张表共享同一条写链,于是“先写 run、再改 task”的落盘顺序是确定的。
 * 宿主 domain 层不提供跨表事务,全序是它能给的最强保证。
 *
 * 版本只增不改:当前 schema 必须能解码所有已存行;新增字段必须是 optional 并在读取时
 * 归一化。bump 版本前先加 `compatibleVersions` 或完整迁移,否则表现是“旧数据打不开”。
 *
 * @module dsh-invest-schedule/host/domain
 */

import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain';
import {
  SCHEDULE_DOMAIN_NAME,
  SCHEDULE_DOMAIN_VERSION,
  runSchema,
  taskSchema,
  type ScheduleRun,
  type ScheduleTask,
} from '../shared/schedule.ts';

/** 自动化任务的 domain。 */
export const scheduleDomain = defineDomain({
  name: SCHEDULE_DOMAIN_NAME,
  version: SCHEDULE_DOMAIN_VERSION,
  layout: 'per-record',
  tables: {
    tasks: domainTable<string, ScheduleTask>(taskSchema),
    runs: domainTable<string, ScheduleRun>(runSchema),
  },
});

/** domain 的类型。 */
export type ScheduleDomain = typeof scheduleDomain;
