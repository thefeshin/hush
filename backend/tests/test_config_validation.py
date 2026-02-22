import pytest

from app.config import Settings, validate_security_settings


def make_settings(**overrides) -> Settings:
    values = {
        "AUTH_HASH": "test-auth-hash",
        "KDF_SALT": "test-kdf-salt",
        "JWT_SECRET": "test-jwt-secret",
        "FAILURE_MODE": "ip_temp",
        "IP_BLOCK_MINUTES": 5,
        "MAX_AUTH_FAILURES": 5,
        "HTTP_RATE_LIMIT_REQUESTS_PER_MINUTE": 60,
        "HTTP_RATE_LIMIT_BURST_SIZE": 10,
        "AUTH_RATE_LIMIT_REQUESTS_PER_MINUTE": 10,
        "AUTH_RATE_LIMIT_BURST_SIZE": 3,
    }
    values.update(overrides)
    return Settings(**values)


def test_validate_security_settings_accepts_valid_values():
    settings = make_settings()
    validate_security_settings(settings)


def test_validate_security_settings_accepts_custom_positive_rate_limits():
    settings = make_settings(
        HTTP_RATE_LIMIT_REQUESTS_PER_MINUTE=600,
        HTTP_RATE_LIMIT_BURST_SIZE=120,
        AUTH_RATE_LIMIT_REQUESTS_PER_MINUTE=240,
        AUTH_RATE_LIMIT_BURST_SIZE=60,
    )
    validate_security_settings(settings)


@pytest.mark.parametrize("field_name", ["AUTH_HASH", "KDF_SALT", "JWT_SECRET"])
def test_validate_security_settings_rejects_empty_auth_secrets(field_name: str):
    settings = make_settings(**{field_name: ""})

    with pytest.raises(ValueError) as exc:
        validate_security_settings(settings)

    assert field_name in str(exc.value)


def test_validate_security_settings_rejects_invalid_failure_mode():
    settings = make_settings(FAILURE_MODE="block")

    with pytest.raises(ValueError) as exc:
        validate_security_settings(settings)

    assert "FAILURE_MODE" in str(exc.value)


def test_validate_security_settings_requires_positive_ip_block_for_ip_temp():
    settings = make_settings(FAILURE_MODE="ip_temp", IP_BLOCK_MINUTES=0)

    with pytest.raises(ValueError) as exc:
        validate_security_settings(settings)

    assert "IP_BLOCK_MINUTES" in str(exc.value)


@pytest.mark.parametrize(
    "field_name",
    [
        "HTTP_RATE_LIMIT_REQUESTS_PER_MINUTE",
        "HTTP_RATE_LIMIT_BURST_SIZE",
        "AUTH_RATE_LIMIT_REQUESTS_PER_MINUTE",
        "AUTH_RATE_LIMIT_BURST_SIZE",
    ],
)
@pytest.mark.parametrize("invalid_value", [0, -1])
def test_validate_security_settings_rejects_non_positive_rate_limits(
    field_name: str, invalid_value: int
):
    settings = make_settings(**{field_name: invalid_value})

    with pytest.raises(ValueError) as exc:
        validate_security_settings(settings)

    assert field_name in str(exc.value)
