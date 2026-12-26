// 每列按屏幕顺序排列。inputs 才是工艺边，列顺序不代表独家供应或合同。
export const processes = [
  {
    id: 'battery',
    name: { zh: '动力电池', en: 'Batteries' },
    focus: 'battery',
    columns: [
      [
        {
          id: 'brine',
          name: { zh: '盐湖提锂', en: 'Brine' },
          inputs: [],
          symbols: ['ALB', 'SQM', 'sz000792'],
          note: {
            zh: '盐湖卤水浓度和回收率决定提锂成本，季节性影响供给。',
            en: 'Brine grade, recovery and seasonality affect lithium supply.',
          },
        },
        {
          id: 'ore',
          name: { zh: '铜矿', en: 'Copper ore' },
          inputs: [],
          symbols: ['sh601899', 'sh603993', 'FCX', 'SCCO'],
          note: {
            zh: '铜精矿经冶炼和精炼制成阴极铜。矿石品位和回收率影响产量。',
            en: 'Concentrate is smelted and refined to cathode. Ore grade and recovery affect output.',
          },
        },
        {
          id: 'graphite',
          name: { zh: '石墨材料', en: 'Graphite' },
          inputs: [],
          symbols: ['sh600516', 'sh603659', '5301.T'],
          note: {
            zh: '人造石墨成本对石油焦、电价和石墨化开工率敏感。',
            en: 'Coke, power and furnace utilisation drive synthetic graphite costs.',
          },
        },
      ],
      [
        {
          id: 'lithium',
          name: { zh: '碳酸锂', en: 'Li₂CO₃' },
          inputs: ['brine'],
          symbols: ['sz002460', 'sz002466', 'ALB', 'SQM'],
          note: {
            zh: '锂盐进入正极材料。观察库存与长协定价，判断现货变动传到电芯的时滞。',
            en: 'Lithium salts feed cathodes. Inventories and contract reset dates influence cost pass-through.',
          },
          commodity: 'lc',
        },
        {
          id: 'copper',
          name: { zh: '阴极铜', en: 'Copper' },
          inputs: ['ore'],
          symbols: ['sh600362', 'sz000630', '5713.T', 'SCCO'],
          note: {
            zh: '精炼铜是铜箔和线材的原料。观察铜价之外，还要看冶炼加工费。',
            en: 'Refined copper feeds foil and wire production. Track smelting charges alongside copper prices.',
          },
          commodity: 'cu',
        },
        {
          id: 'anode',
          name: { zh: '负极材料', en: 'Anodes' },
          inputs: ['graphite'],
          symbols: ['sh603659', 'sz000009', '003670.KS'],
          note: {
            zh: '比较石墨负极克容量、首效与硅基掺混对循环寿命的影响。',
            en: 'Compare capacity, initial efficiency and cycle life with silicon blends.',
          },
        },
      ],
      [
        {
          id: 'cathode',
          name: { zh: '磷酸铁锂', en: 'LFP' },
          inputs: ['lithium'],
          symbols: ['sz300769', 'sz301358', 'sz000009'],
          note: {
            zh: '正极材料储存和释放锂离子。关注锂盐采购价、加工费和产线利用率。',
            en: 'Cathodes store and release lithium ions. Watch salt costs, processing fees and line utilisation.',
          },
        },
        {
          id: 'foil',
          name: { zh: '锂电铜箔', en: 'Copper foil' },
          inputs: ['copper'],
          symbols: ['sh688388', 'sh600110', '5801.T', '5706.T'],
          note: {
            zh: '薄铜箔用作负极集流体。铜价之外，关注薄化良率和加工费。',
            en: 'Thin copper foil collects current at the anode. Check production yield and conversion fees.',
          },
        },
        {
          id: 'salt',
          name: { zh: '电解质锂盐', en: 'Li salts' },
          inputs: ['lithium'],
          symbols: ['sz002709', 'sz002407', '4005.T'],
          note: {
            zh: '六氟磷酸锂溶入溶剂传导锂离子。关注含氟原料与外售比。',
            en: 'Lithium salts enable ion transport. Compare fluorine costs and captive demand.',
          },
        },
      ],
      [
        {
          id: 'separator',
          name: { zh: '隔膜', en: 'Separator' },
          inputs: [],
          symbols: ['sz002812', 'sz300568', '3407.T', '3402.T'],
          note: {
            zh: '微孔膜隔开正负极。薄型化与涂覆影响单耗和良率。',
            en: 'Microporous films isolate electrodes. Thickness and coatings affect yield.',
          },
        },
        {
          id: 'coating',
          name: { zh: '极片涂布', en: 'Coating' },
          inputs: ['cathode', 'foil', 'anode'],
          symbols: ['sz300450', 'sh688499', 'sz300457'],
          note: {
            zh: '正负极浆料分别涂在铝箔和铜箔上。设备订单通常领先电芯放量。',
            en: 'Separate aluminium and copper electrodes are coated before cell assembly.',
          },
        },
        {
          id: 'electrolyte',
          name: { zh: '电解液', en: 'Electrolyte' },
          inputs: ['salt'],
          symbols: ['sz002709', 'sz300037', '4188.T'],
          note: {
            zh: '电解液在两极间传输离子，溶质、溶剂与添加剂共同影响成本。',
            en: 'Electrolyte carries ions between electrodes. Salts, solvents and additives shape its cost.',
          },
        },
      ],
      [
        {
          id: 'formation',
          name: { zh: '化成设备', en: 'Formation' },
          inputs: [],
          symbols: ['sz300450', 'sh688006'],
          note: {
            zh: '首次充放电建立界面膜。化成时长会影响产线吞吐。',
            en: 'Initial cycling forms interfacial films and affects throughput.',
          },
        },
        {
          id: 'battery',
          name: { zh: '锂电池', en: 'Li-ion cells' },
          inputs: ['coating', 'separator', 'electrolyte', 'formation'],
          symbols: ['sz300750', 'sz300014', 'sz002074', '373220.KS', '6752.T', '006400.KS'],
          note: {
            zh: '电芯成组后用于汽车和储能。原料降价能否留在毛利中，取决于库存周转和下游议价。',
            en: 'Cells form packs for vehicles and storage. Inventory turns and customer pricing determine how much of a cost decline reaches margins.',
          },
        },
        {
          id: 'bms',
          name: { zh: '电池管理', en: 'BMS' },
          inputs: [],
          symbols: ['TXN', 'ADI', 'IFX.DE'],
          note: {
            zh: '采集电压和温度，平衡电芯。比较监控通道数与安全冗余。',
            en: 'Voltage sensing, thermal monitoring and balancing protect cells.',
          },
        },
      ],
      [
        {
          id: 'pack',
          name: { zh: '电池包', en: 'Packs' },
          inputs: ['battery', 'bms'],
          symbols: ['sz002594', '096770.KS', '373220.KS'],
          note: {
            zh: '结构件和热管理决定成组效率，关注包级能量密度。',
            en: 'Structure and cooling affect pack-level energy density.',
          },
        },
        {
          id: 'storage',
          name: { zh: '储能系统', en: 'Storage' },
          inputs: ['battery', 'bms'],
          symbols: ['sz300274', 'sh688063', 'FLNC', 'TSLA'],
          note: {
            zh: '储能集成电池、变流和温控系统。区分中标、交付、并网和回款。',
            en: 'Storage integrates cells, converters and cooling. Separate orders, delivery, grid connection and payment.',
          },
        },
      ],
      [
        {
          id: 'car',
          name: { zh: '新能源汽车', en: 'EVs' },
          inputs: ['pack'],
          symbols: ['sz002594', 'sh601633', 'TSLA', '7203.T', 'BMW.DE', '005380.KS'],
          note: {
            zh: '观察销量、单车带电量和车型结构，拆分整车需求对电池出货的拉动。',
            en: 'Separate vehicle sales, battery capacity per vehicle and model mix when estimating cell demand.',
          },
        },
        {
          id: 'recycling',
          name: { zh: '电池回收', en: 'Recycling' },
          inputs: ['pack', 'storage'],
          symbols: ['sz002340', 'UMI.BR', 'sz002460'],
          note: {
            zh: '退役电池和边角料回收金属。比较回收率与金属价格。',
            en: 'Recovered metal value depends on yield, feedstock and metal prices.',
          },
        },
      ],
    ],
  },
  {
    id: 'solar',
    name: { zh: '光伏', en: 'Solar' },
    focus: 'module',
    columns: [
      [
        {
          id: 'silicon',
          name: { zh: '工业硅', en: 'Silicon' },
          inputs: [],
          symbols: ['sh603260', 'GSM', 'WCH.DE'],
          note: {
            zh: '工业硅提纯后进入多晶硅环节。电价、来水和开炉率会影响供应。',
            en: 'Silicon metal is purified into polysilicon. Watch power prices and furnace utilisation.',
          },
          commodity: 'si',
        },
        {
          id: 'silverOre',
          name: { zh: '银矿', en: 'Silver ore' },
          inputs: [],
          symbols: ['PAAS', 'sz000975'],
          note: {
            zh: '白银也来自伴生矿，供应会受其他金属采掘量牵动。',
            en: 'By-product supply links silver output to other metal mines.',
          },
        },
        {
          id: 'soda',
          name: { zh: '纯碱', en: 'Soda ash' },
          inputs: [],
          symbols: ['sz000822', 'sh600409'],
          note: {
            zh: '玻璃熔制使用纯碱降低熔化温度。观察纯碱库存。',
            en: 'Soda ash lowers glass melting temperatures. Watch inventories.',
          },
        },
      ],
      [
        {
          id: 'poly',
          name: { zh: '多晶硅', en: 'Polysilicon' },
          inputs: ['silicon'],
          symbols: ['sh600438', 'sh688303', 'WCH.DE'],
          note: {
            zh: '高纯硅料用于拉晶。观察库存、开工率与不同品质硅料的价差。',
            en: 'High-purity feedstock goes into crystal growth. Watch inventories, utilisation and grade spreads.',
          },
          commodity: 'ps',
        },
        {
          id: 'silver',
          name: { zh: '银浆', en: 'Silver paste' },
          inputs: ['silverOre'],
          symbols: ['sh688503', 'sz300842', '5713.T'],
          note: {
            zh: '银浆形成电池电极。沪银仅代表原料银价，需结合每瓦银耗和加工费。',
            en: 'Paste forms cell contacts. Silver futures reflect raw metal only. Check silver use per watt and processing fees.',
          },
          commodity: 'ag',
        },
        {
          id: 'glass',
          name: { zh: '光伏玻璃', en: 'Solar glass' },
          inputs: ['soda'],
          symbols: ['sh601865', 'sh600586', '0968.HK'],
          note: {
            zh: '玻璃保护电池片。关注双玻组件渗透率、玻璃厚度与燃料价格。',
            en: 'Glass protects cells. Track dual-glass adoption, glass thickness and fuel costs.',
          },
        },
      ],
      [
        {
          id: 'crystal',
          name: { zh: '单晶拉棒', en: 'Ingots' },
          inputs: ['poly'],
          symbols: ['sz300316', 'sh601012', 'sz002129'],
          note: {
            zh: '拉晶炉热场和坩埚寿命影响单炉产量。',
            en: 'Furnace design and crucible life determine output per run.',
          },
        },
        {
          id: 'diamond',
          name: { zh: '金刚线', en: 'Saw wire' },
          inputs: [],
          symbols: ['sz300861', 'sz300700'],
          note: {
            zh: '细线切割减少硅料损失，断线率会影响切片良率。',
            en: 'Finer diamond wire reduces kerf loss at the cost of breakage risk.',
          },
        },
        {
          id: 'film',
          name: { zh: '封装胶膜', en: 'Films' },
          inputs: [],
          symbols: ['sh603806', 'sh688680'],
          note: {
            zh: '胶膜保护电池片。比较树脂成本、透光率与耐候性。',
            en: 'Encapsulants protect cells. Track resin costs and durability.',
          },
        },
      ],
      [
        {
          id: 'wafer',
          name: { zh: '硅片', en: 'Wafers' },
          inputs: ['crystal', 'diamond'],
          symbols: ['sz002129', 'sh601012', '5483.TWO'],
          note: {
            zh: '单晶硅棒切成薄片。薄片化可降低硅耗，碎片率也会改变成本。',
            en: 'Ingots are sliced into wafers. Thinner wafers save silicon but breakage affects yield.',
          },
        },
        {
          id: 'tools',
          name: { zh: '电池设备', en: 'PV tools' },
          inputs: [],
          symbols: ['sz300724', 'sz300751'],
          note: {
            zh: '制绒、扩散与镀膜迭代带动改造需求。',
            en: 'Texturing, diffusion and deposition upgrades drive tool demand.',
          },
        },
        {
          id: 'frame',
          name: { zh: '铝材', en: 'Al products' },
          inputs: [],
          symbols: ['sz002532', 'sh601677'],
          note: {
            zh: '挤压铝材用于组件边框与安装结构，关注加工费。',
            en: 'Extrusions support panels and mounting systems.',
          },
        },
      ],
      [
        {
          id: 'cell',
          name: { zh: '电池片', en: 'PV cells' },
          inputs: ['wafer', 'silver', 'tools'],
          symbols: ['sh600732', 'sz300118', 'sh600438'],
          note: {
            zh: '硅片加工成发电单元。转换效率和良率共同决定每瓦制造成本。',
            en: 'Wafers become generating cells. Conversion efficiency and yield drive cost per watt.',
          },
        },
        {
          id: 'inverter',
          name: { zh: '逆变器', en: 'Inverter' },
          inputs: [],
          symbols: ['sz300274', 'S92.DE', 'ENPH', '2308.TW'],
          note: {
            zh: '直流转交流。集中式、组串式和微逆对应不同功率段。',
            en: 'DC conversion spans central, string and microinverter systems.',
          },
        },
        {
          id: 'tracker',
          name: { zh: '跟踪支架', en: 'Trackers' },
          inputs: ['frame'],
          symbols: ['NXT', 'ARRY', 'sh688408'],
          note: {
            zh: '支架跟踪太阳角度，发电增益需覆盖安装维护成本。',
            en: 'Additional generation must offset installation and service costs.',
          },
        },
      ],
      [
        {
          id: 'module',
          name: { zh: '组件', en: 'Modules' },
          inputs: ['cell', 'glass', 'film', 'frame'],
          symbols: ['sh688223', 'sh688599', 'CSIQ'],
          note: {
            zh: '电池片串联封装成组件。留意出货量、每瓦售价与渠道库存。',
            en: 'Cells are interconnected and laminated. Compare shipments, prices per watt and channel inventories.',
          },
        },
        {
          id: 'epc',
          name: { zh: '电站工程', en: 'Solar EPC' },
          inputs: ['module', 'tracker', 'inverter'],
          symbols: ['sh601669', 'LT.NS', 'sh601868'],
          note: {
            zh: '并网工期、融资和设备交付影响项目现金流。',
            en: 'Grid access and equipment deliveries affect project cash flow.',
          },
        },
      ],
      [
        {
          id: 'solar',
          name: { zh: '光伏电站', en: 'Solar farms' },
          inputs: ['epc'],
          symbols: ['sz000591', 'sh600905', 'NEE', 'IBE.MC', 'ADANIGREEN.NS'],
          note: {
            zh: '组件接入逆变器并网。装机量、利用小时和结算电价决定发电收入。',
            en: 'Inverters connect arrays to the grid. Capacity, generation hours and realised tariffs drive revenue.',
          },
        },
        {
          id: 'dispatch',
          name: { zh: '光储调度', en: 'Storage' },
          inputs: ['solar', 'inverter'],
          symbols: ['sz300274', 'FLNC'],
          note: {
            zh: '储能把部分日间发电移至晚峰，关注峰谷价差和效率。',
            en: 'Storage shifts midday power towards evening peaks. Track spreads and losses.',
          },
        },
      ],
    ],
  },
  {
    id: 'grid',
    name: { zh: '输配电', en: 'Power grid' },
    focus: 'transformer',
    columns: [
      [
        {
          id: 'ore',
          name: { zh: '铜矿', en: 'Copper ore' },
          inputs: [],
          symbols: ['sh601899', 'sh603993', 'FCX', 'SCCO'],
          note: {
            zh: '铜精矿经冶炼和精炼制成阴极铜。矿石品位和回收率影响产量。',
            en: 'Concentrate is smelted and refined to cathode. Ore grade and recovery affect output.',
          },
        },
        {
          id: 'bauxite',
          name: { zh: '铝土矿', en: 'Bauxite' },
          inputs: [],
          symbols: ['AA', 'sh601600'],
          note: {
            zh: '铝土矿经氧化铝精炼后进入电解工序。关注海运与矿石品位。',
            en: 'Refineries convert bauxite into alumina. Freight and grade matter.',
          },
        },
        {
          id: 'steel',
          name: { zh: '取向硅钢', en: 'Core steel' },
          inputs: [],
          symbols: ['sh600019', '5401.T'],
          note: {
            zh: '取向硅钢构成变压器铁芯，磁损关系到运行效率。',
            en: 'Grain-oriented steel limits transformer core losses.',
          },
        },
      ],
      [
        {
          id: 'copper',
          name: { zh: '阴极铜', en: 'Copper' },
          inputs: ['ore'],
          symbols: ['sh600362', 'sz000630', '5713.T', 'SCCO'],
          note: {
            zh: '精炼铜是铜箔和线材的原料。观察铜价之外，还要看冶炼加工费。',
            en: 'Refined copper feeds foil and wire production. Track smelting charges alongside copper prices.',
          },
          commodity: 'cu',
        },
        {
          id: 'aluminium',
          name: { zh: '电解铝', en: 'Aluminium' },
          inputs: ['bauxite'],
          symbols: ['sh601600', 'sz000807', 'AA', 'HINDALCO.NS'],
          note: {
            zh: '铝导线重量轻，适合长距离架空线路。电力成本影响电解铝的供给。',
            en: 'Lightweight aluminium is used in overhead lines. Power costs affect smelter supply.',
          },
          commodity: 'al',
        },
        {
          id: 'insulation',
          name: { zh: '绝缘材料', en: 'Insulation' },
          inputs: [],
          symbols: ['sh600517', 'sz002080'],
          note: {
            zh: '绝缘系统隔离带电部件，寿命受热老化和局放影响。',
            en: 'Heat and partial discharge affect insulation life.',
          },
        },
      ],
      [
        {
          id: 'wire',
          name: { zh: '电磁线', en: 'Magnet wire' },
          inputs: ['copper'],
          symbols: ['sz002533', 'sh600577', '5801.T'],
          note: {
            zh: '绝缘绕组线用于变压器。铜价变动会影响营运资金占用。',
            en: 'Insulated winding wire feeds transformers. Copper prices affect working capital.',
          },
        },
        {
          id: 'cable',
          name: { zh: '电力电缆', en: 'Cables' },
          inputs: ['copper', 'aluminium', 'insulation'],
          symbols: ['sh600869', 'sz002498', 'PRY.MI', 'NEX.PA', '5802.T'],
          note: {
            zh: '铜芯与铝芯电缆服务不同场景。观察招标量、金属联动条款与回款。',
            en: 'Copper and aluminium cables serve different uses. Track tenders, indexation clauses and collections.',
          },
        },
        {
          id: 'tower',
          name: { zh: '架空线路', en: 'Power lines' },
          inputs: ['aluminium', 'insulation'],
          symbols: ['sz002545', 'sh601700', 'KPIL.NS'],
          note: {
            zh: '架空导线与铁塔构成输电线路。线路长度和电压等级影响材料用量。',
            en: 'Conductors and towers form transmission lines. Length and voltage influence material use.',
          },
        },
      ],
      [
        {
          id: 'transformer',
          name: { zh: '变压器', en: 'Transformer' },
          inputs: ['wire', 'steel', 'insulation'],
          symbols: ['sh600089', 'sh600550', '6501.T', 'ENR.DE', '267260.KS'],
          note: {
            zh: '变压器通过绕组改变电压。比较铜价、硅钢成本与订单交付时间。',
            en: 'Windings transform voltage. Compare copper and electrical steel costs with order lead times.',
          },
        },
        {
          id: 'switchgear',
          name: { zh: '高压开关', en: 'Switchgear' },
          inputs: ['copper', 'insulation'],
          symbols: ['sh601179', 'sh600312', 'SU.PA', 'ETN'],
          note: {
            zh: '断路器与隔离开关保障故障切除，关注无氟替代进度。',
            en: 'Breakers isolate faults. Track alternatives to fluorinated gases.',
          },
        },
        {
          id: 'powerChip',
          name: { zh: '功率器件', en: 'Power chips' },
          inputs: [],
          symbols: ['IFX.DE', 'STMPA.PA', 'ON', 'sh688187'],
          note: {
            zh: '功率器件用于变流和逆变，耐压与损耗影响系统效率。',
            en: 'Voltage ratings and switching losses affect converter efficiency.',
          },
        },
      ],
      [
        {
          id: 'substation',
          name: { zh: '变电站', en: 'Substation' },
          inputs: ['transformer', 'switchgear'],
          symbols: ['SU.PA', '6501.T', 'sh600089'],
          note: {
            zh: '站内完成变压、开断和计量，关注工程验收节奏。',
            en: 'Stations transform voltage and provide metering and protection.',
          },
        },
        {
          id: 'hvdc',
          name: { zh: '直流换流', en: 'HVDC' },
          inputs: ['transformer', 'powerChip'],
          symbols: ['6501.T', 'ENR.DE', 'sz000400', 'sh600406'],
          note: {
            zh: '换流站连接交流网和直流线路。跟踪换流阀和换流变招标。',
            en: 'Converters link AC grids and DC lines. Track valve orders.',
          },
        },
        {
          id: 'relay',
          name: { zh: '继电保护', en: 'Protection' },
          inputs: [],
          symbols: ['sh600406', 'sz002028', 'SIE.DE'],
          note: {
            zh: '继保检测故障、联动断路器。关注数字化改造。',
            en: 'Relays detect faults and trip breakers.',
          },
        },
      ],
      [
        {
          id: 'transmit',
          name: { zh: '输电运营', en: 'Transmission' },
          inputs: ['tower', 'substation', 'hvdc', 'cable'],
          symbols: ['POWERGRID.NS', 'TRN.MI'],
          note: {
            zh: '长距离输电受跨区供需差与输电容量制约。',
            en: 'Transfer capacity limits flows between regions.',
          },
        },
        {
          id: 'meter',
          name: { zh: '智能电表', en: 'Metering' },
          inputs: [],
          symbols: ['sh601567', 'sz300360', 'ITRI'],
          note: {
            zh: '用电数据支撑计费和负荷预测，关注换表周期。',
            en: 'Meter data supports billing and load forecasts.',
          },
        },
      ],
      [
        {
          id: 'grid',
          name: { zh: '电网系统', en: 'Grid' },
          inputs: ['transmit', 'relay', 'meter'],
          symbols: ['sh600406', 'sz000400', 'SIE.DE', 'SU.PA'],
          note: {
            zh: '一次设备与保护控制系统协同运行。关注电网投资、招标批次与验收节奏。',
            en: 'Primary equipment works with control and protection systems. Track grid investment, tenders and acceptance.',
          },
        },
        {
          id: 'distribution',
          name: { zh: '配电运营', en: 'Distribution' },
          inputs: ['grid', 'transformer', 'cable'],
          symbols: ['ENEL.MI', 'IBE.MC', 'TATAPOWER.NS'],
          note: {
            zh: '配网将电力送到终端，分布式发电引入双向潮流。',
            en: 'Local generation creates two-way flows on distribution networks.',
          },
        },
        {
          id: 'charging',
          name: { zh: '充电网络', en: 'Charging' },
          inputs: ['distribution', 'powerChip'],
          symbols: ['sz300001', '2308.TW', 'TSLA'],
          note: {
            zh: '充电桩利用率和配网容量决定站点经济性。',
            en: 'Charger utilisation and network capacity shape station economics.',
          },
        },
      ],
    ],
  },
  {
    id: 'semiconductor',
    name: { zh: '半导体', en: 'Chips' },
    focus: 'fab',
    columns: [
      [
        {
          id: 'ip',
          name: { zh: '芯片 IP', en: 'Chip IP' },
          inputs: [],
          symbols: ['ARM', '3443.TW', 'SNPS'],
          note: {
            zh: '授权处理器架构、接口与存储单元，版税随出货而变化。',
            en: 'Licensing and unit royalties have different revenue drivers.',
          },
        },
        {
          id: 'eda',
          name: { zh: '设计软件', en: 'EDA' },
          inputs: [],
          symbols: ['CDNS', 'SNPS', 'SIE.DE', 'sz301269'],
          note: {
            zh: '设计、仿真与验证工具需适配代工厂工艺包。',
            en: 'Design and verification tools use foundry process kits.',
          },
        },
        {
          id: 'silicon',
          name: { zh: '工业硅', en: 'Silicon' },
          inputs: [],
          symbols: ['sh603260', 'GSM', 'WCH.DE'],
          note: {
            zh: '工业硅提纯后进入多晶硅环节。电价、来水和开炉率会影响供应。',
            en: 'Silicon metal is purified into polysilicon. Watch power prices and furnace utilisation.',
          },
          commodity: 'si',
        },
      ],
      [
        {
          id: 'design',
          name: { zh: '芯片设计', en: 'IC design' },
          inputs: ['ip', 'eda'],
          symbols: ['NVDA', 'AMD', '2454.TW', 'sh688041'],
          note: {
            zh: '架构与物理设计定稿后进入流片。比较研发投入与产品迭代。',
            en: 'Tape-out follows architecture and layout. Compare design cycles.',
          },
        },
        {
          id: 'chem',
          name: { zh: '电子特气', en: 'Fab gases' },
          inputs: [],
          symbols: ['AI.PA', 'LIN', 'sh688146'],
          note: {
            zh: '沉积、刻蚀和清洗使用高纯气体。杂质水平影响良率。',
            en: 'Purity matters in deposition, etching and cleaning.',
          },
        },
        {
          id: 'poly',
          name: { zh: '多晶硅', en: 'Polysilicon' },
          inputs: ['silicon'],
          symbols: ['sh600438', 'sh688303', 'WCH.DE', '4063.T'],
          note: {
            zh: '电子级硅对杂质控制要求更严。工业硅与多晶硅期货只作原料参考。',
            en: 'Electronic-grade feedstock requires tighter purity control. Futures are input references.',
          },
          commodity: 'ps',
        },
      ],
      [
        {
          id: 'mask',
          name: { zh: '光掩模', en: 'Masks' },
          inputs: ['design'],
          symbols: ['PLAB', '7912.T', 'sh688138'],
          note: {
            zh: '把版图转移到掩模，掩模缺陷会在曝光中重复。',
            en: 'Mask defects may repeat across exposures.',
          },
        },
        {
          id: 'resist',
          name: { zh: '光刻胶', en: 'Resists' },
          inputs: [],
          symbols: ['4186.T', '4063.T', 'sz300346'],
          note: {
            zh: '曝光与显影形成图案。材料需匹配波长和分辨率。',
            en: 'Exposure and development define patterns at a given wavelength.',
          },
        },
        {
          id: 'substrate',
          name: { zh: '硅晶圆', en: 'Si wafers' },
          inputs: ['poly'],
          symbols: ['3436.T', '4063.T', '6488.TWO', 'sh688126'],
          note: {
            zh: '电子级多晶硅拉晶、切片、抛光后成为晶圆。观察直径和缺陷密度。',
            en: 'Crystal growth, slicing and polishing yield wafers. Track defects.',
          },
        },
      ],
      [
        {
          id: 'lithography',
          name: { zh: '光刻系统', en: 'Lithography' },
          inputs: ['mask', 'resist'],
          symbols: ['ASML.AS', '7731.T', '7751.T'],
          note: {
            zh: '曝光系统把图案投到涂胶晶圆。不同设备覆盖不同工艺代际。',
            en: 'Scanners transfer patterns to resist. Tool generations differ.',
          },
        },
        {
          id: 'etch',
          name: { zh: '等离子刻蚀', en: 'Etch' },
          inputs: ['chem'],
          symbols: ['LRCX', '8035.T', 'sh688012'],
          note: {
            zh: '选择性移除材料以形成沟槽，关注深宽比和选择比。',
            en: 'Plasma removes selected material to form trenches.',
          },
        },
        {
          id: 'deposit',
          name: { zh: '薄膜沉积', en: 'Deposition' },
          inputs: ['chem'],
          symbols: ['AMAT', 'ASM.AS', 'sz002371'],
          note: {
            zh: '沉积介质或金属层，三维结构增加共形覆盖要求。',
            en: 'Three-dimensional devices require conformal films.',
          },
        },
      ],
      [
        {
          id: 'inspect',
          name: { zh: '检测量测', en: 'Metrology' },
          inputs: [],
          symbols: ['KLAC', '8035.T', 'sh688361'],
          note: {
            zh: '制程控制发现缺陷与套刻偏差。比较检测强度和良率爬坡。',
            en: 'Metrology detects alignment errors and defects.',
          },
        },
        {
          id: 'fab',
          name: { zh: '晶圆制造', en: 'Foundry' },
          inputs: ['design', 'substrate', 'lithography', 'etch', 'deposit', 'inspect'],
          symbols: ['2330.TW', '2303.TW', '005930.KS', 'sh688981'],
          note: {
            zh: '曝光、刻蚀和沉积反复进行。不同节点的产能利用率与晶圆价格差异很大。',
            en: 'Repeated patterning builds circuits. Capacity varies by process node.',
          },
        },
        {
          id: 'memory',
          name: { zh: '高带宽内存', en: 'HBM' },
          inputs: ['substrate', 'lithography', 'etch', 'deposit'],
          symbols: ['000660.KS', 'MU', '005930.KS'],
          note: {
            zh: '堆叠 DRAM 提供高带宽。关注堆叠层数与良率。',
            en: 'Stacked DRAM provides bandwidth. Track stack height and yield.',
          },
        },
      ],
      [
        {
          id: 'probe',
          name: { zh: '晶圆测试', en: 'Wafer test' },
          inputs: ['fab', 'memory'],
          symbols: ['FORM', '6857.T', 'TER', 'sh688200'],
          note: {
            zh: '探针卡将晶圆与测试机连接，先筛除不良裸片。',
            en: 'Probe cards connect testers to dies before assembly.',
          },
        },
        {
          id: 'carrier',
          name: { zh: '封装载板', en: 'IC substrate' },
          inputs: [],
          symbols: ['3037.TW', '8046.TW', '4062.T'],
          note: {
            zh: '载板连接封装与主板。面积、层数和布线密度影响成本。',
            en: 'Package substrates route signals to boards.',
          },
        },
        {
          id: 'bond',
          name: { zh: '键合设备', en: 'Bonding' },
          inputs: [],
          symbols: ['BESI.AS', '042700.KS', '0522.HK'],
          note: {
            zh: '键合对准精度与吞吐量影响堆叠成本。',
            en: 'Alignment and throughput influence stacking costs.',
          },
        },
      ],
      [
        {
          id: 'package',
          name: { zh: '先进封装', en: 'Packaging' },
          inputs: ['probe', 'carrier', 'bond', 'memory'],
          symbols: ['2330.TW', '3711.TW', 'sh600584', 'AMKR'],
          note: {
            zh: '中介层可连接逻辑裸片和 HBM。不同封装路线的产能不能直接互换。',
            en: 'Interposers can integrate logic and HBM. Packaging routes differ.',
          },
        },
        {
          id: 'test',
          name: { zh: '成品测试', en: 'Final test' },
          inputs: ['package'],
          symbols: ['TER', '6857.T', '2449.TW'],
          note: {
            zh: '封装后验证性能与可靠性。测试时间决定设备需求。',
            en: 'Final tests verify packaged devices. Test time drives capacity.',
          },
        },
        {
          id: 'server',
          name: { zh: '算力服务器', en: 'AI servers' },
          inputs: ['test'],
          symbols: ['2317.TW', '2382.TW', 'SMCI', 'sh601138'],
          note: {
            zh: '加速卡、内存、散热与供电共同限制整机交付。',
            en: 'Accelerators, memory, cooling and power constrain system deliveries.',
          },
        },
      ],
      [
        {
          id: 'cloud',
          name: { zh: '云计算', en: 'Cloud' },
          inputs: ['server'],
          symbols: ['MSFT', 'GOOGL', 'AMZN', '9988.HK'],
          note: {
            zh: '云服务商的资本开支转化为设备订单存在时滞。',
            en: 'Cloud capital budgets translate into hardware orders with a lag.',
          },
        },
      ],
    ],
  },
  {
    id: 'humanoid',
    name: { zh: '人形机器人', en: 'Humanoids' },
    focus: 'humanoid',
    columns: [
      [
        {
          id: 'rare',
          name: { zh: '稀土原料', en: 'Rare earths' },
          inputs: [],
          symbols: ['sh600111', 'MP', 'sh600392'],
          note: {
            zh: '钕镨原料经过分离冶炼用于永磁体，关注分离产能与价格。',
            en: 'Separated neodymium and praseodymium feed permanent magnets.',
          },
        },
        {
          id: 'copper',
          name: { zh: '阴极铜', en: 'Copper' },
          inputs: [],
          symbols: ['sh600362', 'sz000630', '5713.T'],
          note: {
            zh: '精炼铜是铜箔和线材的原料。观察铜价之外，还要看冶炼加工费。',
            en: 'Refined copper feeds foil and wire production. Track smelting charges alongside copper prices.',
          },
          commodity: 'cu',
        },
        {
          id: 'aluminium',
          name: { zh: '电解铝', en: 'Aluminium' },
          inputs: [],
          symbols: ['sh601600', 'sz000807', 'AA', 'HINDALCO.NS'],
          note: {
            zh: '铝导线重量轻，适合长距离架空线路。电力成本影响电解铝的供给。',
            en: 'Lightweight aluminium is used in overhead lines. Power costs affect smelter supply.',
          },
          commodity: 'al',
        },
      ],
      [
        {
          id: 'magnet',
          name: { zh: '永磁体', en: 'Magnets' },
          inputs: ['rare'],
          symbols: ['sz300748', 'sh600366', '4063.T'],
          note: {
            zh: '高性能磁体用于永磁电机，耐热性影响退磁风险。',
            en: 'Thermal stability matters in permanent magnet motors.',
          },
        },
        {
          id: 'wire',
          name: { zh: '电磁线', en: 'Magnet wire' },
          inputs: ['copper'],
          symbols: ['sz002533', 'sh600577', '5801.T'],
          note: {
            zh: '绝缘绕组线用于变压器。铜价变动会影响营运资金占用。',
            en: 'Insulated winding wire feeds transformers. Copper prices affect working capital.',
          },
        },
        {
          id: 'frameBody',
          name: { zh: '轻量结构', en: 'Frame' },
          inputs: ['aluminium'],
          symbols: ['sh601689', 'sz002050', '2354.TW'],
          note: {
            zh: '骨架和外壳平衡刚度与重量，远端减重能降低关节负荷。',
            en: 'A lighter frame reduces joint loads, especially at the extremities.',
          },
        },
      ],
      [
        {
          id: 'motor',
          name: { zh: '伺服电机', en: 'Servo motor' },
          inputs: ['magnet', 'wire'],
          symbols: ['6594.T', '6506.T', 'sz300124', 'sz002979'],
          note: {
            zh: '电机把电能转成扭矩。比较扭矩密度、散热和控制带宽。',
            en: 'Motors trade torque density against heat dissipation.',
          },
        },
        {
          id: 'bearing',
          name: { zh: '精密轴承', en: 'Bearings' },
          inputs: [],
          symbols: ['6471.T', 'SHA0.DE', 'sz002046'],
          note: {
            zh: '轴承支撑关节负载，游隙和寿命影响定位精度。',
            en: 'Bearing clearance and life affect positioning.',
          },
        },
        {
          id: 'powerChip',
          name: { zh: '功率器件', en: 'Power chips' },
          inputs: [],
          symbols: ['IFX.DE', 'STMPA.PA', 'TXN', 'sh688187'],
          note: { zh: '功率开关调节电机电流。', en: 'Switching devices regulate motor currents.' },
        },
      ],
      [
        {
          id: 'reducer',
          name: { zh: '精密减速器', en: 'Gearing' },
          inputs: ['bearing'],
          symbols: ['6324.T', 'sh688017', '6268.T'],
          note: {
            zh: '谐波、行星等方案的回差、刚度和抗冲击能力不同。',
            en: 'Gear systems trade backlash against stiffness and shock tolerance.',
          },
        },
        {
          id: 'screw',
          name: { zh: '精密丝杠', en: 'Screws' },
          inputs: ['bearing'],
          symbols: ['2049.TW', '6481.T', 'SHA0.DE', 'sh601100'],
          note: {
            zh: '丝杠把旋转变为直线推力。关注导程、预紧和寿命。',
            en: 'Screws translate rotation to thrust. Watch preload and service life.',
          },
        },
        {
          id: 'driver',
          name: { zh: '伺服驱动', en: 'Drives' },
          inputs: ['powerChip'],
          symbols: ['TXN', 'STMPA.PA', 'IFX.DE', 'sz300124'],
          note: {
            zh: '功率级与电流环控制扭矩。峰值输出与持续输出要分开看。',
            en: 'Current loops control torque. Peak and continuous ratings differ.',
          },
        },
      ],
      [
        {
          id: 'encoder',
          name: { zh: '编码器', en: 'Encoders' },
          inputs: [],
          symbols: ['6645.T', 'sz300124', '6861.T'],
          note: {
            zh: '编码器反馈转角与速度，分辨率和延迟影响闭环稳定性。',
            en: 'Position feedback closes the motion loop.',
          },
        },
        {
          id: 'force',
          name: { zh: '力与触觉', en: 'Force sensing' },
          inputs: [],
          symbols: ['sz300007', 'sh603662', 'sz300354'],
          note: {
            zh: '测量接触力与力矩。足底受力反馈帮助调整支撑。',
            en: 'Foot and wrist loads provide contact feedback.',
          },
        },
        {
          id: 'battery',
          name: { zh: '锂电池', en: 'Li-ion cells' },
          inputs: [],
          symbols: ['sz300750', 'sz300014', 'sz002074', '373220.KS', '6752.T'],
          note: {
            zh: '电池组为驱动与计算供电。负重和动作强度改变续航。',
            en: 'Packs power drives and computing. Payload and motion affect endurance.',
          },
        },
      ],
      [
        {
          id: 'rotary',
          name: { zh: '旋转关节', en: 'Rotary joint' },
          inputs: ['motor', 'driver', 'reducer', 'encoder', 'bearing'],
          symbols: ['SHA0.DE', 'sh601689', 'sz002050', 'sz002472'],
          note: {
            zh: '电机、驱动、减速器和反馈集成，肩肘髋等部位需要不同扭矩。',
            en: 'Shoulders, elbows and hips need different integrated joint sizes.',
          },
        },
        {
          id: 'linear',
          name: { zh: '直线执行器', en: 'Linear drive' },
          inputs: ['motor', 'driver', 'screw', 'encoder', 'force'],
          symbols: ['SHA0.DE', 'sh601100', 'sh601689', 'sz002050'],
          note: {
            zh: '直线执行器通过连杆驱动屈伸，安装空间约束行程。',
            en: 'A linear actuator can flex a knee through a linkage.',
          },
        },
        {
          id: 'hand',
          name: { zh: '灵巧手', en: 'Hands' },
          inputs: ['motor', 'force', 'reducer'],
          symbols: ['TSLA', '9880.HK'],
          note: {
            zh: '手指协同依赖微型驱动与触觉，关注抓取成功率和耐久。',
            en: 'Dexterity depends on miniature drives and tactile feedback.',
          },
        },
      ],
      [
        {
          id: 'vision',
          name: { zh: '视觉感知', en: 'Vision' },
          inputs: [],
          symbols: ['sh688322', '6758.T', '2382.HK'],
          note: {
            zh: '深度相机与图像传感器帮助定位物体，遮挡影响抓取。',
            en: 'Depth cameras locate objects despite occlusion.',
          },
        },
        {
          id: 'compute',
          name: { zh: '边缘算力', en: 'Edge AI' },
          inputs: [],
          symbols: ['NVDA', 'QCOM', '2454.TW', 'sh688256'],
          note: {
            zh: '机载计算负责感知与策略推理，关注功耗和端到端延迟。',
            en: 'Onboard inference is constrained by latency and power.',
          },
        },
        {
          id: 'imu',
          name: { zh: '惯性测量', en: 'IMU' },
          inputs: [],
          symbols: ['ADI', 'STMPA.PA', '6981.T'],
          note: {
            zh: '加速度计和陀螺仪估计躯干姿态，漂移需要其他信号校正。',
            en: 'Accelerometers and gyroscopes estimate body orientation.',
          },
        },
      ],
      [
        {
          id: 'simulation',
          name: { zh: '仿真训练', en: 'Simulation' },
          inputs: ['compute'],
          symbols: ['NVDA', 'SIE.DE'],
          note: {
            zh: '数字环境用于练习动作，真实环境仍需验证泛化和安全。',
            en: 'Simulated policies need real-world validation.',
          },
        },
        {
          id: 'control',
          name: { zh: '运动控制', en: 'Control' },
          inputs: ['compute', 'imu', 'vision', 'force', 'simulation'],
          symbols: ['sz300124', '6506.T', '2308.TW', '9880.HK'],
          note: {
            zh: '融合视觉、惯导与触觉反馈，协调全身姿态和执行器。',
            en: 'Control fuses vision, inertia and contact to coordinate motion.',
          },
        },
      ],
      [
        {
          id: 'humanoid',
          name: { zh: '人形整机', en: 'Humanoid' },
          inputs: ['frameBody', 'rotary', 'linear', 'hand', 'battery', 'control'],
          symbols: ['9880.HK', 'TSLA', '005380.KS', '1810.HK'],
          note: {
            zh: '整机集成与研发参与者的商业化阶段不同。比较连续作业时间和故障间隔。',
            en: 'Developers and parent groups are at different stages. Compare uptime and reliability.',
          },
        },
        {
          id: 'factory',
          name: { zh: '工厂应用', en: 'Factory' },
          inputs: ['humanoid'],
          symbols: ['BMW.DE', '005380.KS', 'sh601633'],
          note: {
            zh: '搬运、分拣和装配试点关注节拍、干预频次与安全边界。',
            en: 'Factory pilots test cycle times, operator intervention and safety.',
          },
        },
      ],
    ],
  },
] as const;
