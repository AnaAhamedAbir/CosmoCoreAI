"""
GitHub Developer Activity Provider ("Hype vs Reality" SaaS Signal).
Uses the GitHub Public REST API (public-apis Development category).
- Works keyless (60 req/hr) or with optional GITHUB_TOKEN (5,000 req/hr).
- Heavily cached (6h TTL) in Redis/memory so SaaS multi-tenant usage stays well under rate limits.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from app.core.config import settings
from app.services.public_apis.crypto_market_provider import normalize_base_symbol
from app.services.public_apis.http_cache import public_http

logger = logging.getLogger(__name__)

# Verified primary protocol GitHub repositories
CRYPTO_GITHUB_REPOS: Dict[str, str] = {
    "BTC": "bitcoin/bitcoin",
    "ETH": "ethereum/go-ethereum",
    "SOL": "anza-xyz/agave",
    "BNB": "bnb-chain/bsc",
    "XRP": "XRPLF/rippled",
    "ADA": "IntersectMBO/cardano-node",
    "AVAX": "ava-labs/avalanchego",
    "LINK": "smartcontractkit/chainlink",
    "DOT": "paritytech/polkadot-sdk",
    "ARB": "OffchainLabs/nitro",
    "OP": "ethereum-optimism/optimism",
    "SUI": "MystenLabs/sui",
    "NEAR": "near/nearcore",
    "DOGE": "dogecoin/dogecoin",
    "UNI": "Uniswap/v4-core",
    "AAVE": "aave/aave-v3-core",
    "ATOM": "cosmos/cosmos-sdk",
    "LTC": "litecoin-project/litecoin",
    "APT": "aptos-labs/aptos-core",
    "INJ": "InjectiveLabs/injective-core",
}


class DevActivityProvider:
    GITHUB_API_BASE = "https://api.github.com"

    def _headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        tok = (settings.GITHUB_TOKEN or "").strip()
        if tok and not tok.lower().startswith(("your_", "placeholder")):
            headers["Authorization"] = f"Bearer {tok}"
        return headers

    async def get_dev_activity(self, symbol: str) -> Dict[str, Any]:
        """Fetch real GitHub repo telemetry + 30-day commit velocity + latest release."""
        base = normalize_base_symbol(symbol)
        repo_slug = CRYPTO_GITHUB_REPOS.get(base)
        if not repo_slug:
            return {
                "symbol": base,
                "available": False,
                "repo": None,
                "dev_score": 0,
                "verdict": "Unmapped Ecosystem",
                "source": "GitHub API",
            }

        cache_key = f"public:github:dev:{base}"

        async def _compute() -> Dict[str, Any]:
            since_iso = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
            repo_task = public_http.fetch_json(
                f"{self.GITHUB_API_BASE}/repos/{repo_slug}",
                provider="github",
                cache_key=f"public:gh:repo:{repo_slug}",
                ttl_seconds=21600,
                headers=self._headers(),
                timeout=8.0,
                cooldown_on_429=900,
            )
            commits_task = public_http.fetch_json(
                f"{self.GITHUB_API_BASE}/repos/{repo_slug}/commits",
                provider="github",
                cache_key=f"public:gh:commits30d:{repo_slug}",
                ttl_seconds=10800,
                params={"since": since_iso, "per_page": 100},
                headers=self._headers(),
                timeout=8.0,
                cooldown_on_429=900,
            )
            release_task = public_http.fetch_json(
                f"{self.GITHUB_API_BASE}/repos/{repo_slug}/releases/latest",
                provider="github",
                cache_key=f"public:gh:release:{repo_slug}",
                ttl_seconds=21600,
                headers=self._headers(),
                timeout=8.0,
                cooldown_on_429=900,
            )

            repo_data, commits_data, release_data = await asyncio.gather(
                repo_task, commits_task, release_task, return_exceptions=True
            )

            if not isinstance(repo_data, dict) or not repo_data.get("full_name"):
                return {
                    "symbol": base,
                    "available": False,
                    "repo": repo_slug,
                    "dev_score": 0,
                    "verdict": "Rate-Limited / Unavailable",
                    "source": "GitHub API",
                }

            stars = int(repo_data.get("stargazers_count") or 0)
            forks = int(repo_data.get("forks_count") or 0)
            open_issues = int(repo_data.get("open_issues_count") or 0)
            pushed_at = repo_data.get("pushed_at") or ""
            language = repo_data.get("language") or "Core"
            html_url = repo_data.get("html_url") or f"https://github.com/{repo_slug}"

            commits_30d = len(commits_data) if isinstance(commits_data, list) else 0
            unique_authors = set()
            if isinstance(commits_data, list):
                for c in commits_data:
                    author = ((c.get("author") or {}).get("login")) or (
                        ((c.get("commit") or {}).get("author") or {}).get("name")
                    )
                    if author:
                        unique_authors.add(author)

            latest_release = None
            latest_release_date = None
            if isinstance(release_data, dict) and release_data.get("tag_name"):
                latest_release = release_data.get("tag_name")
                latest_release_date = release_data.get("published_at")

            # Compute recency days since last push
            days_since_push = 99
            if pushed_at:
                try:
                    pdt = datetime.fromisoformat(pushed_at.replace("Z", "+00:00"))
                    days_since_push = max(0, (datetime.now(timezone.utc) - pdt).days)
                except Exception:
                    pass

            # Quantitative Dev Health Score (0-100):
            # 50% 30-day commit velocity (capped at 100 commits) + 25% active contributors + 15% recency + 10% adoption
            commit_pts = min(50.0, (commits_30d / 100.0) * 50.0)
            contrib_pts = min(25.0, (len(unique_authors) / 25.0) * 25.0)
            recency_pts = 15.0 if days_since_push <= 2 else 10.0 if days_since_push <= 7 else 5.0 if days_since_push <= 30 else 0.0
            adoption_pts = min(10.0, (stars / 15000.0) * 10.0)
            dev_score = int(round(commit_pts + contrib_pts + recency_pts + adoption_pts))

            if dev_score >= 75:
                tier = "Elite Core Building"
            elif dev_score >= 50:
                tier = "Active Development"
            elif dev_score >= 25:
                tier = "Moderate Maintenance"
            else:
                tier = "Low Dev Activity"

            return {
                "symbol": base,
                "available": True,
                "repo": repo_slug,
                "url": html_url,
                "language": language,
                "stars": stars,
                "forks": forks,
                "open_issues": open_issues,
                "commits_30d": commits_30d,
                "active_contributors_30d": len(unique_authors),
                "days_since_last_push": days_since_push,
                "pushed_at": pushed_at,
                "latest_release": latest_release,
                "latest_release_date": latest_release_date,
                "dev_score": dev_score,
                "verdict": tier,
                "source": "GitHub Public API",
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }

        return await public_http.get_or_compute(cache_key, ttl_seconds=10800, compute_fn=_compute)

    async def get_multi_asset_dev_leaderboard(
        self, symbols: Optional[List[str]] = None
    ) -> List[Dict[str, Any]]:
        targets = symbols or ["BTC", "ETH", "SOL", "LINK", "AVAX", "ARB"]
        results = await asyncio.gather(
            *[self.get_dev_activity(s) for s in targets], return_exceptions=True
        )
        valid = [r for r in results if isinstance(r, dict) and r.get("available")]
        valid.sort(key=lambda x: x.get("dev_score", 0), reverse=True)
        return valid


dev_activity_provider = DevActivityProvider()
