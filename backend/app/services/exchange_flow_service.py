import aiohttp
import logging
from app.core.config import settings
from app.core.exchange_addresses import EXCHANGE_WALLETS

logger = logging.getLogger(__name__)

class ExchangeFlowService:
    @staticmethod
    async def fetch_latest_block_txs():
        """
        Fetch full transaction list from the latest Ethereum block.
        Uses Etherscan v2 API when ETHERSCAN_API_KEY is configured, and seamlessly falls back
        to PublicNode Ethereum Mainnet JSON-RPC (keyless, 100% live) otherwise.
        """
        key = (settings.ETHERSCAN_API_KEY or "").strip()
        has_etherscan_key = bool(key) and not key.lower().startswith(("your_", "placeholder"))

        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10)) as session:
            if has_etherscan_key:
                try:
                    url = f"https://api.etherscan.io/v2/api?chainid=1&module=proxy&action=eth_getBlockByNumber&tag=latest&boolean=true&apikey={key}"
                    async with session.get(url) as response:
                        if response.status == 200:
                            data = await response.json()
                            result = data.get("result")
                            if isinstance(result, dict) and result.get("transactions"):
                                return result["transactions"]
                except Exception as e:
                    logger.warning(f"Etherscan block fetch failed, falling back to Public ETH RPC: {e}")

            # Keyless real Ethereum Mainnet RPC fallback (eth_getBlockByNumber)
            try:
                rpc_payload = {
                    "jsonrpc": "2.0",
                    "method": "eth_getBlockByNumber",
                    "params": ["latest", True],
                    "id": 1,
                }
                async with session.post(
                    "https://ethereum-rpc.publicnode.com",
                    json=rpc_payload,
                    headers={"Content-Type": "application/json"},
                ) as response:
                    if response.status == 200:
                        data = await response.json()
                        result = data.get("result")
                        if isinstance(result, dict) and result.get("transactions"):
                            return result["transactions"]
            except Exception as e:
                logger.error(f"Public ETH RPC block fetch error: {e}")

            return []

    @staticmethod
    async def calculate_netflow():
        """
        Analyze latest block for Exchange Inflow vs Outflow.
        Returns real-time sentiment data.
        """
        transactions = await ExchangeFlowService.fetch_latest_block_txs()
        
        inflow_eth = 0.0
        outflow_eth = 0.0
        details = []

        if not transactions:
            return {
                "inflow_eth": 0,
                "outflow_eth": 0,
                "net_flow": 0,
                "sentiment": "Neutral (No Data)",
                "tx_count": 0
            }

        for tx in transactions:
            try:
                # Etherscan returns value in Wei (Hex)
                value_hex = tx.get("value", "0x0")
                value_wei = int(value_hex, 16)
                
                if value_wei == 0:
                    continue
                    
                eth_val = value_wei / 10**18
                
                to_addr = tx.get("to")
                from_addr = tx.get("from")
                
                # Normalize addresses
                if to_addr: to_addr = to_addr.lower()
                if from_addr: from_addr = from_addr.lower()

                # Logic:
                # INFLOW: User -> Exchange (Selling Pressure)
                if to_addr in EXCHANGE_WALLETS:
                    inflow_eth += eth_val
                    details.append(f"Inflow: {eth_val:.2f} ETH -> {EXCHANGE_WALLETS[to_addr]}")
                
                # OUTFLOW: Exchange -> User (Buying Pressure)
                if from_addr in EXCHANGE_WALLETS:
                    outflow_eth += eth_val
                    details.append(f"Outflow: {eth_val:.2f} ETH <- {EXCHANGE_WALLETS[from_addr]}")

            except Exception as e:
                continue

        net_flow = outflow_eth - inflow_eth
        
        # Sentiment Logic
        sentiment = "Neutral"
        if net_flow > 50: # Arbitrary threshold for Strong Buy
            sentiment = "Strong Buy (High Outflow)"
        elif net_flow > 0:
            sentiment = "Bullish (Net Outflow)"
        elif net_flow < -50:
            sentiment = "Strong Sell (High Inflow)"
        elif net_flow < 0:
            sentiment = "Bearish (Net Inflow)"

        return {
            "inflow_eth": round(inflow_eth, 4),
            "outflow_eth": round(outflow_eth, 4),
            "net_flow": round(net_flow, 4),
            "sentiment": sentiment,
            "tx_count": len(transactions),
            # "details": details # Optional: Enable for debugging
        }

exchange_flow_service = ExchangeFlowService()
