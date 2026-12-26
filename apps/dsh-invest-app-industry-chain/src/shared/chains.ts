// 坐标以工艺方向为第一轴。窄屏将整条链转为自上而下阅读，模型与标牌保持正向。
export type Language = 'zh' | 'en';
export type Text = Record<Language, string>;
export type Material = 'lc' | 'cu' | 'al' | 'ag' | 'ps' | 'si';
export interface Company {
  symbol: string;
  name: Text;
}
export type Product =
  | 'lithium'
  | 'copper'
  | 'cathode'
  | 'foil'
  | 'electrolyte'
  | 'battery'
  | 'car'
  | 'storage'
  | 'silicon'
  | 'poly'
  | 'wafer'
  | 'silver'
  | 'cell'
  | 'glass'
  | 'module'
  | 'solar'
  | 'ore'
  | 'aluminium'
  | 'wire'
  | 'cable'
  | 'transformer'
  | 'tower'
  | 'grid';
export interface Station {
  id: Product;
  name: Text;
  note: Text;
  x: number;
  y: number;
  inputs: Product[];
  firms: Company[];
  commodity?: Material;
}
export interface Chain {
  id: string;
  name: Text;
  focus: Product;
  nodes: Station[];
}
export interface Focus {
  chain: string;
  node: Product;
}
export const text = (zh: string, en: string): Text => ({ zh, en });
function firm(code: string, zh: string, en: string): Company {
  return { symbol: (code.startsWith('6') ? 'sh' : 'sz') + code, name: text(zh, en) };
}
function node(
  id: Product,
  name: Text,
  x: number,
  y: number,
  inputs: Product[],
  firms: Company[],
  note: Text,
  commodity?: Material,
): Station {
  return { id, name, x, y, inputs, firms, note, commodity };
}
const copper = (x: number, y: number, inputs: Product[] = []) =>
  node(
    'copper',
    text('阴极铜', 'Copper'),
    x,
    y,
    inputs,
    [firm('600362', '江西铜业', 'Jiangxi Copper'), firm('000630', '铜陵有色', 'Tongling')],
    text(
      '精炼铜是铜箔和线材的原料。观察铜价之外，还要看冶炼加工费。',
      'Refined copper feeds foil and wire production. Track smelting charges alongside copper prices.',
    ),
    'cu',
  );
const aluminium = node(
  'aluminium',
  text('电解铝', 'Aluminium'),
  0,
  1.85,
  [],
  [firm('601600', '中国铝业', 'Chalco'), firm('000807', '云铝股份', 'Yunnan Al')],
  text(
    '铝导线重量轻，适合长距离架空线路。电力成本影响电解铝的供给。',
    'Lightweight aluminium is used in overhead lines. Power costs affect smelter supply.',
  ),
  'al',
);

export const battery: Chain = {
  id: 'battery',
  name: text('动力电池', 'Batteries'),
  focus: 'battery',
  nodes: [
    node(
      'lithium',
      text('碳酸锂', 'Li₂CO₃'),
      0,
      0.18,
      [],
      [firm('002460', '赣锋锂业', 'Ganfeng'), firm('002466', '天齐锂业', 'Tianqi')],
      text(
        '锂盐进入正极材料。观察库存与长协定价，判断现货变动传到电芯的时滞。',
        'Lithium salts feed cathodes. Inventories and contract reset dates influence cost pass-through.',
      ),
      'lc',
    ),
    copper(0, 1.76),
    node(
      'cathode',
      text('磷酸铁锂', 'LFP'),
      1,
      0,
      ['lithium'],
      [firm('300769', '德方纳米', 'Dynanonic'), firm('301358', '湖南裕能', 'Yuneng')],
      text(
        '正极材料储存和释放锂离子。关注锂盐采购价、加工费和产线利用率。',
        'Cathodes store and release lithium ions. Watch salt costs, processing fees and line utilisation.',
      ),
    ),
    node(
      'electrolyte',
      text('电解液', 'Electrolyte'),
      0.91,
      1,
      [],
      [firm('002709', '天赐材料', 'Tinci'), firm('300037', '新宙邦', 'Capchem')],
      text(
        '电解液在两极间传输离子，溶质、溶剂与添加剂共同影响成本。',
        'Electrolyte carries ions between electrodes. Salts, solvents and additives shape its cost.',
      ),
    ),
    node(
      'foil',
      text('锂电铜箔', 'Copper foil'),
      1,
      2,
      ['copper'],
      [firm('688388', '嘉元科技', 'Jiayuan'), firm('600110', '诺德股份', 'Nuode')],
      text(
        '薄铜箔用作负极集流体。铜价之外，关注薄化良率和加工费。',
        'Thin copper foil collects current at the anode. Check production yield and conversion fees.',
      ),
    ),
    node(
      'battery',
      text('锂电池', 'Li-ion cells'),
      2,
      1,
      ['cathode', 'electrolyte', 'foil'],
      [
        firm('300750', '宁德时代', 'CATL'),
        firm('300014', '亿纬锂能', 'EVE Energy'),
        firm('002074', '国轩高科', 'Gotion'),
      ],
      text(
        '电芯成组后用于汽车和储能。原料降价能否留在毛利中，取决于库存周转和下游议价。',
        'Cells form packs for vehicles and storage. Inventory turns and customer pricing determine how much of a cost decline reaches margins.',
      ),
    ),
    node(
      'car',
      text('新能源汽车', 'EVs'),
      3,
      0.22,
      ['battery'],
      [firm('002594', '比亚迪', 'BYD'), firm('601633', '长城汽车', 'GWM')],
      text(
        '观察销量、单车带电量和车型结构，拆分整车需求对电池出货的拉动。',
        'Separate vehicle sales, battery capacity per vehicle and model mix when estimating cell demand.',
      ),
    ),
    node(
      'storage',
      text('储能系统', 'Storage'),
      3,
      1.78,
      ['battery'],
      [firm('300274', '阳光电源', 'Sungrow'), firm('688063', '派能科技', 'Pylontech')],
      text(
        '储能集成电池、变流和温控系统。区分中标、交付、并网和回款。',
        'Storage integrates cells, converters and cooling. Separate orders, delivery, grid connection and payment.',
      ),
    ),
  ],
};
export const solar: Chain = {
  id: 'solar',
  name: text('光伏', 'Solar'),
  focus: 'module',
  nodes: [
    node(
      'silicon',
      text('工业硅', 'Silicon'),
      0,
      0.15,
      [],
      [firm('603260', '合盛硅业', 'Hoshine')],
      text(
        '工业硅提纯后进入多晶硅环节。电价、来水和开炉率会影响供应。',
        'Silicon metal is purified into polysilicon. Watch power prices and furnace utilisation.',
      ),
      'si',
    ),
    node(
      'poly',
      text('多晶硅', 'Polysilicon'),
      0.95,
      0,
      ['silicon'],
      [firm('600438', '通威股份', 'Tongwei'), firm('688303', '大全能源', 'Daqo')],
      text(
        '高纯硅料用于拉晶。观察库存、开工率与不同品质硅料的价差。',
        'High-purity feedstock goes into crystal growth. Watch inventories, utilisation and grade spreads.',
      ),
      'ps',
    ),
    node(
      'wafer',
      text('硅片', 'Wafers'),
      1.95,
      0.08,
      ['poly'],
      [firm('002129', 'TCL 中环', 'TCL Zhonghuan'), firm('601012', '隆基绿能', 'LONGi')],
      text(
        '单晶硅棒切成薄片。薄片化可降低硅耗，碎片率也会改变成本。',
        'Ingots are sliced into wafers. Thinner wafers save silicon but breakage affects yield.',
      ),
    ),
    node(
      'silver',
      text('银浆', 'Silver paste'),
      0,
      1.22,
      [],
      [firm('688503', '聚和材料', 'Juhe'), firm('300842', '帝科股份', 'DKEM')],
      text(
        '银浆形成电池电极。沪银仅代表原料银价，需结合每瓦银耗和加工费。',
        'Paste forms cell contacts. Silver futures reflect raw metal only. Check silver use per watt and processing fees.',
      ),
      'ag',
    ),
    node(
      'cell',
      text('电池片', 'PV cells'),
      1.42,
      1.08,
      ['wafer', 'silver'],
      [firm('600732', '爱旭股份', 'AIKO'), firm('300118', '东方日升', 'Risen')],
      text(
        '硅片加工成发电单元。转换效率和良率共同决定每瓦制造成本。',
        'Wafers become generating cells. Conversion efficiency and yield drive cost per watt.',
      ),
    ),
    node(
      'glass',
      text('光伏玻璃', 'Solar glass'),
      0.45,
      2,
      [],
      [firm('601865', '福莱特', 'Flat Glass'), firm('600586', '金晶科技', 'Jinjing')],
      text(
        '玻璃保护电池片。关注双玻组件渗透率、玻璃厚度与燃料价格。',
        'Glass protects cells. Track dual-glass adoption, glass thickness and fuel costs.',
      ),
    ),
    node(
      'module',
      text('组件', 'Modules'),
      2.2,
      1.92,
      ['cell', 'glass'],
      [firm('688223', '晶科能源', 'JinkoSolar'), firm('688599', '天合光能', 'Trina Solar')],
      text(
        '电池片串联封装成组件。留意出货量、每瓦售价与渠道库存。',
        'Cells are interconnected and laminated. Compare shipments, prices per watt and channel inventories.',
      ),
    ),
    node(
      'solar',
      text('光伏电站', 'Solar farms'),
      3,
      1,
      ['module'],
      [firm('000591', '太阳能', 'CECEP Solar'), firm('600905', '三峡能源', 'CTG Renewables')],
      text(
        '组件接入逆变器并网。装机量、利用小时和结算电价决定发电收入。',
        'Inverters connect arrays to the grid. Capacity, generation hours and realised tariffs drive revenue.',
      ),
    ),
  ],
};
export const grid: Chain = {
  id: 'grid',
  name: text('输配电', 'Power grid'),
  focus: 'transformer',
  nodes: [
    node(
      'ore',
      text('铜矿', 'Copper ore'),
      0,
      0,
      [],
      [firm('601899', '紫金矿业', 'Zijin'), firm('603993', '洛阳钼业', 'CMOC')],
      text(
        '铜精矿经冶炼和精炼制成阴极铜。矿石品位和回收率影响产量。',
        'Concentrate is smelted and refined to cathode. Ore grade and recovery affect output.',
      ),
    ),
    copper(0.87, 0.2, ['ore']),
    aluminium,
    node(
      'wire',
      text('电磁线', 'Magnet wire'),
      1.78,
      0,
      ['copper'],
      [firm('002533', '金杯电工', 'Gold Cup'), firm('600577', '精达股份', 'Jingda')],
      text(
        '绝缘绕组线用于变压器。铜价变动会影响营运资金占用。',
        'Insulated winding wire feeds transformers. Copper prices affect working capital.',
      ),
    ),
    node(
      'cable',
      text('电力电缆', 'Cables'),
      1.48,
      1.02,
      ['copper', 'aluminium'],
      [firm('600869', '远东股份', 'Far East'), firm('002498', '汉缆股份', 'Hanhe')],
      text(
        '铜芯与铝芯电缆服务不同场景。观察招标量、金属联动条款与回款。',
        'Copper and aluminium cables serve different uses. Track tenders, indexation clauses and collections.',
      ),
    ),
    node(
      'transformer',
      text('变压器', 'Transformer'),
      2.85,
      0.2,
      ['wire'],
      [firm('600089', '特变电工', 'TBEA'), firm('600550', '保变电气', 'BTW')],
      text(
        '变压器通过绕组改变电压。比较铜价、硅钢成本与订单交付时间。',
        'Windings transform voltage. Compare copper and electrical steel costs with order lead times.',
      ),
    ),
    node(
      'tower',
      text('架空线路', 'Power lines'),
      1.52,
      2,
      ['aluminium'],
      [firm('002545', '东方铁塔', 'Orient Tower'), firm('601700', '风范股份', 'Fengfan')],
      text(
        '架空导线与铁塔构成输电线路。线路长度和电压等级影响材料用量。',
        'Conductors and towers form transmission lines. Length and voltage influence material use.',
      ),
    ),
    node(
      'grid',
      text('电网系统', 'Grid'),
      3,
      1.7,
      ['cable', 'transformer', 'tower'],
      [firm('600406', '国电南瑞', 'NARI'), firm('000400', '许继电气', 'XJ Electric')],
      text(
        '一次设备与保护控制系统协同运行。关注电网投资、招标批次与验收节奏。',
        'Primary equipment works with control and protection systems. Track grid investment, tenders and acceptance.',
      ),
    ),
  ],
};
export const chains = [battery, solar, grid];
export const companies = (chain: Chain) => chain.nodes.flatMap((n) => n.firms);
export function adjacent(chain: Chain, n: Station) {
  return chain.nodes.filter((other) => n.inputs.includes(other.id) || other.inputs.includes(n.id));
}
