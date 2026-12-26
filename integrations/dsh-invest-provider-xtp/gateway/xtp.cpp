#include <xtp_trader_api.h>
using Api = XTP::API::TraderApi;
using Insert = XTPOrderInsertInfo;
using AssetRsp = XTPQueryAssetRsp;
using PositionRsp = XTPQueryStkPositionRsp;
using PageReq = XTPQueryOrderByPageReq;
using OrderRsp = XTPQueryOrderRsp;
using ErrorRsp = XTPRI;

class Spi : public XTP::API::TraderSpi {
    virtual void markDisconnected() = 0;
    void OnDisconnected(uint64_t, int) final { markDisconnected(); }
};

constexpr auto emptyPosition = 11000350;
constexpr auto orderAccount = &Api::GetAccountByXTPID;
constexpr auto queryOrder = &Api::QueryOrderByXTPID;
constexpr auto orderId = &OrderRsp::order_xtp_id;
constexpr auto normalAccount = XTP_ACCOUNT_NORMAL;
constexpr auto logLevel = XTP_LOG_LEVEL_ERROR;
constexpr auto protocol = XTP_PROTOCOL_TCP;
constexpr auto sh = XTP_MKT_SH_A;
constexpr auto sz = XTP_MKT_SZ_A;
constexpr auto buy = XTP_SIDE_BUY;
constexpr auto sell = XTP_SIDE_SELL;
constexpr auto limitPrice = XTP_PRICE_LIMIT;
constexpr auto cashBusiness = XTP_BUSINESS_TYPE_CASH;

static void configure(Api* api, const char* key) {
    api->SubscribePublicTopic(XTP_TERT_QUICK);
    api->SetSoftwareKey(key);
}

#include "trader.hpp"
