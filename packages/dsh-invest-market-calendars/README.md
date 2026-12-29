# 交易日历

多个行情源共用的股票市场休市表。各 provider 在构建时打包所需的常量，本包不单独发布。

日期使用交易所当地的 `YYYY-MM-DD`。表中只列工作日全天休市的日期，周末由行情时钟和行情湖处理。半日市、延迟开盘和有特殊交易的工作日仍保留日线。表中不提供特殊开收盘时间。

更新时请根据 `src/index.ts` 所列来源核对公告，补齐调休与临时休市，并运行核心包的 `tests/host/lake/world-calendars.spec.ts`。仅 Yahoo 使用的地区日历维护在该 provider 的 `src/shared/calendar.ts` 中。
