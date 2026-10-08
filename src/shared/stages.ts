/**
 * 投资全生命周期的领域模型 —— **双半共享的单一真源**。
 *
 * host 半(`src/index.ts`)用它提供 /dsh-invest/stages;浏览器半
 * (`src/client/invest-page.tsx`)用它渲染右侧栏。两半都从这一个文件 import,
 * 所以阶段表不可能漂移。
 *
 * 这里刻意**只有类型与静态数据**:没有 IO、没有宿主依赖,因此它既能被 node20 的
 * ESM 产物内联,也能被浏览器产物内联。
 * @module dsh-invest/shared/stages
 */

/** 投资全生命周期的一个阶段。 */
export interface LifecycleStage {
  /** 稳定 id(路由 / 界面都按它引用,不要改)。 */
  id: string;
  /** 阶段显示名(中文)。 */
  title: string;
  /** 英文短名(工具链、文件名用)。 */
  slug: string;
  /** 这个阶段要回答的核心问题。 */
  question: string;
  /** 这个阶段的产出物。 */
  artifacts: readonly string[];
  /** 这个阶段最常踩的坑。 */
  pitfalls: readonly string[];
}

/**
 * 四个阶段。顺序有意义:它既是界面的展示顺序,也是推进顺序。
 *
 * 每个阶段都同时给出 `artifacts`(该产出什么)与 `pitfalls`(常见错误)——
 * 这是投资流程里最容易丢的两端:只记动作不记产出,流程会退化成仪式;
 * 只记产出不记错误,同类亏损会重复发生。
 *
 * 为什么「决策 / 建仓 / 持有」合成一个 `trade`:它们是**同一个动作的三个时点**——
 * 下判断、把判断变成仓位、看着仓位走。拆成三段会让人以为换了一个阶段就可以
 * 重新决定一次,而实际上「计划外的追高」正是从这种错觉里来的。合成一段之后,
 * 一段之内必须同时交代买入理由、失效条件与跟踪清单,这也是它 `artifacts`/`pitfalls`
 * 比另外三段长的原因:被合并的两段内容都还在,只是不再假装它们是独立的关卡。
 */
export const LIFECYCLE_STAGES: readonly LifecycleStage[] = [
  {
    id: 'discover',
    title: '发现',
    slug: 'discover',
    question: '哪些标的值得进入观察范围?',
    artifacts: ['观察池', '线索来源', '初筛规则'],
    pitfalls: ['把「听过」当「研究过」', '观察池只进不出'],
  },
  {
    id: 'research',
    title: '研究',
    slug: 'research',
    question: '它的生意是什么,值多少钱?',
    artifacts: ['基本面笔记', '行业对比', '估值区间'],
    pitfalls: ['只找支持自己结论的证据', '估值给单点数字而不是区间'],
  },
  {
    id: 'trade',
    title: '交易',
    slug: 'trade',
    question: '买不买、买多少、什么价格买,买入之后什么时候认错?',
    artifacts: [
      '买入理由与失效条件',
      '目标仓位',
      '分批计划',
      '成交记录与持仓成本',
      '跟踪清单',
      '再平衡记录',
    ],
    pitfalls: [
      '没写清「什么情况下认错」',
      '仓位由情绪而不是风险决定',
      '一次性满仓',
      '计划外的追高',
      '把波动当逻辑变化',
      '只在上涨时看账户',
    ],
  },
  {
    id: 'review',
    title: '复盘',
    slug: 'review',
    question: '赚赔来自判断还是运气?下次改什么?',
    artifacts: ['归因记录', '错误清单', '规则修订'],
    pitfalls: ['只看结果不看过程', '复盘完不落成规则'],
  },
];

/** 本预览版本的对外身份(界面与 health 都用它,避免两处各写一遍)。 */
export const INVEST_IDENTITY = {
  name: 'dsh-invest',
  version: '0.1.0',
  tagline: '投资全生命周期',
} as const;
