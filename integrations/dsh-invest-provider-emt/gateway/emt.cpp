#include <emt_trader_api.h>
using Api = EMT::API::TraderApi;
using Insert = EMTOrderInsertInfo;
using AssetRsp = EMTQueryAssetRsp;
using PositionRsp = EMTQueryStkPositionRsp;
using PageReq = EMTQueryOrderByPageReq;
using OrderRsp = EMTQueryOrderRsp;
using ErrorRsp = EMTRI;

class Spi : public EMT::API::TraderSpi {
    virtual void markDisconnected() = 0;
    void OnDisconnected(int) final { markDisconnected(); }
};

constexpr auto emptyPosition = 0;
constexpr auto orderAccount = &Api::GetAccountByEMTID;
constexpr auto queryOrder = &Api::QueryOrderByEMTID;
constexpr auto orderId = &OrderRsp::order_emt_id;
constexpr auto normalAccount = EMT_ACCOUNT_NORMAL;
constexpr auto logLevel = EMT_LOG_LEVEL_ERROR;
constexpr auto protocol = EMT_PROTOCOL_TCP;
constexpr auto sh = EMT_MKT_SH_A;
constexpr auto sz = EMT_MKT_SZ_A;
constexpr auto buy = EMT_SIDE_BUY;
constexpr auto sell = EMT_SIDE_SELL;
constexpr auto limitPrice = EMT_PRICE_LIMIT;
constexpr auto cashBusiness = EMT_BUSINESS_TYPE_CASH;

static void configure(Api* api, const char*) {
    api->SubscribePublicTopic(EMT_TERT_QUICK);
}

#include "trader.hpp"
