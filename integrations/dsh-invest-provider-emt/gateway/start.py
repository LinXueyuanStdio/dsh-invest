from functools import partial
from gateway import serve
from native import Trader

if __name__ == "__main__":
    serve("emt", partial(Trader, "emt"), modes=("testnet", "live"))
