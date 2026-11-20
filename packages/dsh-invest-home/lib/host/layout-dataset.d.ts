/**
 * `dsh-invest-home:layout` —— 布局的**控制 dataset**。
 *
 * 浏览器不通过 HTTP 读布局,而是订阅这条 dataset:核心的 hub 对 `control: true` 只走
 * provider 的 `subscribe`,不轮询、不缓存(0 地板 / 0 TTL),所以「别人改了布局」与
 * 「我自己保存成功」都靠同一条推送到达每个页面。
 *
 * 三条细节决定它能不能用:
 *
 * 1. **注册即首帧。** 读是异步的,但订阅一建立就把当前快照 emit 出去,页面不必等第一次
 *    变更(否则打开发现面会先空着,直到有人动一下布局)。
 * 2. **先挂监听再读。** 若先读后挂,读与挂之间发生的写会被漏掉;反过来只是可能多推一帧
 *    (读到的 revision 更旧、下一帧更新的覆盖它),不会丢。
 * 3. **读取串行化。** 连续变更会按顺序读、按顺序 emit,revision 不倒退;同一时刻只排一次
 *    读,狂点保存不会把 DB 读成风暴。
 *
 * @module dsh-invest-home/host/layout-dataset
 */
import type { DatasetProvider } from 'dsh-invest';
import type { InvestHomeCardsService } from './registry.ts';
/** 控制 dataset 的 id:插件名下唯一,页面与 agent 都按它订阅。 */
export declare const LAYOUT_DATASET_ID = "dsh-invest-home:layout";
/**
 * 把卡片服务投影成布局控制 dataset。
 * @param service - 宿主卡片服务。
 * @returns 带 `read` 与 `subscribe` 的控制 provider(可直接 `ctx.invest.provideDataset`)。
 */
export declare function createLayoutDataset(service: InvestHomeCardsService): DatasetProvider;
