# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: packages/home/21-tab-sources.spec.ts >> 首页标签选源按子榜、资讯分栏和日历事件独立切换
- Location: e2e/packages/home/21-tab-sources.spec.ts:35:1

# Error details

```
Test timeout of 105000ms exceeded.
```

```
Error: page.waitForResponse: Test timeout of 105000ms exceeded.
```

# Page snapshot

```yaml
- generic [ref=e1]:
  - generic [ref=e4]:
    - generic [ref=e7]:
      - generic [ref=e8]:
        - button "新建会话" [ref=e9] [cursor=pointer]
        - button "收起侧边栏" [ref=e38] [cursor=pointer]
      - button "新建会话" [ref=e43] [cursor=pointer]:
        - generic [ref=e44]: 新会话
      - generic [ref=e50]:
        - navigation "全局面板" [ref=e51]:
          - button "插件" [ref=e53] [cursor=pointer]
          - generic [ref=e61]:
            - button "自动化任务" [ref=e62] [cursor=pointer]
            - button "从侧边栏取消固定自动化任务" [ref=e70] [cursor=pointer]
          - generic [ref=e73]:
            - button "投资" [ref=e74] [cursor=pointer]
            - button "从侧边栏取消固定投资" [ref=e83] [cursor=pointer]
          - button "更多" [ref=e87] [cursor=pointer]
        - generic [ref=e94]:
          - generic [ref=e95]:
            - generic [ref=e96]: 工作区
            - generic [ref=e98]:
              - button "搜索会话" [ref=e99] [cursor=pointer]
              - textbox "搜索会话"
            - generic [ref=e102]:
              - button "视图选项" [ref=e104] [cursor=pointer]
              - button "添加工作区" [ref=e107] [cursor=pointer]
          - tree "会话" [ref=e112]:
            - generic [ref=e113]:
              - treeitem "默认工作区 工作区“默认工作区”的操作 在“默认工作区”中新建会话" [expanded] [ref=e115] [cursor=pointer]:
                - generic [ref=e119]: 默认工作区
                - generic [ref=e121]:
                  - button "工作区“默认工作区”的操作" [ref=e123]
                  - button "在“默认工作区”中新建会话" [ref=e126]
              - treeitem "新会话" [selected] [ref=e130] [cursor=pointer]
      - button "账号菜单" [ref=e140] [cursor=pointer]:
        - generic [ref=e143]: 更多
    - generic [ref=e148]:
      - banner [ref=e150]
      - generic [ref=e162]:
        - generic [ref=e170]:
          - generic [ref=e171]: 探索未至之境
          - generic [ref=e174]: 预览版
        - generic [ref=e175]:
          - button "选择工作区" [ref=e176] [cursor=pointer]:
            - generic [ref=e179]: 默认工作区
          - button "标准模式" [ref=e184] [cursor=pointer]
        - generic [ref=e192]:
          - generic [ref=e194]:
            - textbox "描述你想要构建的内容, / 调用指令, @ 文件或对话" [ref=e195]
            - generic [aria-hidden]: 描述你想要构建的内容, / 调用指令, @ 文件或对话
          - generic [ref=e196]:
            - generic [ref=e197]:
              - button "添加文件或调用指令" [ref=e198] [cursor=pointer]
              - button "访问模式，当前：工作区内修改" [ref=e204] [cursor=pointer]
            - generic [ref=e213]:
              - button "请选择模型" [ref=e218] [cursor=pointer]
              - button "发送消息" [disabled] [ref=e222]
    - generic [ref=e229]:
      - tablist [ref=e231]:
        - tab [selected] [ref=e232] [cursor=pointer]:
          - generic [ref=e233]: 投资
          - button "关闭" [ref=e240]
        - button "新标签页" [ref=e243] [cursor=pointer]
        - button "分栏" [ref=e247] [cursor=pointer]
        - generic [ref=e250]:
          - button "退出全屏" [ref=e251] [cursor=pointer]
          - button "收起右侧边栏" [ref=e255] [cursor=pointer]
      - generic [ref=e263]:
        - navigation "投资页面" [ref=e264]:
          - button "首页" [ref=e265] [cursor=pointer]
          - button "行情" [ref=e270] [cursor=pointer]
          - button "自选" [ref=e275] [cursor=pointer]
          - button "图表" [ref=e281] [cursor=pointer]
          - button "资产" [ref=e288] [cursor=pointer]
          - button "策略" [ref=e294] [cursor=pointer]
          - button "我的" [ref=e300] [cursor=pointer]
        - generic [ref=e309]:
          - generic [ref=e311]:
            - button "登录" [ref=e312] [cursor=pointer]
            - button "搜索" [ref=e316] [cursor=pointer]:
              - generic [ref=e320]: 输入代码或名称
            - button "消息" [ref=e321] [cursor=pointer]
          - tablist "首页内容标签" [ref=e325]:
            - tab "关注" [ref=e326] [cursor=pointer]
            - tab "推荐" [ref=e327] [cursor=pointer]
            - tab "发现" [ref=e328] [cursor=pointer]
            - tab "热榜" [ref=e329] [cursor=pointer]
            - tab "资讯" [selected] [ref=e330] [cursor=pointer]
            - tab "日历" [ref=e331] [cursor=pointer]
            - tab "引导" [ref=e332] [cursor=pointer]
          - generic [ref=e334]:
            - tabpanel [aria-hidden] [ref=e335]
            - tabpanel [aria-hidden] [ref=e336]
            - tabpanel [aria-hidden] [ref=e337]:
              - region [ref=e343]:
                - generic [ref=e344]:
                  - group [ref=e346]:
                    - generic [ref=e347]:
                      - generic [ref=e348]:
                        - generic: 正在读取
                        - button [ref=e350] [cursor=pointer]: 今天炒什么
                      - button [ref=e352] [cursor=pointer]: 选择数据源
                      - button [ref=e353]
                    - status [ref=e365]:
                      - generic [ref=e366]: 正在读取
                  - group [ref=e371]:
                    - generic [ref=e372]:
                      - generic [ref=e373]:
                        - generic: 正在读取
                        - button [ref=e375] [cursor=pointer]: 热门股票
                      - button [ref=e377] [cursor=pointer]: 选择数据源
                      - button [ref=e378]
                    - status [ref=e390]:
                      - generic [ref=e391]: 正在读取
                  - group [ref=e396]:
                    - generic [ref=e397]:
                      - generic [ref=e398]:
                        - generic: 正在读取
                        - button [ref=e400] [cursor=pointer]: 热门板块
                      - button [ref=e402] [cursor=pointer]: 选择数据源
                      - button [ref=e403]
                    - status [ref=e415]:
                      - generic [ref=e416]: 正在读取
                  - group [ref=e421]:
                    - generic [ref=e422]:
                      - generic [ref=e423]:
                        - generic: 正在读取
                        - button [ref=e425] [cursor=pointer]: 涨停聚焦
                      - button [ref=e427] [cursor=pointer]: 选择数据源
                      - button [ref=e428]
                    - status [ref=e440]:
                      - generic [ref=e441]: 正在读取
                  - group [ref=e446]:
                    - generic [ref=e447]:
                      - generic [ref=e448]:
                        - generic: 正在读取
                        - button [ref=e450] [cursor=pointer]: 成交趋势
                      - button [ref=e452] [cursor=pointer]: 选择数据源
                      - button [ref=e453]
                    - status [ref=e465]:
                      - generic [ref=e466]: 正在读取
                  - group [ref=e471]:
                    - generic [ref=e472]:
                      - generic [ref=e473]:
                        - generic: 正在读取
                        - button [ref=e475] [cursor=pointer]: 主力资金
                      - button [ref=e477] [cursor=pointer]: 选择数据源
                      - button [ref=e478]
                    - status [ref=e490]:
                      - generic [ref=e491]: 正在读取
                  - group [ref=e496]:
                    - generic [ref=e497]:
                      - generic [ref=e498]:
                        - generic: 正在读取
                        - button [ref=e500] [cursor=pointer]: 全球机会
                      - button [ref=e502] [cursor=pointer]: 选择数据源
                      - button [ref=e503]
                    - status [ref=e515]:
                      - generic [ref=e516]: 正在读取
                  - group [ref=e521]:
                    - generic [ref=e522]:
                      - generic [ref=e523]:
                        - generic: 正在读取
                        - button [ref=e525] [cursor=pointer]: 并购重组
                      - button [ref=e527] [cursor=pointer]: 选择数据源
                      - button [ref=e528]
                    - status [ref=e540]:
                      - generic [ref=e541]: 加载中…
                  - group [ref=e546]:
                    - generic [ref=e547]:
                      - generic [ref=e548]:
                        - generic: 正在读取
                        - button [ref=e550] [cursor=pointer]: 财经日历
                      - button [ref=e552] [cursor=pointer]: 选择数据源
                      - button [ref=e553]
                    - status [ref=e565]:
                      - generic [ref=e566]: 正在读取
                  - group [ref=e571]:
                    - generic [ref=e572]:
                      - button [ref=e575] [cursor=pointer]: 数据中心
                      - button [ref=e577]
                    - generic [ref=e588]:
                      - generic [ref=e589]:
                        - generic [ref=e590]: 数据入口
                        - generic [ref=e591]: 行情与资讯
                      - generic [ref=e592]:
                        - button [ref=e593] [cursor=pointer]:
                          - generic [ref=e598]:
                            - generic [ref=e599]: 公告
                            - generic [ref=e600]: 新股与公司公告
                        - button [ref=e601] [cursor=pointer]:
                          - generic [ref=e606]:
                            - generic [ref=e607]: 研报
                            - generic [ref=e608]: 机构观点与评级
                        - button [ref=e609] [cursor=pointer]:
                          - generic [ref=e613]:
                            - generic [ref=e614]: 数据
                            - generic [ref=e615]: 宏观与市场数据
                        - button [ref=e616] [cursor=pointer]:
                          - generic [ref=e621]:
                            - generic [ref=e622]: 资讯
                            - generic [ref=e623]: 要闻与 7×24 快讯
                      - paragraph [ref=e624]: 公告和研报可在标的详情查看
                  - group [ref=e626]:
                    - generic [ref=e627]:
                      - generic [ref=e628]:
                        - generic: 正在读取
                        - heading [level=3] [ref=e630]: 热榜
                      - button [ref=e632] [cursor=pointer]: 选择数据源
                      - button [ref=e633]
                    - status [ref=e644]:
                      - generic [ref=e645]: 正在读取
                  - group [ref=e650]:
                    - generic [ref=e651]:
                      - generic [ref=e652]:
                        - generic: 正在读取
                        - heading [level=3] [ref=e654]: 竞价风向标
                      - button [ref=e656] [cursor=pointer]: 选择数据源
                      - button [ref=e657]
                    - status [ref=e668]:
                      - generic [ref=e669]: 正在读取
                  - group [ref=e674]:
                    - generic [ref=e675]:
                      - generic [ref=e676]:
                        - generic: 正在读取
                        - heading [level=3] [ref=e678]: 热门专题
                      - button [ref=e680] [cursor=pointer]: 选择数据源
                      - button [ref=e681]
                    - status [ref=e692]:
                      - generic [ref=e693]: 正在读取
                  - group [ref=e698]:
                    - generic [ref=e699]:
                      - generic [ref=e700]:
                        - generic: 正在读取
                        - button [ref=e702] [cursor=pointer]: 沪深新股待上市
                      - button [ref=e704] [cursor=pointer]: 选择数据源
                      - button [ref=e705]
                    - status [ref=e716]:
                      - generic [ref=e717]: 正在读取
                  - group [ref=e722]:
                    - generic [ref=e723]:
                      - generic [ref=e724]:
                        - generic: 正在读取
                        - heading [level=3] [ref=e726]: 人气飙升
                      - button [ref=e728] [cursor=pointer]: 选择数据源
                      - button [ref=e729]
                    - status [ref=e740]:
                      - generic [ref=e741]: 正在读取
                  - group [ref=e746]:
                    - generic [ref=e747]:
                      - generic [ref=e748]:
                        - generic: 正在读取
                        - button [ref=e750] [cursor=pointer]: 风险警示
                      - button [ref=e752] [cursor=pointer]: 选择数据源
                      - button [ref=e753]
                    - status [ref=e765]:
                      - generic [ref=e766]: 加载中…
                  - group [ref=e771]:
                    - generic [ref=e772]:
                      - generic [ref=e773]:
                        - generic: 正在读取
                        - button [ref=e775] [cursor=pointer]: 解禁日历
                      - button [ref=e777] [cursor=pointer]: 选择数据源
                      - button [ref=e778]
                    - status [ref=e790]:
                      - generic [ref=e791]: 加载中…
                  - group [ref=e796]:
                    - generic [ref=e797]:
                      - generic [ref=e798]:
                        - generic: 正在读取
                        - button [ref=e800] [cursor=pointer]: 全市场龙虎榜
                      - button [ref=e802] [cursor=pointer]: 选择数据源
                      - button [ref=e803]
                    - status [ref=e815]:
                      - generic [ref=e816]: 加载中…
                  - group [ref=e821]:
                    - generic [ref=e822]:
                      - generic [ref=e823]:
                        - generic: 正在读取
                        - button [ref=e825] [cursor=pointer]: 重点监控
                      - button [ref=e827] [cursor=pointer]: 选择数据源
                      - button [ref=e828]
                    - status [ref=e840]:
                      - generic [ref=e841]: 加载中…
                  - group [ref=e846]:
                    - generic [ref=e847]:
                      - generic [ref=e848]:
                        - generic: 正在读取
                        - button [ref=e850] [cursor=pointer]: 严重异动
                      - button [ref=e852] [cursor=pointer]: 选择数据源
                      - button [ref=e853]
                    - status [ref=e865]:
                      - generic [ref=e866]: 加载中…
                  - group [ref=e871]:
                    - generic [ref=e872]:
                      - generic [ref=e873]:
                        - generic: 正在读取
                        - button [ref=e875] [cursor=pointer]: 新股申购
                      - button [ref=e877] [cursor=pointer]: 选择数据源
                      - button [ref=e878]
                    - status [ref=e890]:
                      - generic [ref=e891]: 加载中…
                - region [ref=e895]:
                  - generic [ref=e896]:
                    - generic [ref=e897]: 市场信息流
                    - generic [ref=e898]: 7×24 快讯
                    - button [ref=e899] [cursor=pointer]: 选择数据源
                  - status [ref=e900]: 正在读取信息流…
                - button [ref=e902] [cursor=pointer]: 自定义首页
            - tabpanel [aria-hidden] [ref=e903]:
              - generic [ref=e906]:
                - generic [ref=e907]:
                  - tablist [ref=e908]:
                    - tab [selected] [ref=e909] [cursor=pointer]: A股
                    - tab [ref=e910] [cursor=pointer]: 板块
                    - tab [ref=e911] [cursor=pointer]: ETF
                    - tab [ref=e912] [cursor=pointer]: 可转债
                    - tab [ref=e913] [cursor=pointer]: 期货
                    - tab [ref=e914] [cursor=pointer]: 港股
                    - tab [ref=e915] [cursor=pointer]: 美股
                    - tab [ref=e916] [cursor=pointer]: 指数
                    - tab [ref=e917] [cursor=pointer]: 加密
                    - tab [ref=e918] [cursor=pointer]: 黄金商品
                    - tab [ref=e919] [cursor=pointer]: 全球
                  - button [ref=e920] [cursor=pointer]
                - tabpanel [ref=e926]:
                  - generic [ref=e927]:
                    - generic [ref=e928]:
                      - group [ref=e929]:
                        - button [ref=e931] [cursor=pointer]: 人气
                        - button [ref=e933] [cursor=pointer]: 涨幅
                        - button [ref=e935] [cursor=pointer]: 主力净流入
                        - generic [ref=e936]:
                          - status:
                            - generic: 旧数据
                            - button
                          - button [pressed] [ref=e937] [cursor=pointer]: 跌幅
                        - button [ref=e939] [cursor=pointer]: 涨停
                        - button [ref=e941] [cursor=pointer]: 主力净流出
                        - button [ref=e943] [cursor=pointer]: 龙虎榜
                      - button [ref=e944] [cursor=pointer]: 东方财富
                    - list [ref=e947]:
                      - listitem [ref=e948]:
                        - button [ref=e949] [cursor=pointer]:
                          - generic [ref=e950]: "1"
                          - generic [ref=e952]:
                            - generic [ref=e953]: 远山股份
                            - generic [ref=e954]: "600001"
                          - generic [ref=e955]: 价格 20.00
                          - generic [ref=e956]: 涨跌 -2.00%
            - tabpanel "资讯" [ref=e957]:
              - generic [ref=e960]:
                - generic [ref=e961]:
                  - group "资讯" [ref=e962]:
                    - button "7×24快讯" [pressed] [ref=e963] [cursor=pointer]
                    - button "要闻" [ref=e964] [cursor=pointer]
                    - button "热门专题" [ref=e965] [cursor=pointer]
                    - button "分类快讯" [ref=e966] [cursor=pointer]
                  - searchbox "搜索标题或摘要" [ref=e967]
                - generic [ref=e968]:
                  - generic [ref=e969]:
                    - generic [ref=e970]:
                      - generic [ref=e971]:
                        - status:
                          - generic "上次更新 16:09": 可能过期
                          - button "重试"
                        - heading "7×24快讯" [level=3] [ref=e972]
                      - button "刷新" [ref=e973] [cursor=pointer]
                      - button "东方财富" [expanded] [ref=e974] [cursor=pointer]
                    - list [ref=e975]:
                      - listitem [ref=e976]:
                        - time [ref=e978]: 12-31 14:30
                        - generic [ref=e979]:
                          - strong [ref=e980]: 市场快讯
                          - paragraph [ref=e981]: 盘后数据
                  - generic [ref=e982]:
                    - generic [ref=e983]:
                      - generic [ref=e984]:
                        - status:
                          - generic "上次更新 16:09": 可能过期
                          - button "重试"
                        - heading "要闻" [level=3] [ref=e985]
                      - button "刷新" [ref=e986] [cursor=pointer]
                      - button "新浪财经" [ref=e987] [cursor=pointer]
                    - list [ref=e988]:
                      - listitem [ref=e989]:
                        - strong [ref=e991]: 市场要闻
            - tabpanel [aria-hidden] [ref=e992]:
              - region [ref=e995]:
                - generic [ref=e996]:
                  - generic [ref=e997]:
                    - button [ref=e998] [cursor=pointer]
                    - button [ref=e1000] [cursor=pointer]: 1月3日 – 1月9日
                    - button [ref=e1002] [cursor=pointer]
                    - button [ref=e1004] [cursor=pointer]: 今天
                  - group [ref=e1006]:
                    - button [ref=e1007] [cursor=pointer]:
                      - generic [ref=e1008]: 今天
                      - strong [ref=e1009]: "3"
                      - generic [ref=e1010]: –
                    - button [ref=e1011] [cursor=pointer]:
                      - generic [ref=e1012]: 周一
                      - strong [ref=e1013]: "4"
                      - generic [ref=e1014]: –
                    - button [ref=e1015] [cursor=pointer]:
                      - generic [ref=e1016]: 周二
                      - strong [ref=e1017]: "5"
                      - generic [ref=e1018]: –
                    - button [ref=e1019] [cursor=pointer]:
                      - generic [ref=e1020]: 周三
                      - strong [ref=e1021]: "6"
                      - generic [ref=e1022]: –
                    - button [ref=e1023] [cursor=pointer]:
                      - generic [ref=e1024]: 周四
                      - strong [ref=e1025]: "7"
                      - generic [ref=e1026]: –
                    - button [ref=e1027] [cursor=pointer]:
                      - generic [ref=e1028]: 周五
                      - strong [ref=e1029]: "8"
                      - generic [ref=e1030]: –
                    - button [ref=e1031] [cursor=pointer]:
                      - generic [ref=e1032]: 周六
                      - strong [ref=e1033]: "9"
                      - generic [ref=e1034]: –
                  - generic [ref=e1035]:
                    - generic [ref=e1036]: 北京时间
                    - button [pressed] [ref=e1037] [cursor=pointer]: 整周
                - generic [ref=e1038]:
                  - group [ref=e1039]:
                    - button [pressed] [ref=e1040] [cursor=pointer]: 全部
                    - button [ref=e1041] [cursor=pointer]: 新股
                    - button [ref=e1042] [cursor=pointer]: 解禁
                    - button [ref=e1043] [cursor=pointer]: 财经
                    - button [ref=e1044] [cursor=pointer]: 基金
                  - searchbox [ref=e1045]
                - generic [ref=e1046]:
                  - generic [ref=e1047]:
                    - generic [ref=e1048]:
                      - status:
                        - generic: 加载中
                      - generic [ref=e1049]: 新股
                    - button [ref=e1050] [cursor=pointer]: 选择数据源
                  - generic [ref=e1051]:
                    - generic [ref=e1052]:
                      - status:
                        - generic: 加载中
                      - generic [ref=e1053]: 解禁
                    - button [ref=e1054] [cursor=pointer]: 选择数据源
                  - generic [ref=e1055]:
                    - generic [ref=e1056]:
                      - status:
                        - generic: 加载中
                      - generic [ref=e1057]: 财经
                    - button [ref=e1058] [cursor=pointer]: 选择数据源
                  - generic [ref=e1059]:
                    - generic [ref=e1060]:
                      - status:
                        - generic: 加载中
                      - generic [ref=e1061]: 港股新股
                    - button [ref=e1062] [cursor=pointer]: 选择数据源
                  - generic [ref=e1063]:
                    - generic [ref=e1064]:
                      - status:
                        - generic: 加载中
                      - generic [ref=e1065]: 基金
                    - button [ref=e1066] [cursor=pointer]: 选择数据源
            - tabpanel [aria-hidden] [ref=e1067]
  - menu [ref=e1071]:
    - text: 7×24快讯 · 当前工作区
    - menuitem "自动选择" [ref=e1073] [cursor=pointer]
    - menuitem "东方财富 · 当前使用" [ref=e1079] [cursor=pointer]
    - menuitem "新浪财经 · 暂不可用" [disabled] [ref=e1083]
    - menuitem "同花顺 · 添加 Key" [ref=e1087] [cursor=pointer]
    - separator [ref=e1093]
    - menuitem "数据源设置" [active] [ref=e1095] [cursor=pointer]
```

# Test source

```ts
  1  | import { expect, type Locator, type Page } from '@playwright/test';
  2  | import { longPress } from './touch.ts';
  3  | 
  4  | function endpoint(scene: string, action: 'choices' | 'pin') {
  5  |   return `/dsh-invest/scenes/${encodeURIComponent(scene)}/${action}`;
  6  | }
  7  | 
  8  | const automatic = (page: Page) => page.getByRole('menuitem', { name: /自动选择|Automatic/ });
  9  | 
  10 | /** 先监听目标场景的候选请求，再以真实手势打开宿主菜单。 */
  11 | export async function openSourceMenu(
  12 |   trigger: Locator, scene: string, gesture: 'click' | 'right' | 'hold' | 'tap' = 'click',
  13 | ) {
  14 |   const page = trigger.page();
  15 |   const target = endpoint(scene, 'choices');
  16 |   let request: Awaited<ReturnType<Page['waitForRequest']>> | undefined;
  17 |   let lastError: unknown;
  18 |   for (let attempt = 0; attempt < 3; attempt += 1) {
  19 |     if (attempt > 0) {
  20 |       await page.keyboard.press('Escape').catch(() => undefined);
  21 |       await page.waitForTimeout(200);
  22 |     }
  23 |     const pending = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === target,
  24 |       { timeout: 8_000 });
  25 |     try {
  26 |       if (gesture === 'hold') await longPress(trigger);
  27 |       else if (gesture === 'tap') await trigger.tap();
  28 |       else await trigger.click({ button: gesture === 'right' ? 'right' : 'left' });
  29 |       request = await pending;
  30 |       break;
  31 |     } catch (error) {
  32 |       lastError = error;
  33 |       // 手势可能落在布局移动上；菜单没开或请求没发出时，下一轮再试。
  34 |       void pending.catch(() => undefined);
  35 |     }
  36 |   }
  37 |   if (request === undefined) throw lastError ?? new Error('选源菜单没有发出 choices 请求');
  38 |   await expect(automatic(page)).toBeVisible();
  39 |   return request.postDataJSON();
  40 | }
  41 | 
  42 | /** 自动选择也要验证 PUT 的显式 null。其他场景的写入不能满足本次等待。 */
  43 | export async function chooseSource(page: Page, scene: string, choice: { name: RegExp; source: string } | null) {
  44 |   const auto = automatic(page);
  45 |   const item = choice ? page.getByRole('menuitem', { name: choice.name }) : auto;
  46 |   const [saved] = await Promise.all([
> 47 |     page.waitForResponse(res => res.request().method() === 'PUT' && new URL(res.url()).pathname === endpoint(scene, 'pin')),
     |          ^ Error: page.waitForResponse: Test timeout of 105000ms exceeded.
  48 |     item.click(),
  49 |   ]);
  50 |   expect(saved.request().postDataJSON()).toEqual({ source: choice?.source ?? null });
  51 |   expect(saved.ok(), `${scene} pin HTTP ${saved.status()}`).toBe(true);
  52 |   await expect(auto).toBeHidden();
  53 | }
  54 | 
```