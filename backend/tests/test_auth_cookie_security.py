from app.routers import auth as auth_router


def test_should_use_secure_cookies_for_https_frontend(monkeypatch):
    monkeypatch.setattr(
        auth_router.settings,
        "FRONTEND_URL",
        "https://chat.example",
        raising=False,
    )

    assert auth_router.should_use_secure_cookies() is True


def test_should_use_secure_cookies_for_http_frontend(monkeypatch):
    monkeypatch.setattr(
        auth_router.settings,
        "FRONTEND_URL",
        "http://127.0.0.1:3000",
        raising=False,
    )

    assert auth_router.should_use_secure_cookies() is False
