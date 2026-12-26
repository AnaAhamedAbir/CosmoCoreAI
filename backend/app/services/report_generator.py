import os
import re
import io
import logging
from typing import Optional
import pandas as pd
import quantstats as qs
from weasyprint import HTML
import matplotlib.pyplot as plt

from app.core.storage_isolation import (
    ensure_within_directory,
    get_user_scoped_dir,
    sanitize_filename,
    sanitize_identifier,
)

logging.getLogger('matplotlib.font_manager').disabled = True
plt.rcParams['font.family'] = 'sans-serif'
plt.rcParams['font.sans-serif'] = ['Liberation Sans', 'DejaVu Sans', 'Arial', 'sans-serif']

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # backend/app
REPORT_DIR = os.path.join(BASE_DIR, "reports")  # backend/app/reports
os.makedirs(REPORT_DIR, exist_ok=True)

_ANCHOR_ID_RE = re.compile(r'(\b(?:id|name)\s*=\s*)(["\'])([^"\']+)\2', re.IGNORECASE)


def _clean_html_for_weasyprint(html_path: str) -> None:
    """
    Normalize QuantStats HTML before WeasyPrint PDF conversion:
    - Replace fullwidth/small percent glyph U+FE6A ('﹪') & U+FF05 ('％') with ASCII '%'
    - Deduplicate duplicate id/name anchors that trigger WeasyPrint 'Anchor defined twice' warnings
    """
    try:
        with open(html_path, "r", encoding="utf-8", errors="ignore") as f:
            html_content = f.read()

        html_content = html_content.replace("\ufe6a", "%").replace("\uff05", "%")

        seen_ids = {}

        def _dedup_anchor(match: re.Match) -> str:
            prefix, quote, val = match.group(1), match.group(2), match.group(3)
            key = val.lower()
            count = seen_ids.get(key, 0)
            seen_ids[key] = count + 1
            if count == 0:
                return match.group(0)
            return f"{prefix}{quote}{val}_{count}{quote}"

        html_content = _ANCHOR_ID_RE.sub(_dedup_anchor, html_content)

        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html_content)
    except Exception:
        pass


def build_report_filename(symbol: str, timeframe: str, task_id: str, fmt: str = "pdf") -> str:
    safe_symbol = sanitize_identifier(str(symbol or "UNKNOWN").replace("/", "_"))
    safe_tf = sanitize_identifier(str(timeframe or "1h"))
    safe_tid = sanitize_identifier(str(task_id))
    ext = "html" if fmt == "html" else "pdf"
    return sanitize_filename(f"report_{safe_symbol}_{safe_tf}_{safe_tid}.{ext}", allowed_extensions=(".pdf", ".html"))


def get_report_target_dir(user_id: Optional[int] = None, create: bool = True) -> str:
    if user_id:
        return get_user_scoped_dir(REPORT_DIR, int(user_id), create=create)
    if create:
        os.makedirs(REPORT_DIR, exist_ok=True)
    return REPORT_DIR


def generate_report(
    task_id: str,
    returns_json: str,
    symbol: str,
    timeframe: str,
    format: str = "pdf",
    user_id: Optional[int] = None,
) -> Optional[str]:
    try:
        if not returns_json:
            return None

        try:
            returns = pd.read_json(io.StringIO(returns_json), typ='series')
            returns.index = pd.to_datetime(returns.index)
            if returns.index.tz is not None:
                returns.index = returns.index.tz_localize(None)
            if returns.empty:
                return None
        except Exception as e:
            print(f"⚠️ Data conversion error: {e}")
            return None

        target_dir = get_report_target_dir(user_id=user_id, create=True)
        html_filename = build_report_filename(symbol, timeframe, task_id, fmt="html")
        file_path = ensure_within_directory(target_dir, os.path.join(target_dir, html_filename))

        qs.reports.html(returns, output=file_path, title=f"Backtest Report - {symbol}", download_filename=file_path)
        _clean_html_for_weasyprint(file_path)

        if format == "html":
            return file_path

        if format == "pdf":
            pdf_filename = build_report_filename(symbol, timeframe, task_id, fmt="pdf")
            pdf_path = ensure_within_directory(target_dir, os.path.join(target_dir, pdf_filename))
            HTML(filename=file_path).write_pdf(pdf_path)
            return pdf_path

        return None

    except Exception as e:
        import traceback
        print(f"❌ Report Generation Error: {e}")
        print(traceback.format_exc())
        return None