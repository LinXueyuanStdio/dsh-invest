from functools import partial
from gateway import serve
from native import Trader

if __name__ == "__main__":
    serve("xtp", partial(Trader, "xtp"), modes=("testnet", "live"))
