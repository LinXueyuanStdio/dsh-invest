// Offline contract double. The test substitutes SDK names for PFX and pfx.
#pragma once
#include <cstdint>
#include <cstdio>
#include <ctime>

struct PFXRI { int error_id; };
struct PFXQueryAssetRsp { int account_type; double buying_power, withholding_amount; };
struct PFXQueryStkPositionRsp {
    char ticker[16];
    int market;
    int64_t total_qty, sellable_qty;
    double avg_price;
};
struct PFXOrderInsertInfo {
    uint32_t order_client_id;
    int market, price_type, side, business_type;
    char ticker[16];
    int64_t quantity;
    double price;
};
struct PFXQueryOrderByPageReq { int64_t req_count, reference; };
struct PFXQueryOrderRsp {
    uint64_t order_pfx_id;
    uint32_t order_client_id;
    int order_status;
    int64_t quantity, qty_traded;
    double trade_amount;
    int market, price_type, side, business_type;
    char ticker[16];
    double price;
};
enum {
    PFX_ACCOUNT_NORMAL, PFX_LOG_LEVEL_ERROR, PFX_PROTOCOL_TCP, PFX_MKT_SH_A, PFX_MKT_SZ_A,
    PFX_SIDE_BUY, PFX_SIDE_SELL, PFX_PRICE_LIMIT, PFX_BUSINESS_TYPE_CASH, PFX_TERT_QUICK
};

namespace PFX::API {
class TraderSpi {
public:
#ifdef TEST_EMT
    virtual void OnDisconnected(int) {}
#else
    virtual void OnDisconnected(uint64_t, int) {}
#endif
    virtual void OnQueryAsset(PFXQueryAssetRsp*, PFXRI*, int, bool, uint64_t) {}
    virtual void OnQueryPosition(PFXQueryStkPositionRsp*, PFXRI*, int, bool, uint64_t) {}
    virtual void OnQueryOrderByPage(PFXQueryOrderRsp*, int64_t, int64_t, int64_t, int, bool, uint64_t) {}
    virtual void OnQueryOrder(PFXQueryOrderRsp*, PFXRI*, int, bool, uint64_t) {}
};

class TraderApi {
    TraderSpi* spi;
    PFXQueryOrderRsp order{};
public:
    static TraderApi* CreateTraderApi(uint8_t, const char*, int) { return new TraderApi; }
    void RegisterSpi(TraderSpi* p) { spi = p; }
    void SetSoftwareVersion(const char*) {}
    void SetSoftwareKey(const char*) {}
    void SubscribePublicTopic(int) {}
    uint64_t Login(const char*, int, const char*, const char*, int, const char*) { return 42; }
    void Logout(uint64_t) {}
    void Release() { delete this; }
    const char* GetAccountByPFXID(uint64_t oid) {
        return oid == order.order_pfx_id ? "00123" : nullptr;
    }
    const char* GetTradingDay() {
        static char day[9];
        std::time_t t = std::time(nullptr) + 8 * 3600;
        std::strftime(day, 9, "%Y%m%d", std::gmtime(&t));
        return day;
    }
    int QueryAsset(uint64_t session, int n) {
        PFXQueryAssetRsp row{0, 2300, 80};
        spi->OnQueryAsset(&row, nullptr, n, true, session);
        return 0;
    }
    int QueryPosition(const char*, uint64_t session, int n) {
        PFXQueryStkPositionRsp row{"600000", PFX_MKT_SH_A, 550, 200, 15};
        spi->OnQueryPosition(&row, nullptr, n-1, true, session);
        spi->OnQueryPosition(&row, nullptr, n, true, session+1);
        spi->OnQueryPosition(&row, nullptr, n, false, session);
        PFXQueryStkPositionRsp second{"000001", PFX_MKT_SZ_A, 300, 0, 34};
        spi->OnQueryPosition(&second, nullptr, n, true, session);
        return 0;
    }
    int QueryOrdersByPage(const PFXQueryOrderByPageReq* req, uint64_t session, int n) {
        if (!order.order_pfx_id) {
            spi->OnQueryOrderByPage(nullptr, req->req_count, 0, 0, n, true, session);
        } else if (req->reference == 0) {
            // A complete page of terminal rows must not end the search.
            auto done = order;
            done.order_status = 1;
            for (int i = 1; i <= req->req_count; ++i)
                spi->OnQueryOrderByPage(&done, req->req_count, i, 2000+i, n, i == req->req_count, session);
        } else if (req->reference == -1) {
            spi->OnQueryOrderByPage(&order, req->req_count, 2, 0, n, true, session);
        } else if (req->reference == 2000 + req->req_count) {
            spi->OnQueryOrderByPage(&order, req->req_count, 1, 5000, n, true, session);
        } else return -1;
        return 0;
    }
    int QueryOrderByPFXID(uint64_t oid, uint64_t session, int n) {
        if (oid == 1) {
#ifdef TEST_EMT
            spi->OnDisconnected(-1);
#else
            spi->OnDisconnected(session, -1);
#endif
            return 0;
        }
        spi->OnQueryOrder(&order, nullptr, n, true, session);
        return 0;
    }
    uint64_t InsertOrder(PFXOrderInsertInfo* in, uint64_t) {
        if (in->market != PFX_MKT_SH_A || in->side != PFX_SIDE_SELL || in->price_type != PFX_PRICE_LIMIT ||
            in->business_type != PFX_BUSINESS_TYPE_CASH || in->price != 12.35) return 0;
        order = {UINT64_MAX-2, in->order_client_id, 2, in->quantity, 100, 1270, in->market,
                 in->price_type, in->side, in->business_type, "600000", in->price};
        return order.order_pfx_id;
    }
    uint64_t CancelOrder(uint64_t id, uint64_t) {
        if (id != order.order_pfx_id) return 0;
        order.order_status = 3;
        return 8;
    }
};
}
