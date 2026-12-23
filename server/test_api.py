"""오늘도 안녕 API 서버 자동 검증 (실제 HTTP 요청)

임시 포트로 Flask 서버를 띄우고 create → join → checkin → note → color → get → health 흐름과
오류 응답(404/400), CORS 헤더를 실제 HTTP 로 확인한 뒤 서버를 종료한다.

실행:  python test_api.py
"""
import json
import os
import tempfile
import threading
import urllib.error
import urllib.request

import app as app_module
from werkzeug.serving import make_server

PORT = int(os.environ.get("TEST_PORT", "5187"))
BASE = f"http://127.0.0.1:{PORT}"


def call(method, path, body=None, headers=None):
    data = None
    hdrs = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(BASE + path, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            raw = r.read().decode("utf-8")
            return r.status, dict(r.headers), (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        return e.code, dict(e.headers), (json.loads(raw) if raw else {})


def raw_get(path):
    req = urllib.request.Request(BASE + path, method="GET")
    with urllib.request.urlopen(req, timeout=10) as r:
        return r.status, dict(r.headers), r.read()


def main():
    tmp = tempfile.mkdtemp(prefix="todayhi-test-")
    app_module.DB_PATH = os.path.join(tmp, "test.db")
    with app_module.app.app_context():
        app_module.init_db()

    server = make_server("127.0.0.1", PORT, app_module.app)
    th = threading.Thread(target=server.serve_forever, daemon=True)
    th.start()
    ok = 0
    try:
        # 1) health
        st, hd, j = call("GET", "/api/health")
        assert st == 200 and j["ok"] and j["service"] == "today-hi", (st, j)
        assert hd.get("Access-Control-Allow-Origin") == "*", hd
        print("GET  /api/health ->", st, j)
        ok += 1

        # 2) create
        st, hd, j = call("POST", "/api/pair/create", {"name": "동현"})
        assert st == 201 and j["ok"] and j["side"] == "a" and len(j["code"]) == 6, (st, j)
        code = j["code"]
        print("POST /api/pair/create ->", st, {"code": code, "side": j["side"]})
        ok += 1

        # 3) join
        st, hd, j = call("POST", "/api/pair/join", {"code": code, "name": "어머니"})
        assert st == 200 and j["side"] == "b" and j["pair"]["b"]["name"] == "어머니", (st, j)
        print("POST /api/pair/join ->", st, {"code": j["code"], "side": j["side"]})
        ok += 1

        # 4) checkin (새로 만들면 201)
        st, hd, j = call("POST", "/api/checkin", {"code": code, "side": "a", "colorIdx": 3, "hm": "09:10"})
        assert st == 201 and j["created"] is True and j["pair"]["a"]["today"]["hm"] == "09:10", (st, j)
        assert j["pair"]["colorIdx"] == 3, j["pair"]
        print("POST /api/checkin (first) ->", st, {"created": j["created"], "colorIdx": j["pair"]["colorIdx"]})
        ok += 1

        # 5) checkin upsert (업데이트면 200)
        st, hd, j = call("POST", "/api/checkin", {"code": code, "side": "a", "colorIdx": 3, "hm": "09:12"})
        assert st == 200 and j["created"] is False and j["pair"]["a"]["today"]["hm"] == "09:12", (st, j)
        print("POST /api/checkin (update) ->", st, {"created": j["created"]})
        ok += 1

        # 6) note
        st, hd, j = call("POST", "/api/note", {"code": code, "side": "a", "text": "잘 잤어요"})
        assert st == 200 and j["pair"]["a"]["note"]["text"] == "잘 잤어요", (st, j)
        print("POST /api/note ->", st, j["pair"]["a"]["note"])
        ok += 1

        # 7) color
        st, hd, j = call("POST", "/api/color", {"code": code, "colorIdx": 5})
        assert st == 200 and j["pair"]["colorIdx"] == 5 and j["pair"]["a"]["today"]["colorIdx"] == 5, (st, j)
        print("POST /api/color ->", st, {"colorIdx": j["pair"]["colorIdx"]})
        ok += 1

        # 8) get pair
        st, hd, j = call("GET", f"/api/pair/{code}")
        assert st == 200 and j["ok"] and len(j["week"]) >= 1, (st, j)
        assert j["a"]["today"]["colorIdx"] == 5 and j["b"]["today"] is None
        print("GET  /api/pair/<code> ->", st, {"week": j["week"]})
        ok += 1

        # 9) 오류 응답
        st, hd, j = call("GET", "/api/pair/ZZZZZZ")
        assert st == 404 and j["ok"] is False, (st, j)
        print("GET  /api/pair/ZZZZZZ ->", st, j)
        ok += 1

        st, hd, j = call("POST", "/api/checkin", {"code": code, "side": "x", "colorIdx": 1})
        assert st == 400, (st, j)
        print("POST /api/checkin (bad side) ->", st, j)
        ok += 1

        st, hd, j = call("POST", "/api/color", {"code": code, "colorIdx": 9})
        assert st == 400, (st, j)
        print("POST /api/color (bad colorIdx) ->", st, j)
        ok += 1

        # 10) CORS preflight
        st, hd, j = call("OPTIONS", "/api/checkin", headers={"Origin": "null", "Access-Control-Request-Method": "POST"})
        assert st == 204 and hd.get("Access-Control-Allow-Origin") == "*", (st, hd)
        print("OPTIONS /api/checkin ->", st, {"allow-origin": hd.get("Access-Control-Allow-Origin")})
        ok += 1

        # 11) 아이폰 PWA 웹 화면 · 매니페스트 · 아이콘 · 정적 파일
        st, hd, body = raw_get("/")
        html = body.decode("utf-8")
        assert st == 200 and "text/html" in hd.get("Content-Type", ""), (st, hd)
        assert "apple-mobile-web-app-capable" in html and "manifest.webmanifest" in html and "오늘도 안녕" in html
        print("GET  / ->", st, hd.get("Content-Type"), len(body), "bytes")
        ok += 1

        st, hd, body = raw_get("/manifest.webmanifest")
        mf = json.loads(body.decode("utf-8"))
        assert st == 200 and "manifest+json" in hd.get("Content-Type", ""), (st, hd)
        assert mf["name"] == "오늘도 안녕" and mf["display"] == "standalone" and mf["start_url"] == "/"
        assert mf["theme_color"] == "#141820" and mf["background_color"] == "#141820"
        print("GET  /manifest.webmanifest ->", st, hd.get("Content-Type"), mf["name"], mf["display"])
        ok += 1

        for path, ctype in (
            ("/icons/icon-180.png", "image/png"),
            ("/icons/icon-192.png", "image/png"),
            ("/icons/icon-512.png", "image/png"),
            ("/app.js", "javascript"),
            ("/styles.css", "text/css"),
            ("/privacy-policy.html", "text/html"),
            ("/terms.html", "text/html"),
        ):
            st, hd, body = raw_get(path)
            assert st == 200 and ctype in hd.get("Content-Type", "") and len(body) > 100, (path, st, hd)
            print("GET ", path, "->", st, hd.get("Content-Type"), len(body), "bytes")
            ok += 1

        st, hd, j = call("GET", "/api/info")
        assert st == 200 and j["ok"] and "GET /" in j["endpoints"], (st, j)
        print("GET  /api/info ->", st, {"service": j["service"]})
        ok += 1

        print(f"\nALL PASSED ({ok} checks) on port {PORT}")
    finally:
        server.shutdown()
        print("server stopped")


if __name__ == "__main__":
    main()
