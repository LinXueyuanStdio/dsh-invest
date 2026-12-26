import type { CatalogHitRow } from 'dsh-invest';
import type { Chain, Station } from './shared/chains.ts';
import { chipSections } from './shared/chips.ts';
import type { Candidate, Match } from './shared/discovery.ts';

// 行业大类只圈定候选池。具体工艺只匹配产品词或名字，并保留命中的原词。
const topics: Record<string, string> = {
  semiconductor: '半导体|半導體|半導体|반도체|semiconductor|microelectronics|集成电路|積體電路|파운드리',
  battery: '锂电池|动力电池|新能源电池|鋰電池|二次電池|이차전지|2차전지|배터리|battery|lithium',
  solar: '光伏设备|太陽能|太阳能|太陽電池|태양광|solar|photovoltaic',
  grid: '输配电|配电网|电网设备|電力機器|전력기기|power grid|power transmission|electric power',
  humanoid: '人形机器人|机器人|機器人|ロボット|로봇|robotic|humanoid|协作机器人',
};
export const indices: Record<string, string[]> = {
  semiconductor: ['931865', '931743'],
  battery: ['931719'],
  solar: ['931151'],
  grid: ['931994'],
  humanoid: ['932438'],
};
const vocabulary: Record<string, string> = {
  ip: 'processor IP|반도체 IP|处理器IP',
  eda: '电子设计自动化|EDA software|설계 자동화',
  mask: 'photomask|光掩模|フォトマスク|포토마스크',
  design: '芯片设计|IC design|팹리스|비메모리 설계',
  chem: '特种气体|特氣|特殊ガス|특수가스|specialty gases',
  poly: '多晶硅|polysilicon|폴리실리콘',
  resist: 'photoresist|光刻胶|光阻劑|감광액|포토레지스트',
  substrate: '실리콘 웨이퍼|실리콘웨이퍼|silicon wafer|シリコンウェーハ|硅晶圆',
  lithography: '노광장비|lithography system|光刻机|露光装置',
  etch: '식각장비|식각 장비|etch system|刻蚀设备',
  deposit: '화학증착장비|증착장비|CVD equipment|薄膜沉积',
  inspect: '반도체 검사장비|반도체검사장비|결함 검사장비|wafer inspection|晶圆检测',
  fab: '파운드리|晶圆代工|晶圓代工|wafer foundry',
  memory: 'HBM|high bandwidth memory|고대역폭',
  probe: '프로브 카드|프로브카드|probe card|웨이퍼 테스트|探针卡',
  carrier: '封装载板|封裝載板|IC substrate|패키지기판',
  bond: '본딩장비|die bonder|键合机',
  package: '반도체 패키징|advanced packaging|先进封装|先進封裝',
  test: '반도체 테스트|반도체테스트|半导体测试|semiconductor test',
  server: 'AI server|AI服务器|AI伺服器',
  cloud: '云计算|cloud computing|클라우드',
  brine: '盐湖提锂|lithium brine',
  ore: '铜矿|copper mining|铜业',
  lithium: '碳酸锂|氢氧化锂|lithium carbonate|수산화리튬',
  anode: '负极材料|음극재|anode material',
  graphite: 'graphite|石墨矿|흑연',
  cathode: '正极材料|양극재|cathode material',
  foil: '铜箔|銅箔|동박|copper foil',
  salt: '六氟磷酸锂|LiPF6',
  separator: '隔膜|분리막|battery separator',
  electrolyte: '电解液|전해액|electrolyte',
  formation: '化成设备|formation equipment',
  coating: '涂布机|코팅기|electrode coater',
  battery: '리튬이온전지|리튬이온배터리|lithium-ion batter|锂离子电池|鋰離子電池',
  bms: 'battery management|电池管理|배터리 관리',
  pack: '배터리팩|battery pack|电池包',
  storage: '储能系统|energy storage|에너지저장',
  car: 'electric vehicle|电动汽车|전기자동차',
  recycling: '폐배터리|battery recycling|电池回收',
  silicon: '工业硅|metallic silicon',
  silverOre: 'silver mining|银矿',
  soda: '纯碱|soda ash',
  silver: '银浆|silver paste|은 페이스트',
  glass: '光伏玻璃|solar glass',
  crystal: '单晶炉|crystal grower',
  diamond: '金刚线|diamond wire',
  film: '光伏胶膜|EVA film',
  wafer: '光伏硅片|solar wafer',
  tools: '光伏设备|solar equipment',
  frame: '光伏边框|solar frame',
  cell: 'solar cell|太陽電池|태양전지|太阳能电池',
  inverter: '逆变器|逆變器|inverter|인버터',
  tracker: '跟踪支架|solar tracker',
  module: '光伏组件|solar module|태양광 모듈',
  epc: '光伏工程|solar EPC',
  solar: '太阳能电站|solar power|태양광발전',
  copper: '铜业|铜材|copper products|동제품',
  aluminium: '铝业|aluminium smelt|aluminum smelt|알루미늄판|알루미늄합금|알루미늄선|알루미늄압출',
  bauxite: 'bauxite|铝土矿',
  steel: '钢材|钢铁|steel|철강',
  wire: '绕组线|磁线|magnet wire|漆包线',
  insulation: '绝缘材料|insulating material',
  cable: '电力电缆|電力電纜|power cable|전력케이블|전력선',
  tower: '输电铁塔|transmission tower|송전철탑',
  transformer: '变压器|變壓器|transformer|변압기',
  switchgear: '开关柜|switchgear|配電盤|개폐기',
  relay: '继电器|계전기|protective relay',
  powerChip: '功率半导体|전력반도체|power semiconductor|IGBT',
  hvdc: 'HVDC|直流输电',
  substation: '变电站|substation',
  transmit: '输电|power transmission|송전',
  meter: '电表|smart meter|스마트미터',
  grid: '智能电网|smart grid',
  distribution: '配电|电力供应|power distribution',
  charging: '充电桩|EV charger|전기차 충전',
  dispatch: '调度自动化|grid control',
  rare: 'rare earth|稀土|희토류',
  magnet: '永磁|permanent magnet|영구자석',
  frameBody: '轻量化|lightweight frame',
  motor: '伺服电机|servo motor|서보모터',
  bearing: '轴承|軸承|bearing|베어링',
  reducer: '减速器|減速機|감속기|gear reducer',
  screw: '丝杠|丝杆|ball screw|滚珠螺杆|볼스크류',
  driver: '伺服驱动|servo drive',
  encoder: '编码器|encoder|엔코더',
  linear: '直线执行器|linear actuator',
  rotary: '关节模组|rotary actuator',
  force: '力传感器|force sensor|扭矩传感器',
  vision: '机器视觉|machine vision|머신비전',
  imu: '惯性传感器|惯性测量|inertial sensor',
  compute: 'edge computing|边缘计算',
  simulation: '机器人仿真|robot simulation',
  control: '运动控制|motion control|모션제어',
  hand: '灵巧手|robotic hand',
  humanoid: '人形机器人|humanoid robot|휴머노이드',
  factory: '工业机器人|工业自动化|산업용 로봇|산업용로봇|industrial robot',
};
// 同一产品在不同分图中共用多语言词表，避免切换工序后丢失命中。
const termsById = new Map<string, Set<string>>();
for (const n of chipSections.flatMap((c) => c.nodes)) {
  const list = termsById.get(n.id) ?? new Set<string>();
  for (const term of n.terms?.split('|') ?? []) if (term) list.add(term);
  termsById.set(n.id, list);
}
const words = (n: Station) =>
  termsById.has(n.id) ? [...termsById.get(n.id)!] : (vocabulary[n.id] ?? '').split('|').filter(Boolean);
export const topicOf = (c: Chain) => c.parent ?? c.id;
export function phrases(chain: Chain) {
  return [...new Set([...(topics[topicOf(chain)] ?? '').split('|'), ...chain.nodes.flatMap(words)])].filter(
    (t) => t.length >= 3,
  );
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
// ASCII 缩写按独立单词匹配，同时允许韩文和汉字直接跟在缩写后面。
const shortTerms = new Map<string, RegExp>();
function includesTerm(body: string, term: string) {
  const t = normalize(term);
  if (!/^[a-z0-9]{2,5}$/.test(t)) return body.includes(t);
  const re = shortTerms.get(t) ?? new RegExp('(?:^|[^a-z0-9])' + t + '(?![a-z0-9])');
  shortTerms.set(t, re);
  return re.test(body);
}
export function matchRoles(chain: Chain, row: Pick<CatalogHitRow, 'name' | 'products' | 'aliases'>) {
  // 运输盒、专用夹具等配套品不能直接归到它所承载的产品。
  const products = normalize(row.products ?? '')
    .replace(/포토마스크용 케이스/g, '')
    .replace(/반도체\s*테스트(?=\s*핸들러)/g, '테스트');
  const name = normalize([row.name, row.aliases].join(' '));
  const matches: Match[] = [];
  for (const n of chain.nodes) {
    const terms = words(n);
    const inProduct = terms.find((t) => includesTerm(products, t));
    const term = inProduct ?? terms.find((t) => includesTerm(name, t));
    if (term) matches.push({ node: n.id, term, kind: inProduct ? 'products' : 'name' });
  }
  return matches;
}

// 中证成分与目录共用交易所身份。缺失交易所的旧快照才按原有代码段回退。
export function mainlandSymbol(t: string, exchange?: string) {
  if (!/^\d{6}$/.test(t)) return;
  if (exchange?.includes('上海') || exchange === 'SSE') return 'sh' + t;
  if (exchange?.includes('深圳') || exchange === 'SZSE') return 'sz' + t;
  if (exchange?.includes('北京') || exchange === 'BSE') return 'bj' + t;
  if (/^[603]\d{5}$/.test(t)) return (t.startsWith('6') ? 'sh' : 'sz') + t;
  if (/^[489]\d{5}$/.test(t)) return 'bj' + t;
}

export function symbolOf(row: CatalogHitRow) {
  const t = row.ticker;
  if (
    row.type === 'etf' ||
    row.market !== 'stock' ||
    row.status === 'delisted' ||
    /\b(etfs?|etn|fund|warrants?|preferred|debentures?|rights|units?)\b/i.test(row.name ?? '')
  )
    return;
  if (row.venue === 'finnhub' || row.venue === 'fmp') return /^[A-Z][A-Z0-9-]{0,10}$/.test(t) ? t : undefined;
  if (row.venue === 'longbridge' && t.endsWith('.US')) return t.slice(0, -3);
  if (row.venue === 'krx') {
    if (row.exchange === '코스닥') return t + '.KQ';
    if (row.exchange === '유가') return t + '.KS';
    if (row.exchange === '코넥스') return t + '.KONEX';
    return;
  }
  if (row.venue === 'jpx') return t + '.T';
  if (row.venue === 'twse') return t + '.TW';
  if (row.venue === 'nse') return t + '.NS';
  if (row.venue === 'tencent' || row.venue.startsWith('tushare.')) {
    return mainlandSymbol(t, row.exchange);
  }
  if (row.venue.startsWith('yahoo.')) return t;
}
export function classify(chain: Chain, row: CatalogHitRow): Candidate | undefined {
  const symbol = symbolOf(row);
  if (!symbol) return;
  const matches = matchRoles(chain, row);
  const body = normalize([row.name, row.aliases, row.industry, row.products].join(' '));
  const topic = topicOf(chain);
  const byCode = topic === 'semiconductor' && row.venue === 'twse' && row.industryCode === '24';
  if (!byCode && !matches.length && !topics[topic]?.split('|').some((s) => body.includes(normalize(s)))) return;
  const { venue, ticker, market, name, status, products, industry, industryCode, isin, exchange, aliases } = row;
  return {
    symbol,
    matches,
    listing: { venue, ticker, market, name, status, products, industry, industryCode, isin, exchange, aliases },
  };
}
