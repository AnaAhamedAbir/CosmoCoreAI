"""
Unit tests for Exness server clock offset calibration from HTTP Date headers
so transient container/host clock drift never causes persistent 401 AUTH_INVALID_SIGNATURE.
"""

import email.utils
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from app.forex.services.exness_adapter import (
    _EXNESS_CLOCK_OFFSETS_MS,
    ExnessTraderAdapter,
    _clock_domain_for_url,
    sync_exness_clock_from_headers,
)


def test_exness_clock_offset_sync_and_signed_header_timestamp():
    _EXNESS_CLOCK_OFFSETS_MS.clear()
    domain = _clock_domain_for_url("https://ap-526243ef.exness-api.com")
    assert domain == "exness-api.com"

    # Simulate local clock lagging behind Exness server by +4.5 seconds
    req_t0 = 1_796_896_000.0
    req_t1 = 1_796_896_000.4
    srv_epoch = 1_796_896_004.0  # HTTP Date truncated second -> midpoint 1_796_896_004.5
    hdrs = {"Date": email.utils.formatdate(srv_epoch, usegmt=True)}

    offset = sync_exness_clock_from_headers(domain, hdrs, req_t0, req_t1, force=True)
    assert offset is not None
    assert 4100 <= offset <= 4500  # 1796896004.5 - 1796896000.2 = +4300ms

    # Verify adapter applies calibrated offset to EXN-TIMESTAMP automatically
    priv = Ed25519PrivateKey.generate().private_bytes_raw().hex()
    adapter = ExnessTraderAdapter(
        account_id="28000255000",
        api_key="test-key",
        private_key=priv,
        environment="demo",
    )
    import time
    before_ms = int(time.time() * 1000)
    signed = adapter._signed_headers("GET", "/v1/trading/access-point?account_id=28000255000")
    after_ms = int(time.time() * 1000)

    exn_ts = int(signed["EXN-TIMESTAMP"])
    assert before_ms + offset - 50 <= exn_ts <= after_ms + offset + 50
    _EXNESS_CLOCK_OFFSETS_MS.clear()
