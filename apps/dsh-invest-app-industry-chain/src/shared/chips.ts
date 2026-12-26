import type { Chain, Model, Product, Text } from './chains.ts';
import { aliases } from './aliases.ts';

// 每列至多三个工序。跨视图共用的产品用相同 id，互相导航。
// 最后一列参数仅复用已维护的代表企业。空样本由目录产品发现补充，绝不从邻居借行情。
type Step = [string, string, string, Model, string, string, ...(keyof typeof aliases)[]];
const key = (id: string): Product => ('chip-' + id) as Product;
function section(id: string, zh: string, en: string, focus: string, caption: Text, columns: Step[][]): Chain {
  return {
    id: 'chip-' + id,
    parent: 'semiconductor',
    name: { zh, en },
    focus: key(focus),
    nodes: columns.flatMap((col, x) =>
      col.map(([code, cn, english, model, from, terms, ...references], i) => ({
        id: key(code),
        model,
        x,
        y: i + (3 - col.length) / 2,
        name: { zh: cn, en: english },
        inputs: from ? from.split(' ').map(key) : [],
        terms,
        note: caption,
        firms: references.map((symbol) => ({ symbol, name: aliases[symbol] })),
      })),
    ),
  };
}
export const chipSections = [
  section(
    'materials',
    '材料与衬底',
    'Materials',
    'wafer',
    { zh: '关注纯度、缺陷密度和晶圆厂认证周期。不同衬底是并行技术路线。', en: 'Compare purity, defect density and fab qualification across substrate routes.' },
    [
      [
        ['quartz', '高纯石英', 'Quartz', 'lithium', '', '高纯石英|high purity quartz|고순도 석영'],
        ['metal', '工业硅', 'Silicon', 'silicon', '', '工业硅|silicon metal', 'GSM', 'sh603260'],
        ['carbon', '碳源', 'Carbon', 'graphite', '', '石墨材料|high purity graphite|고순도 흑연'],
      ],
      [
        ['crucible', '石英坩埚', 'Crucible', 'cathode', 'quartz', '石英坩埚|quartz crucible|석영 도가니'],
        ['eg', '电子级多晶硅', 'EG silicon', 'poly', 'metal', '电子级多晶硅|electronic grade polysilicon|반도체용 폴리실리콘', 'WCH.DE', '4063.T'],
        ['sicpowder', '碳化硅粉', 'SiC powder', 'ore', 'carbon metal', '碳化硅粉|SiC powder|SiC 분말'],
      ],
      [
        ['boule', '单晶硅棒', 'Si ingot', 'crystal', 'crucible eg', '单晶硅棒|silicon ingot|실리콘 잉곳', '3436.T'],
        ['saw', '切片设备', 'Slicing', 'tools', '', '切片机|wire saw|와이어쏘'],
        ['sic', '碳化硅衬底', 'SiC wafer', 'wafer', 'sicpowder', '碳化硅衬底|SiC wafer|SiC 웨이퍼'],
      ],
      [
        ['slice', '切片研磨', 'Lapping', 'wafer', 'boule saw', '晶圆研磨|wafer lapping|웨이퍼 연마'],
        ['slurry', 'CMP 抛光液', 'Slurry', 'brine', '', '抛光液|CMP slurry|CMP 슬러리'],
        ['pad', '抛光垫', 'Pads', 'substrate', '', '抛光垫|polishing pad|CMP pad|CMP 패드'],
      ],
      [
        ['wafer', '硅晶圆', 'Si wafer', 'substrate', 'slice slurry pad', '硅晶圆|silicon wafer|シリコンウェーハ|실리콘 웨이퍼', '3436.T', '6488.TWO', 'sh688126'],
        ['precursor', '前驱体', 'Precursors', 'chem', '', '薄膜前驱体|ALD precursor|반도체용 전구체|반도체배선박막재료|반도체 프리커서'],
        ['sicEpi', 'SiC 外延', 'SiC epi', 'cell', 'sic', '碳化硅外延|SiC epitaxy|SiC 에피', 'STMPA.PA'],
      ],
      [
        ['soi', '绝缘体上硅', 'SOI', 'glass', 'wafer', 'SOI wafer|绝缘体上硅|SOI 웨이퍼', '4063.T'],
        ['epi', '硅外延片', 'Epitaxy', 'wafer', 'wafer precursor', '硅外延片|epitaxial wafer|에피웨이퍼', '3436.T'],
        ['gan', '氮化镓外延', 'GaN epi', 'substrate', 'wafer precursor', '氮化镓|GaN epi|질화갈륨'],
      ],
      [
        ['rf', '射频芯片', 'RF chips', 'ip', 'soi', '射频芯片|RF chip|RF 반도체', 'QCOM'],
        ['logic', '逻辑芯片', 'Logic', 'design', 'epi wafer', '逻辑芯片|logic chip|로직반도체', 'AMD', 'NVDA'],
        ['wide', '宽禁带器件', 'SiC / GaN', 'powerChip', 'sicEpi gan', '宽禁带|SiC MOSFET|GaN transistor', 'IFX.DE', 'ON', 'STMPA.PA'],
      ],
    ],
  ),
  section(
    'optics',
    '光刻系统',
    'Lithography',
    'scanner',
    {
      zh: '光源、投影光学与运动平台共同影响套刻和产能。掩模与光刻胶在曝光工序汇合。',
      en: 'Source, optics and stages affect throughput and overlay. Mask and resist meet at exposure.',
    },
    [
      [
        ['laser', '驱动激光', 'Laser', 'inspect', '', '驱动激光|CO2 laser|레이저 광원'],
        ['ip', '设计 IP', 'Chip IP', 'ip', '', '处理器IP|processor IP|반도체 IP', 'ARM', 'SNPS'],
        ['resin', '感光树脂', 'Resin', 'salt', '', '感光树脂|photosensitive resin|감광성 수지'],
      ],
      [
        ['light', 'EUV 光源', 'EUV light', 'lithography', 'laser', 'EUV source|EUV光源|EUV 광원', 'ASML.AS'],
        ['layout', '版图设计', 'Layout', 'eda', 'ip', '集成电路设计|IC design|집적회로 설계', 'CDNS', 'SNPS'],
        ['pag', '光致产酸剂', 'PAG', 'chem', '', '光致产酸剂|photoacid generator'],
      ],
      [
        ['mirror', '反射光学', 'Mirrors', 'substrate', 'light', 'EUV mirror|反射镜|EUV 미러'],
        ['blank', '掩模基板', 'Mask blank', 'glass', '', '掩模基板|mask blank|블랭크 마스크|블랭크마스크'],
        ['resist', '光刻胶', 'Resist', 'resist', 'resin pag', '光刻胶|光阻劑|photoresist|포토레지스트', '4186.T', '4063.T'],
      ],
      [
        ['stage', '精密工件台', 'Stages', 'probe', '', '精密工件台|wafer stage|웨이퍼 스테이지'],
        ['mask', '光掩模', 'Photomask', 'mask', 'blank layout', '光掩模|photomask|포토마스크', 'PLAB', '7912.T'],
        ['track', '涂胶显影机', 'Track', 'coating', 'resist', '涂胶显影|coater developer|코터', '8035.T'],
      ],
      [
        ['scanner', 'EUV 光刻机', 'EUV tool', 'lithography', 'mirror stage', 'EUV lithography|EUV光刻机|EUV 노광장비', 'ASML.AS'],
        ['pellicle', '掩模保护膜', 'Pellicle', 'film', '', '掩模保护膜|pellicle|펠리클'],
        ['coat', '涂胶晶圆', 'Coated wafer', 'wafer', 'track resist', '晶圆涂胶|wafer coating'],
      ],
      [
        ['duv', 'DUV 光刻机', 'DUV tool', 'tools', 'stage', 'DUV lithography|DUV光刻机', 'ASML.AS', '7731.T'],
        ['expose', 'EUV 曝光', 'EUV exposure', 'inspect', 'scanner pellicle mask coat', 'EUV exposure|EUV曝光', '2330.TW', '005930.KS'],
        ['developer', '显影液', 'Developer', 'electrolyte', '', '显影液|developer solution|현상액'],
      ],
      [['exposeDUV', 'DUV 曝光', 'DUV exposure', 'lithography', 'duv mask coat', 'DUV exposure|DUV曝光']],
      [['develop', '显影', 'Develop', 'formation', 'developer expose track exposeDUV', '显影工艺|resist development']],
      [
        ['overlay', '套刻量测', 'Overlay', 'inspect', 'develop', '套刻量测|overlay metrology|오버레이 계측', 'KLAC'],
        ['etch', '图形刻蚀', 'Pattern etch', 'etch', 'develop', '图形刻蚀|plasma etch|플라즈마 식각', 'LRCX', 'sh688012'],
      ],
    ],
  ),
  section(
    'fab',
    '前道工艺',
    'Wafer fab',
    'cmp',
    {
      zh: '展示一次典型工艺路径。多层器件会反复沉积、光刻、刻蚀、清洗和检测，具体顺序随制程变化。',
      en: 'One process pass. Deposition, lithography, etch, cleans and inspection repeat across layers.',
    },
    [
      [
        ['gas', '电子特气', 'Fab gases', 'chem', '', '电子特气|specialty gas|특수가스', 'LIN', 'AI.PA'],
        ['wafer', '硅晶圆', 'Si wafer', 'substrate', '', '硅晶圆|silicon wafer|실리콘 웨이퍼', '3436.T', '4063.T'],
        ['wet', '湿电子化学品', 'Wet chemicals', 'resist', '', '湿电子化学品|高纯试剂|wet chemical|세정액'],
      ],
      [
        ['oxide', '热氧化', 'Oxidation', 'deposit', 'wafer gas', '氧化炉|oxidation furnace|산화로'],
        ['clean', '晶圆清洗', 'Wet clean', 'coating', 'wafer wet', '晶圆清洗|wafer cleaning|웨이퍼 세정', '8035.T'],
        ['precursor', '薄膜前驱体', 'Precursors', 'chem', '', '薄膜前驱体|ALD precursor|반도체 전구체'],
      ],
      [
        ['cvd', '化学气相沉积', 'CVD', 'deposit', 'oxide gas precursor', '化学气相沉积|CVD equipment|LP-CVD|화학증착장비', 'AMAT', 'LRCX'],
        ['ald', '原子层沉积', 'ALD', 'formation', 'clean precursor', '原子层沉积|atomic layer deposition|ALD', 'ASM.AS', 'AMAT'],
        ['target', '溅射靶材', 'Targets', 'aluminium', '', '溅射靶材|sputter target|스퍼터링 타겟'],
      ],
      [
        ['expose', '光刻图形化', 'Patterning', 'lithography', 'cvd ald', '光刻机|lithography|노광장비', 'ASML.AS'],
        ['etchant', '蚀刻液', 'Etchants', 'electrolyte', '', '蚀刻液|刻蚀液|etchant|식각액'],
        ['pvd', '物理气相沉积', 'PVD', 'coating', 'target clean', '物理气相沉积|sputtering|PVD', 'AMAT'],
      ],
      [
        ['implant', '离子注入', 'Ion implant', 'tools', 'expose gas', '离子注入|ion implant|이온주입', 'AMAT'],
        ['etch', '刻蚀', 'Etching', 'etch', 'expose gas etchant', '刻蚀设备|식각장비|etch equipment', 'LRCX', 'sh688012'],
        ['slurry', '抛光液', 'CMP slurry', 'brine', '', '抛光液|CMP slurry|CMP 슬러리'],
      ],
      [
        ['anneal', '快速退火', 'Anneal', 'deposit', 'implant', '快速退火|thermal processing|열처리 장비', 'AMAT'],
        ['metalize', '金属互连', 'Interconnect', 'wire', 'etch pvd', '铜互连|copper interconnect'],
        ['pad', '抛光垫', 'CMP pad', 'wafer', '', '抛光垫|polishing pad|CMP pad|CMP 패드'],
      ],
      [
        ['check', '缺陷检测', 'Inspection', 'inspect', 'anneal etch', '缺陷检测|wafer inspection|결함 검사장비', 'KLAC'],
        ['cmp', '化学机械抛光', 'CMP', 'probe', 'metalize pad slurry', '化学机械抛光设备|CMP equipment|CMP 장비', 'AMAT'],
      ],
      [
        ['metrology', '关键尺寸量测', 'CD metrology', 'inspect', 'check cmp', '关键尺寸量测|CD-SEM|반도체 계측장비', 'KLAC'],
        ['finished', '成品晶圆', 'Fab output', 'substrate', 'cmp check', '晶圆代工|晶圓代工|wafer foundry|파운드리', '2330.TW', '2303.TW', 'sh688981'],
      ],
    ],
  ),
  section(
    'plant',
    '厂务与零件',
    'Fab systems',
    'chamber',
    {
      zh: '洁净环境、流体处理与关键零部件决定设备稼动率。维护与替换需求还取决于装机量。',
      en: 'Utilities and critical parts determine uptime. The installed base drives maintenance.',
    },
    [
      [
        ['quartz', '高纯石英', 'Quartz', 'lithium', '', '高纯石英|high purity quartz'],
        ['ceramic', '精密陶瓷', 'Ceramics', 'glass', '', '精密陶瓷|fine ceramic|세라믹 부품|세라믹부품'],
        ['water', '超纯水', 'Pure water', 'electrolyte', '', '超纯水|ultrapure water|초순수'],
      ],
      [
        ['quartzPart', '石英部件', 'Quartz parts', 'crystal', 'quartz', '石英部件|quartz parts|석영 부품|합성쿼츠 포커스링|반도체용 석영유리'],
        ['chuck', '静电卡盘', 'ESC', 'wafer', 'ceramic', '静电卡盘|electrostatic chuck|정전척'],
        ['partsClean', '零件清洗', 'Parts clean', 'formation', 'water', '부품 세정|부품 세척|部件清洗|parts cleaning'],
      ],
      [
        ['vacuum', '真空泵', 'Vacuum', 'motor', '', '真空泵|vacuum pump|진공펌프'],
        ['rfpower', '射频电源', 'RF power', 'inverter', '', '射频电源|RF power|RF 전원'],
        ['coatings', '部件涂层', 'Coatings', 'coating', 'partsClean', '부품 세정 및 코팅|零部件涂层|chamber coating'],
      ],
      [
        ['valve', '真空阀', 'Valves', 'rotary', 'vacuum', '真空阀|vacuum valve|진공밸브'],
        ['chamber', '工艺腔体', 'Chambers', 'etch', 'chuck quartzPart rfpower coatings', '반도체 챔버|챔버부품|process chamber|工艺腔体'],
        ['filter', '过滤器', 'Filters', 'separator', '', '高纯过滤|gas filter|반도체 필터'],
      ],
      [
        ['gasFlow', '流量控制', 'Flow control', 'meter', 'valve filter', '质量流量控制器|mass flow controller|유량제어'],
        ['tool', '工艺设备', 'Tools', 'tools', 'chamber valve', '반도체 장비|반도체장비|semiconductor equipment|半导体设备', 'AMAT', '8035.T'],
        ['air', '洁净室', 'Cleanrooms', 'factory', 'filter', '洁净室|cleanroom|클린룸'],
      ],
      [
        ['abatement', '尾气处理', 'Abatement', 'grid', 'tool', '尾气处理|scrubber|스크러버'],
        ['robot', '晶圆搬运', 'Handling', 'hand', 'tool', '晶圆搬运|wafer handling|웨이퍼 이송장비'],
        ['foup', '晶圆载具', 'Carriers', 'storage', '', '晶圆载具|wafer carrier|웨이퍼 캐리어|FOUP'],
      ],
      [
        [
          'line',
          '晶圆产线',
          'Fab line',
          'fab',
          'robot foup air gasFlow tool abatement water',
          '晶圆制造|晶圆代工|wafer foundry|파운드리',
          '2330.TW',
          'sh688981',
          '005930.KS',
        ],
      ],
    ],
  ),
  section(
    'memory',
    '存储与 HBM',
    'Memory',
    'hbm',
    {
      zh: '区分存储裸片、控制器和成品模组。HBM 容量、带宽和堆叠良率共同影响交付。',
      en: 'Distinguish dies, controllers and modules. HBM deliveries depend on density, bandwidth and stack yield.',
    },
    [
      [
        ['logic', '逻辑设计', 'Logic', 'design', '', 'logic design|逻辑设计', 'AMD', 'NVDA'],
        ['wafer', '硅晶圆', 'Si wafer', 'substrate', '', 'silicon wafer|실리콘 웨이퍼', '3436.T', '4063.T'],
        ['firmware', '存储固件', 'Firmware', 'eda', '', '存储固件|SSD firmware'],
      ],
      [
        ['baseDie', '逻辑底片', 'Base die', 'ip', 'logic wafer', 'HBM base die|HBM逻辑底片'],
        ['dram', 'DRAM', 'DRAM', 'design', 'wafer', 'DRAM|D램|D-RAM', '000660.KS', 'MU', '005930.KS'],
        ['nand', '3D NAND', 'NAND', 'memory', 'wafer', 'NAND|闪存芯片', '000660.KS', 'MU', '005930.KS'],
      ],
      [
        ['tsv', '硅通孔', 'TSV', 'carrier', 'dram', 'TSV|硅通孔'],
        ['ddr', 'DDR 内存', 'DDR', 'ip', 'dram', 'DDR memory|DDR内存', 'MU', '005930.KS'],
        ['ssdCtl', 'SSD 主控', 'SSD control', 'bms', 'firmware logic', 'SSD controller|固态硬盘主控|SSD 컨트롤러'],
      ],
      [
        ['stack', '芯片堆叠', 'Die stack', 'bond', 'tsv baseDie', 'die stacking|芯片堆叠|TC bonder', '042700.KS'],
        ['dimm', '内存条', 'DIMM', 'carrier', 'ddr', 'DIMM|内存模组|메모리 모듈', 'MU', '000660.KS'],
        ['ssd', '固态硬盘', 'SSD', 'storage', 'nand ssdCtl', '固态硬盘|solid state drive|SSD', 'MU', '005930.KS'],
      ],
      [
        ['hbm', 'HBM', 'HBM', 'memory', 'stack', 'HBM|high bandwidth memory|고대역폭', 'MU', '000660.KS', '005930.KS'],
        ['gpu', 'GPU', 'GPU', 'ip', 'logic', 'graphics processor|图形处理器|GPU', 'NVDA', 'AMD'],
        ['lpddr', '移动内存', 'LPDDR', 'design', 'dram', 'LPDDR|移动内存', 'MU', '005930.KS'],
      ],
      [
        ['accelerator', 'AI 加速卡', 'Accelerator', 'package', 'hbm gpu', 'AI accelerator|AI加速卡', 'NVDA', 'AMD'],
        ['mobile', '移动设备', 'Mobile', 'meter', 'lpddr nand', 'smartphone|智能手机|스마트폰', '005930.KS'],
      ],
      [
        ['server', '计算服务器', 'Servers', 'server', 'accelerator dimm ssd', 'AI server|AI服务器', 'SMCI', '2382.TW'],
        ['pc', '个人电脑', 'PC', 'eda', 'dimm ssd gpu', 'personal computer|笔记本电脑', '2382.TW'],
      ],
    ],
  ),
  section(
    'packaging',
    '封装与测试',
    'Assembly & test',
    'cowos',
    {
      zh: '从晶圆测试追到成品测试。传统封装、扇出与中介层封装是不同路线，设备和材料不可直接替换。',
      en: 'Follow wafer sort to final test. Wire bond, fan-out and interposer routes need different tooling.',
    },
    [
      [
        ['card', '探针卡', 'Probe card', 'carrier', '', '探针卡|探針卡|프로브 카드|프로브카드|probe card', 'FORM'],
        ['ate', '自动测试机', 'ATE', 'test', '', '自动测试机|automatic test equipment|반도체 검사장비', '6857.T', 'TER'],
        ['abf', 'ABF 膜', 'ABF', 'film', '', 'ABF film|ABF膜|积层膜'],
      ],
      [
        ['sort', '晶圆测试', 'Wafer sort', 'probe', 'card ate', '晶圆测试|wafer sort|웨이퍼 테스트', '2449.TW'],
        ['abfBoard', '封装载板', 'Substrate', 'carrier', 'abf', 'IC substrate|封装载板|패키지기판', '3037.TW', '8046.TW'],
        ['lead', '引线框架', 'Leadframe', 'wire', '', '引线框架|lead frame|리드프레임'],
      ],
      [
        ['thin', '晶圆减薄', 'Thinning', 'wafer', 'sort', '晶圆减薄|back grinding|웨이퍼 연삭'],
        ['bump', '微凸点', 'Bumping', 'carrier', 'sort', 'bumping|凸点|범핑', '3711.TW', 'AMKR'],
        ['wirebond', '键合丝', 'Bond wire', 'foil', '', '键合丝|bonding wire|본딩와이어'],
      ],
      [
        ['dice', '切割分选', 'Dicing', 'tools', 'thin', '晶圆切割|dicing|다이싱'],
        ['interposer', '硅中介层', 'Interposer', 'substrate', 'thin', 'interposer|硅中介层', '2330.TW'],
        ['rdl', '再布线层', 'RDL', 'mask', 'bump', 'redistribution layer|再布线|RDL'],
      ],
      [
        ['wire', '引线键合', 'Wire bond', 'bond', 'dice wirebond lead', 'wire bonding|引线键合|와이어 본딩', '0522.HK'],
        ['hybrid', '混合键合', 'Hybrid bond', 'bond', 'dice thin', 'hybrid bonding|混合键合|하이브리드 본딩', 'BESI.AS', 'AMAT'],
        ['fanout', '扇出封装', 'Fan-out', 'package', 'rdl dice', 'fan-out|扇出封装', '2330.TW', '3711.TW'],
      ],
      [
        ['gpu', 'GPU', 'GPU', 'ip', 'dice', 'graphics processor|图形处理器|GPU', 'NVDA', 'AMD'],
        ['hbm', 'HBM', 'HBM', 'memory', 'dice', 'HBM|high bandwidth memory|고대역폭', 'MU', '000660.KS', '005930.KS'],
        ['balls', '焊球', 'Solder balls', 'lithium', '', 'solder ball|锡球|솔더볼'],
      ],
      [
        ['mold', '塑封', 'Molding', 'coating', 'wire', '塑封料|molding compound|봉지재'],
        ['soic', 'SoIC', 'SoIC', 'memory', 'hybrid', 'SoIC', '2330.TW'],
        ['cowos', 'CoWoS', 'CoWoS', 'package', 'interposer bump abfBoard gpu hbm balls', 'CoWoS', '2330.TW'],
      ],
      [
        ['socket', '测试插座', 'Sockets', 'carrier', '', 'test socket|测试插座|테스트 소켓'],
        ['burn', '老化筛选', 'Burn-in', 'formation', 'mold soic fanout cowos', 'burn-in|老化测试|번인'],
        ['handler', '分选机', 'Handler', 'tools', '', 'test handler|测试分选机|테스트 핸들러|테스트핸들러'],
      ],
      [['final', '成品测试', 'Final test', 'test', 'ate socket burn handler', '晶片测试|semiconductor test|반도체 테스트', '2449.TW', 'AMKR', '3711.TW']],
    ],
  ),
  section(
    'devices',
    '芯片与终端',
    'Devices',
    'power',
    {
      zh: '从器件类型追溯终端需求。同一供应商可能覆盖多个品类，关注单机价值量与设计导入周期。',
      en: 'Trace device types to end use. Compare content per system and design-in cycles.',
    },
    [
      [
        ['ip', '处理器 IP', 'IP', 'ip', '', 'processor IP|处理器 IP|반도체 IP', 'ARM'],
        ['analog', '模拟芯片', 'Analog', 'design', '', 'analog IC|模拟芯片|아날로그 반도체', 'ADI', 'TXN'],
        ['wide', '宽禁带器件', 'SiC / GaN', 'powerChip', '', 'SiC MOSFET|氮化镓|GaN transistor', 'ON', 'IFX.DE'],
      ],
      [
        ['cpu', 'CPU', 'CPU', 'ip', 'ip', 'central processing unit|中央处理器', 'AMD', 'ARM'],
        ['adc', '数据转换', 'ADC / DAC', 'bms', 'analog', 'data converter|数模转换|模数转换', 'ADI', 'TXN'],
        ['power', '功率器件', 'Power', 'relay', 'wide', 'IGBT|MOSFET|전력반도체|功率半导体', 'IFX.DE', 'ON', 'STMPA.PA'],
      ],
      [
        ['gpu', 'GPU', 'GPU', 'package', '', '图形处理器|graphics processor|GPU', 'NVDA', 'AMD'],
        ['mcu', '微控制器', 'MCU', 'powerChip', 'ip adc', 'microcontroller|微控制器|MCU', 'STMPA.PA', 'IFX.DE'],
        ['pmic', '电源管理', 'PMIC', 'bms', 'analog', 'PMIC|电源管理芯片|power management IC', 'TXN', 'ADI'],
      ],
      [
        ['asic', '专用芯片', 'ASIC', 'design', 'ip', 'ASIC|专用芯片', '3443.TW'],
        ['mems', '微机电传感', 'MEMS', 'imu', '', 'MEMS|미세전자기계', 'STMPA.PA', 'ADI'],
        ['cis', '图像传感', 'CIS', 'vision', '', '图像传感器|image sensor|이미지센서', '6758.T', 'ON'],
      ],
      [
        ['soc', '应用处理器', 'SoC', 'ip', 'ip cpu', 'mobile processor|application processor|应用处理器', 'QCOM', '2454.TW'],
        ['drive', '电机驱动', 'Drive', 'driver', 'power mcu pmic', 'motor driver|电机驱动|모터 드라이버', 'TXN', 'IFX.DE'],
        ['camera', '相机模组', 'Camera', 'vision', 'cis', 'camera module|相机模组|카메라모듈', '6758.T'],
      ],
      [
        ['rf', '射频前端', 'RF', 'bms', '', '射频前端|RF front end', 'QCOM'],
        ['fpga', '可编程逻辑', 'FPGA', 'carrier', '', 'FPGA|可编程逻辑', 'AMD'],
        ['npu', '神经处理器', 'NPU', 'compute', 'asic', '神经处理器|neural processor|NPU', 'QCOM', '005930.KS'],
      ],
      [
        ['mobile', '手机', 'Phones', 'meter', 'soc rf camera mems pmic', '智能手机|smartphone|스마트폰', '005930.KS'],
        ['auto', '智能汽车', 'EV', 'car', 'drive camera npu mcu', '电动汽车|electric vehicle', 'TSLA', 'BMW.DE'],
        ['robots', '机器人', 'Robots', 'humanoid', 'drive camera mems npu', '人形机器人|humanoid robot', 'TSLA'],
      ],
      [
        ['network', '通信设备', 'Telecom', 'switchgear', 'rf fpga', '通信设备|telecom equipment|통신장비'],
        ['industry', '工业控制', 'Industrial', 'control', 'mcu fpga drive', 'industrial control|工业控制|산업용 제어', 'SIE.DE', 'SU.PA'],
        ['server', '数据中心', 'Data center', 'server', 'cpu gpu asic', 'data center|数据中心|데이터센터', 'MSFT', 'GOOGL'],
      ],
    ],
  ),
];
