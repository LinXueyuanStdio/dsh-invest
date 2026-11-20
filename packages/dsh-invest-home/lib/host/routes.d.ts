/**
 * `/dsh-invest-home/*` 的 HTTP 面:一次性的**写**、健康面与只给诊断的读。
 *
 * 页面读布局走的是 `dsh-invest-home:layout` 控制 dataset(WS),**不**轮询这里;所以
 * 这里只有四条:
 *
 *  · `PUT  /layout`       ← UI 保存 / curl;`{baseRevision?,order?,cards?}` → 快照
 *  · `POST /reset`        ← 恢复默认(兼容 Spec A.1 的 `/layout/reset`)
 *  · `GET  /health`       ← Spec §8.9:`{db, exists, revision, cards, controlDataset, unavailable?}`
 *  · `GET  /layout`       ← 只给诊断/curl,返回整份快照(布局行 + joined 目录)
 *
 * 前缀路由**必须答满**:webServer 的 prefix handler 不看返回值,谁都不写响应就是挂住
 * 连接。所以前缀下不认识的路径在这里回 404(而不是 `false`);`false` 只留给前缀之外
 * 的路径 —— 而载体把前缀剥掉之后交给我们的相对路径,由 `src/index.ts` 的包装器兜底 404。
 *
 * ## 门与上限
 *
 * 本机判据**复制**核心的取值而不是 import:核心的入口依赖本包(反向 import 会成环),
 * 而「本机」这件事只有一个定义。读不到 `remoteAddress` 时拒绝 —— 不做「读不到就放行」
 * 的降级。请求体上限 64 KiB:一份布局只有几十个 id,超过它的请求不可能是布局。
 *
 * ## 失败码
 *
 * `bad-args`→400、`stale-revision`→409(带当前 revision)、存储不可用/未知写失败→503、
 * 超限→413。505/404 这类「路径或方法不是我的」不走这里:前者由宿主兜,后者回 405。
 *
 * @module dsh-invest-home/host/routes
 */
import type { CardCacheDb } from './card-cache.js';
import type { InvestHomeCardsService } from './registry.js';
/** 本插件在宿主路由表里的前缀(与 `src/index.ts` 的 `name` 一致,改它等于换接口)。 */
export declare const HOME_ROUTE_PREFIX = "/dsh-invest-home";
/** 请求体硬上限。布局是几十个 id,64 KiB 已经远超真实需要。 */
export declare const HOME_BODY_LIMIT: number;
/**
 * 卡片缓存写回的请求体上限。
 *
 * 单条载荷上限 256 KiB、一次最多 8 条,理论上限 2 MiB;这里给同样的硬顶,既不放任
 * 客户端把整页数据无限塞进来,也不因为一份多卡快照就回 413。
 */
export declare const HOME_CACHE_BODY_LIMIT: number;
/** 请求的最小面(宿主 handler 的入参兼容)。 */
export interface HomeRouteRequest {
    readonly method?: string;
    readonly url?: string;
    /** 本机门的判据;读不到时按「不是本机」处理。 */
    readonly socket?: {
        readonly remoteAddress?: string;
    };
    on?(event: string, listener: (...args: unknown[]) => void): unknown;
    destroy?(): void;
}
/** 响应的最小面。 */
export interface HomeRouteResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    end(body?: string): void;
}
/** 这条路由要的依赖;路由自己不建服务。 */
export interface HomeRouteDeps {
    /** 宿主卡片服务。 */
    readonly service: InvestHomeCardsService;
    /** 布局库文件的绝对路径(健康面要如实报它在哪、在不在)。 */
    readonly dbFile: string;
    /** 布局控制 dataset 是否已经注册成功(`invest.provideDataset` 的那一次)。 */
    readonly controlDataset: boolean;
    /** 卡片快照缓存;旧宿主/测试可以不装,路由回 503。 */
    readonly cache?: CardCacheDb;
    /** 卡片缓存库文件的绝对路径(健康面如实报它在哪、在不在)。 */
    readonly cardCacheFile?: string;
    /** 诊断出口(目前只用于请求体读取失败这类不该静默的事);缺省静默。 */
    readonly warn?: (message: string) => void;
}
/**
 * 回一条 404 —— 前缀下不认识的路径、以及包装器兜底都走这里,JSON/头的形状只有一份。
 * @param req - 请求(决定 HEAD 是否写 body)。
 * @param res - 响应。
 */
export declare function writeHomeNotFound(req: HomeRouteRequest, res: HomeRouteResponse): void;
/**
 * 处理 `/dsh-invest-home/*`。
 * @param req - 请求。
 * @param res - 响应。
 * @param deps - 卡片服务。
 * @returns 是否已处理;不是本插件的路径时 `false`,且不写响应。
 */
export declare function handleHomeRoute(req: HomeRouteRequest, res: HomeRouteResponse, deps: HomeRouteDeps): Promise<boolean>;
