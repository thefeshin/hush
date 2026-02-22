import importlib

from app import config as config_module
from app.middleware import rate_limit as rate_limit_module


def test_rate_limiters_use_settings_at_module_init(monkeypatch):
    with monkeypatch.context() as env:
        env.setenv("HTTP_RATE_LIMIT_REQUESTS_PER_MINUTE", "600")
        env.setenv("HTTP_RATE_LIMIT_BURST_SIZE", "120")
        env.setenv("AUTH_RATE_LIMIT_REQUESTS_PER_MINUTE", "240")
        env.setenv("AUTH_RATE_LIMIT_BURST_SIZE", "60")

        importlib.reload(config_module)
        configured_rate_limits = importlib.reload(rate_limit_module)

        assert configured_rate_limits.rate_limiter.config.requests_per_minute == 600
        assert configured_rate_limits.rate_limiter.config.burst_size == 120
        assert (
            configured_rate_limits.auth_rate_limiter.config.requests_per_minute == 240
        )
        assert configured_rate_limits.auth_rate_limiter.config.burst_size == 60

    importlib.reload(config_module)
    importlib.reload(rate_limit_module)
