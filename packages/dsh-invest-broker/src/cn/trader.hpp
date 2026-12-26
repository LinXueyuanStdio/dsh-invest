// Local C ABI for one account. SDK calls originate only on the gateway thread.
// The SDK invokes its query callbacks on a different thread.
#pragma once
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <vector>

struct Cash { double available, withheld; };
struct Position { char ticker[16]; int64_t quantity, sellable; double average; };
struct Order { uint64_t id; uint32_t client; int32_t status; int64_t quantity, traded; double amount; };

struct OpenOrder {
    uint64_t id;
    char ticker[16];
    int64_t quantity, traded;
    double amount, price;
    int32_t isBuy;
};

enum class Kind { cash, positions, order, page };

class Session final : public Spi {
    std::mutex lock;
    std::condition_variable ready;
    int request = 0;
    Kind kind = Kind::cash;
    bool done = false, failed = false;
    std::atomic<bool> disconnected{false};
    std::atomic<uint64_t> session{0};
    std::vector<AssetRsp> funds;
    std::vector<PositionRsp> rows;
    std::vector<OrderRsp> orders;
    int64_t pageSize = 0, cursor = 0;

    template<typename T>
    void receive(Kind type, std::vector<T>& out, T* value, ErrorRsp* error, int n, bool last, uint64_t sid) {
        std::lock_guard<std::mutex> guard(lock);
        if (n != request || type != kind || sid != session || done) return;
        if (type == Kind::positions && !value && last && out.empty()
            && error && error->error_id == emptyPosition) error = nullptr;
        if ((error && error->error_id != 0) || (!value && !last)) failed = true;
        if (!failed && value) out.push_back(*value);
        if (last || failed) {
            done = true;
            ready.notify_one();
        }
    }

    template<typename F>
    bool query(Kind type, F send) {
        std::unique_lock<std::mutex> guard(lock);
        if (!online()) return false;
        kind = type;
        done = failed = false;
        funds.clear();
        rows.clear();
        orders.clear();
        int id = ++request;
        guard.unlock();
        int code = send(id);
        guard.lock();
        if (code == 0) {
            ready.wait_for(guard, std::chrono::seconds(5), [&] { return done || disconnected; });
        }
        bool success = code == 0 && done && !failed && online();
        done = true; // discard late callbacks after timeout
        return success;
    }

public:
    Api* api = nullptr;
    bool online() const { return session != 0 && !disconnected; }
    void bind(uint64_t sid) { session = sid; }
    uint64_t id() const { return session; }

    void markDisconnected() override {
        std::lock_guard<std::mutex> guard(lock);
        disconnected = true;
        ready.notify_one();
    }

    void OnQueryAsset(AssetRsp* value, ErrorRsp* error, int n, bool last, uint64_t sid) override {
        receive(Kind::cash, funds, value, error, n, last, sid);
    }

    void OnQueryPosition(PositionRsp* value, ErrorRsp* error, int n, bool last, uint64_t sid) override {
        receive(Kind::positions, rows, value, error, n, last, sid);
    }

    void OnQueryOrder(OrderRsp* value, ErrorRsp* error, int n, bool last, uint64_t sid) override {
        receive(Kind::order, orders, value, error, n, last, sid);
    }

    void OnQueryOrderByPage(OrderRsp* value, int64_t count, int64_t sequence, int64_t reference,
                            int n, bool last, uint64_t sid) override {
        std::lock_guard<std::mutex> guard(lock);
        if (n != request || kind != Kind::page || sid != session || done) return;
        if (sequence == 0) {
            failed = !last || !orders.empty();
        } else if (!value || count != pageSize || sequence > count ||
                   sequence != static_cast<int64_t>(orders.size()) + 1) {
            failed = true;
        } else {
            orders.push_back(*value);
            cursor = sequence == count ? reference : 0;
        }
        if (last || failed) {
            done = true;
            ready.notify_one();
        }
    }

    int page(int64_t& reference, OpenOrder* out, int capacity) {
        PageReq req{};
        req.req_count = pageSize = capacity;
        req.reference = reference;
        cursor = 0;
        if (!query(Kind::page, [&](int n){ return api->QueryOrdersByPage(&req, session, n); })) return -1;
        if (orders.size() == static_cast<size_t>(capacity) && (!cursor || reference == cursor)) return -1;
        reference = cursor;
        int count = 0;
        for (const auto& row : orders) {
            switch (row.order_status) {
                case 1: case 3: case 5: case 6: continue;
                case 2: case 4: break;
                default: return -1;
            }
            if (row.business_type != cashBusiness || row.price_type != limitPrice ||
                (row.side != buy && row.side != sell) || (row.market != sh && row.market != sz) ||
                row.ticker[6] || std::strspn(row.ticker, "0123456789") != 6) return -1;
            auto& item = out[count++];
            item.id = row.*orderId;
            std::memcpy(item.ticker, row.ticker, 6);
            std::memcpy(item.ticker+6, row.market == sh ? ".SH" : ".SZ", 4);
            item.quantity = row.quantity;
            item.traded = row.qty_traded;
            item.amount = row.trade_amount;
            item.price = row.price;
            item.isBuy = row.side == buy;
        }
        return count;
    }

    int cash(Cash& out) {
        if (!query(Kind::cash, [&](int n){ return api->QueryAsset(session, n); })) return 0;
        if (funds.size() != 1 || funds[0].account_type != normalAccount) return 0;
        out = {funds[0].buying_power, funds[0].withholding_amount};
        return 1;
    }

    int positions(Position* result, int capacity) {
        if (!query(Kind::positions, [&](int n){ return api->QueryPosition(nullptr, session, n); })) return -1;
        if (rows.size() > static_cast<size_t>(capacity)) return -1;
        int count = 0;
        for (const auto& row : rows) {
            if (row.total_qty == 0) continue;
            if (row.market != sh && row.market != sz) return -1;
            if (row.ticker[6] || std::strspn(row.ticker, "0123456789") != 6) return -1;
            auto& out = result[count++];
            std::memcpy(out.ticker, row.ticker, 6);
            std::memcpy(out.ticker + 6, row.market == sh ? ".SH" : ".SZ", 4);
            out.quantity = row.total_qty;
            out.sellable = row.sellable_qty;
            out.average = row.avg_price;
        }
        return count;
    }

    int lookup(uint64_t oid, Order& out) {
        if (!query(Kind::order, [&](int n){ return (api->*queryOrder)(oid, session, n); })) return 0;
        if (orders.size() != 1) return 0;
        const auto& row = orders[0];
        out = {row.*orderId, row.order_client_id, static_cast<int32_t>(row.order_status),
               row.quantity, row.qty_traded, row.trade_amount};
        return 1;
    }
};

static Session trader;

extern "C" {
int broker_open(const char* ip, int port, const char* account, const char* password,
                const char* key, int client, const char* directory, const char* local) {
    auto api = Api::CreateTraderApi(static_cast<uint8_t>(client), directory, logLevel);
    if (!api) return 0;
    trader.api = api;
    api->RegisterSpi(&trader);
    configure(api, key);
    api->SetSoftwareVersion("dsh-invest");
    trader.bind(api->Login(ip, port, account, password, protocol, local));
    return trader.online();
}

void broker_close() {
    if (!trader.api) return;
    if (trader.online()) trader.api->Logout(trader.id());
    trader.api->Release();
    trader.api = nullptr;
}

const char* broker_owner(uint64_t oid) {
    return trader.online() ? (trader.api->*orderAccount)(oid) : nullptr;
}
const char* broker_day() { return trader.online() ? trader.api->GetTradingDay() : nullptr; }
int broker_page(int64_t* cursor, OpenOrder* out, int capacity) {
    return trader.page(*cursor, out, capacity);
}
int broker_cash(Cash* out) { return trader.cash(*out); }
int broker_positions(Position* out, int capacity) { return trader.positions(out, capacity); }
int broker_order(uint64_t oid, Order* out) { return trader.lookup(oid, *out); }

uint64_t broker_place(const char* ticker, int isBuy, int64_t qty, double price, uint32_t client) {
    if (!trader.online() || std::strlen(ticker) != 9) return 0;
    Insert order{};
    order.order_client_id = client;
    order.market = std::strcmp(ticker + 6, ".SH") == 0 ? sh : sz;
    std::memcpy(order.ticker, ticker, 6);
    order.price_type = limitPrice;
    order.business_type = cashBusiness;
    order.side = isBuy ? buy : sell;
    order.quantity = qty;
    order.price = price;
    return trader.api->InsertOrder(&order, trader.id());
}

uint64_t broker_cancel(uint64_t oid) {
    return trader.online() ? trader.api->CancelOrder(oid, trader.id()) : 0;
}
}
