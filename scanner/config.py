"""Environment + user-adjustable filter settings (persisted to data/settings.json)."""
import json, os
from dataclasses import dataclass, asdict, fields
from pathlib import Path


def load_env(path=".env"):
    p = Path(path)
    if p.exists():
        for line in p.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.split("#")[0].strip().strip("\"'"))


def data_dir():
    d = Path(os.getenv("SCANNER_DATA_DIR", "data"))
    d.mkdir(parents=True, exist_ok=True)
    return d


@dataclass
class Settings:
    min_liquidity: float = 10000.0
    min_market_cap: float = 20000.0
    max_market_cap: float = 5000000.0
    min_volume: float = 1000.0  # 5-minute USD volume
    min_score: float = 60.0
    max_age_hours: float = 24.0


def validate(raw: dict) -> Settings:
    s = Settings()
    for f in fields(Settings):
        if f.name in raw:
            v = float(raw[f.name])
            if not (0 <= v < float("inf")):
                raise ValueError(f"{f.name} must be a non-negative number")
            setattr(s, f.name, v)
    if s.min_market_cap > s.max_market_cap:
        raise ValueError("Minimum market cap must not exceed maximum market cap")
    if s.min_score > 100:
        raise ValueError("Minimum score must be between 0 and 100")
    return s


def _path(path=None):
    return Path(path) if path else data_dir() / "settings.json"


def load_settings(path=None) -> Settings:
    try:
        return validate(json.loads(_path(path).read_text()))
    except (OSError, ValueError, TypeError):
        return Settings()


def save_settings(s: Settings, path=None):
    p = _path(path)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(asdict(s), indent=2))
    os.replace(tmp, p)
