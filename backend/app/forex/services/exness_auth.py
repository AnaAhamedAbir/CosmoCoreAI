"""
Exness Trader API v1.0.2 Ed25519 Request Signer.
Implements EXN-API-KEY / EXN-TIMESTAMP / EXN-DATA / EXN-SIGN / EXN-SIGN-VERSION / EXN-IDEMPOTENCY-KEY
strictly according to trading.public.yaml (OpenAPI 3.1.1).
"""

import base64
import hashlib
import json
import secrets
import time
from typing import Dict, Optional, Union

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def b64url_no_pad(data: bytes) -> str:
    """Encode bytes using base64url without '=' padding."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode_no_pad(text: str) -> bytes:
    """Decode base64 or base64url string with optional padding."""
    clean = text.strip().replace("-", "+").replace("_", "/")
    pad_len = (-len(clean)) % 4
    return base64.b64decode(clean + ("=" * pad_len))


def load_ed25519_private_key(raw_key: str) -> Ed25519PrivateKey:
    """
    Parse an Ed25519 private key supplied as:
    - PKCS8 PEM (`-----BEGIN PRIVATE KEY-----...`)
    - Raw 32-byte seed or 64-byte keypair in base64 / base64url / hex
    - PKCS8 DER encoded in base64 / base64url
    """
    text = str(raw_key or "").strip()
    if not text:
        raise ValueError("Exness Ed25519 private key is empty.")

    if "-----BEGIN" in text:
        loaded = serialization.load_pem_private_key(text.encode("utf-8"), password=None)
        if not isinstance(loaded, Ed25519PrivateKey):
            raise ValueError("PEM key is not an Ed25519 private key.")
        return loaded

    # Try hex (64 hex chars = 32 bytes, 128 hex chars = 64 bytes)
    hex_candidate = text.lower().removeprefix("0x")
    if len(hex_candidate) in (64, 128) and all(c in "0123456789abcdef" for c in hex_candidate):
        raw_bytes = bytes.fromhex(hex_candidate)
        seed = raw_bytes[:32]
        return Ed25519PrivateKey.from_private_bytes(seed)

    # Try base64 / base64url
    raw_bytes = b64url_decode_no_pad(text)
    if len(raw_bytes) in (32, 64):
        return Ed25519PrivateKey.from_private_bytes(raw_bytes[:32])

    # Try PKCS8 DER
    loaded = serialization.load_der_private_key(raw_bytes, password=None)
    if not isinstance(loaded, Ed25519PrivateKey):
        raise ValueError("Key bytes do not represent an Ed25519 private key.")
    return loaded


def generate_idempotency_key(prefix: str = "cc") -> str:
    """Generate a valid Exness idempotency key (5..128 chars, [A-Za-z0-9._~-])."""
    ts = int(time.time() * 1000)
    rand = secrets.token_hex(6)
    safe_prefix = "".join(c for c in prefix if c.isalnum() or c in "._~-") or "cc"
    return f"{safe_prefix}-{ts}-{rand}"[:128]


def sha256_b64url(body: Union[bytes, str, None]) -> str:
    """SHA-256 hash of request body encoded as base64url without padding."""
    if body is None:
        raw = b""
    elif isinstance(body, str):
        raw = body.encode("utf-8")
    else:
        raw = body
    digest = hashlib.sha256(raw).digest()
    return b64url_no_pad(digest)


def build_exness_signed_headers(
    *,
    api_key: str,
    private_key: Union[str, Ed25519PrivateKey],
    method: str,
    path_with_query: str,
    body: Union[bytes, str, None] = None,
    idempotency_key: Optional[str] = None,
    timestamp_ms: Optional[int] = None,
) -> Dict[str, str]:
    """
    Build all required `EXN-*` authentication headers for Exness REST and WebSocket handshake requests.

    Rules from trading.public.yaml:
    - For signed GET (and WebSocket GET handshake), `EXN-IDEMPOTENCY-KEY` must be present with empty value `""`.
    - For mutating requests (POST/PATCH/DELETE), `EXN-IDEMPOTENCY-KEY` must be 5..128 chars.
    - `EXN-SIGN` signs the decoded `EXN-DATA` JSON bytes (NOT the base64url string).
    """
    upper_method = method.strip().upper()
    ts_ms = int(timestamp_ms if timestamp_ms is not None else time.time() * 1000)

    if upper_method == "GET":
        idem = ""
    else:
        idem = (idempotency_key or generate_idempotency_key("cosmo")).strip()
        if not (5 <= len(idem) <= 128):
            idem = generate_idempotency_key("cosmo")

    body_hash = sha256_b64url(body)

    payload_obj = {
        "api_key": api_key.strip(),
        "idempotency_key": idem,
        "timestamp": ts_ms,
        "sign_version": 1,
        "method": upper_method,
        "path": path_with_query,
        "body_hash": body_hash,
    }
    # Compact UTF-8 JSON bytes; EXN-SIGN signs these decoded payload bytes
    payload_bytes = json.dumps(payload_obj, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    exn_data = b64url_no_pad(payload_bytes)

    key_obj = (
        private_key
        if isinstance(private_key, Ed25519PrivateKey)
        else load_ed25519_private_key(private_key)
    )
    signature_bytes = key_obj.sign(payload_bytes)
    exn_sign = b64url_no_pad(signature_bytes)

    return {
        "EXN-API-KEY": api_key.strip(),
        "EXN-IDEMPOTENCY-KEY": idem,
        "EXN-TIMESTAMP": str(ts_ms),
        "EXN-SIGN-VERSION": "1",
        "EXN-DATA": exn_data,
        "EXN-SIGN": exn_sign,
    }
