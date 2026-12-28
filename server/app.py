"""
오늘도 안녕 (Today Hi) — 짝 연결 · 안부 동기화 API 서버
Flask + PostgreSQL(Render 등) / SQLite(로컬) + CORS

실행:
    pip install -r requirements.txt
    python app.py            # 기본 0.0.0.0:5000 (Render 등에서는 PORT 환경변수 사용)

환경변수:
    PORT         서버 포트 (기본 5000)
    TODAYHI_DB   SQLite 파일 경로 (기본 server/data/todayhi.db)
    DATABASE_URL PostgreSQL 접속 주소 (postgres:// 또는 postgresql://).
                 설정되어 있으면 PostgreSQL 을 쓰고, 없으면 SQLite 를 쓴다.
"""
import mimetypes
import os
import re
import random
import sqlite3
import threading
import time
from datetime import date, datetime, timedelta, timezone

from flask import Flask, g, jsonify, request, send_from_directory

# v1.1.0 하트 버튼 이미지(.webp)가 image/webp 로 서빙되게 (일부 리눅스 mimetypes 에 없음)
mimetypes.add_type("image/webp", ".webp")

KST = timezone(timedelta(hours=9))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DOCS_DIR = os.path.join(os.path.dirname(BASE_DIR), "docs")
WEB_DIR = os.path.join(BASE_DIR, "web")
ICONS_DIR = os.path.join(WEB_DIR, "icons")
DB_PATH = os.environ.get(
    "TODAYHI_DB", os.path.join(BASE_DIR, "data", "todayhi.db")
)

# Render PostgreSQL 은 postgres:// 로 시작하는 URL 을 주기도 하는데 psycopg 는 postgresql:// 를 쓴다
DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
USE_POSTGRES = DATABASE_URL.startswith("postgresql://")
DB_KIND = "postgres" if USE_POSTGRES else "sqlite"

if USE_POSTGRES:
    import psycopg
    from psycopg.rows import dict_row

    INTEGRITY_ERRORS = (psycopg.errors.IntegrityError,)
else:
    INTEGRITY_ERRORS = (sqlite3.IntegrityError,)

# 0/O, 1/I 처럼 헷갈리는 글자는 뺀 6자리 초대 코드용 글자
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CODE_RE = re.compile(r"^[A-Z0-9]{6}$")
COLOR_COUNT = 7  # 오늘의 안부 색 7가지
HM_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
MAX_NAME = 24
MAX_NOTE = 60

app = Flask(__name__)
app.config["JSON_AS_ASCII"] = False
try:
    app.json.ensure_ascii = False  # 한글이 \uXXXX 대신 그대로 보이게
except Exception:
    pass

SCHEMA_STATEMENTS = (
    """
    CREATE TABLE IF NOT EXISTS pairs (
        code       TEXT PRIMARY KEY,
        created_at BIGINT NOT NULL,
        a_name     TEXT NOT NULL,
        b_name     TEXT,
        color_idx  INTEGER,
        color_date TEXT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS checkins (
        code      TEXT NOT NULL,
        side      TEXT NOT NULL CHECK(side IN ('a', 'b')),
        date      TEXT NOT NULL,
        color_idx INTEGER NOT NULL,
        hm        TEXT NOT NULL,
        ts        BIGINT NOT NULL,
        PRIMARY KEY (code, side, date),
        FOREIGN KEY (code) REFERENCES pairs(code) ON DELETE CASCADE
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS notes (
        code TEXT NOT NULL,
        side TEXT NOT NULL CHECK(side IN ('a', 'b')),
        date TEXT NOT NULL,
        text TEXT NOT NULL,
        ts   BIGINT NOT NULL,
        PRIMARY KEY (code, side, date),
        FOREIGN KEY (code) REFERENCES pairs(code) ON DELETE CASCADE
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_checkins_code_date ON checkins(code, date)",
)


class PgConnection:
    """sqlite3.Connection 처럼 execute()/commit()/close() 를 쓰기 위한 psycopg 래퍼.

    SQL 의 '?' 자리표시자를 PostgreSQL 용 '%s' 로 바꿔 실행한다.
    행은 dict_row 로 받아 sqlite3.Row 와 같게 r["컬럼"] 로 읽는다.
    """

    def __init__(self, conn):
        self._conn = conn

    def execute(self, sql, params=()):
        cur = self._conn.cursor()
        cur.execute(sql.replace("?", "%s"), params)
        return cur

    def commit(self):
        self._conn.commit()

    def rollback(self):
        self._conn.rollback()

    def close(self):
        self._conn.close()


_initialized_key = None
_init_lock = threading.Lock()


def _db_key():
    """초기화 여부를 가릴 키. PostgreSQL 은 비밀번호가 전역에 남지 않게 호스트·DB 이름만 쓴다."""
    if USE_POSTGRES:
        return "postgres:" + DATABASE_URL.rsplit("@", 1)[-1]
    return "sqlite:" + DB_PATH


def ensure_db():
    """gunicorn 등으로 import 되어 바로 요청이 와도 테이블이 준비되어 있게 지연 초기화."""
    global _initialized_key
    key = _db_key()
    if _initialized_key != key:
        with _init_lock:
            if _initialized_key != key:
                init_db()
                _initialized_key = key


def _connect_postgres():
    # Supabase Session Pooler(pgbouncer) 경유 시 서버 측 준비된 문(prepared statement) 캐시를 끈다
    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        connect_timeout=10,
        prepare_threshold=None,
    )


# ----------------------------------------------------------------------------
# DB
# ----------------------------------------------------------------------------
def get_db():
    if "db" not in g:
        ensure_db()
        if USE_POSTGRES:
            g.db = PgConnection(_connect_postgres())
        else:
            os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
            g.db = sqlite3.connect(DB_PATH, timeout=10)
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    if USE_POSTGRES:
        con = _connect_postgres()
        try:
            with con.cursor() as cur:
                for stmt in SCHEMA_STATEMENTS:
                    cur.execute(stmt)
            con.commit()
        finally:
            con.close()
        return
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    try:
        for stmt in SCHEMA_STATEMENTS:
            con.execute(stmt)
        con.commit()
    finally:
        con.close()


# ----------------------------------------------------------------------------
# 유틸
# ----------------------------------------------------------------------------
def now_ms():
    return int(time.time() * 1000)


def today_str():
    return datetime.now(KST).date().isoformat()


def now_hm():
    return datetime.now(KST).strftime("%H:%M")


def error(message, status):
    return jsonify({"ok": False, "error": message}), status


def body_json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None
    return data


def valid_date(s):
    if not isinstance(s, str) or len(s) != 10:
        return None
    try:
        return date.fromisoformat(s).isoformat()
    except ValueError:
        return None


def valid_code(code):
    if not isinstance(code, str):
        return None
    c = code.strip().upper()
    return c if CODE_RE.match(c) else None


def side_of(raw):
    if raw in ("a", "b"):
        return raw
    return None


def side_dict(db, code, side, name, joined, today):
    if not joined:
        return None
    row = db.execute(
        "SELECT date, color_idx, hm, ts FROM checkins WHERE code = ? AND side = ? AND date = ?",
        (code, side, today),
    ).fetchone()
    note = db.execute(
        "SELECT date, text FROM notes WHERE code = ? AND side = ? AND date = ?",
        (code, side, today),
    ).fetchone()
    last = db.execute(
        "SELECT MAX(ts) AS t FROM checkins WHERE code = ? AND side = ?",
        (code, side),
    ).fetchone()
    return {
        "name": name or "",
        "joined": True,
        "lastTs": (last["t"] if last and last["t"] else 0),
        "today": (
            {
                "date": row["date"],
                "hm": row["hm"],
                "colorIdx": row["color_idx"],
                "ts": row["ts"],
            }
            if row
            else None
        ),
        "note": {"date": note["date"], "text": note["text"]} if note else None,
    }


def week_dict(db, code, today):
    start = (date.fromisoformat(today) - timedelta(days=6)).isoformat()
    week = {}
    for r in db.execute(
        "SELECT side, date, color_idx, hm FROM checkins "
        "WHERE code = ? AND date BETWEEN ? AND ?",
        (code, start, today),
    ):
        week.setdefault(r["date"], {})[r["side"]] = {
            "c": r["color_idx"],
            "hm": r["hm"],
        }
    return week


def pair_to_dict(db, row, today=None):
    today = today or today_str()
    code = row["code"]
    return {
        "ok": True,
        "code": code,
        "date": today,
        "colorIdx": row["color_idx"],
        "colorDate": row["color_date"],
        "createdAt": row["created_at"],
        "a": side_dict(db, code, "a", row["a_name"], True, today),
        "b": side_dict(db, code, "b", row["b_name"], bool(row["b_name"]), today),
        "week": week_dict(db, code, today),
    }


def get_pair_row(db, code):
    return db.execute("SELECT * FROM pairs WHERE code = ?", (code,)).fetchone()


# ----------------------------------------------------------------------------
# CORS (모든 응답 + OPTIONS 프리플라이트)
# ----------------------------------------------------------------------------
@app.after_request
def add_cors_headers(resp):
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept"
    resp.headers["Access-Control-Max-Age"] = "600"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        return ("", 204)
    return None


# ----------------------------------------------------------------------------
# API
# ----------------------------------------------------------------------------
@app.get("/api/health")
def health():
    db = get_db()
    pairs = db.execute("SELECT COUNT(*) AS n FROM pairs").fetchone()["n"]
    return jsonify(
        {
            "ok": True,
            "service": "today-hi",
            "version": "1.1.1",
            "time": datetime.now(KST).isoformat(timespec="seconds"),
            "pairs": pairs,
            "db": DB_KIND,
        }
    )


# [임시] Supabase 이전용 1회성 데이터 내보내기 — 이전 완료 직후 이 블록을 삭제한다.
@app.get("/api/_migrate/export")
def _migrate_export():
    token = request.headers.get("X-Export-Token", "")
    if USE_POSTGRES and token and token == DATABASE_URL:
        db = get_db()
        return jsonify(
            {
                "ok": True,
                "pairs": [dict(r) for r in db.execute("SELECT * FROM pairs ORDER BY created_at").fetchall()],
                "checkins": [dict(r) for r in db.execute("SELECT * FROM checkins").fetchall()],
                "notes": [dict(r) for r in db.execute("SELECT * FROM notes").fetchall()],
            }
        )
    return jsonify({"ok": False, "error": "Not found"}), 404


@app.post("/api/pair/create")
def pair_create():
    data = body_json()
    if data is None:
        return error("JSON 본문이 필요해요", 400)
    name = str(data.get("name") or "").strip()[:MAX_NAME] or "나"
    db = get_db()

    code = None
    for _ in range(30):
        cand = "".join(random.choice(CODE_ALPHABET) for _ in range(6))
        try:
            db.execute(
                "INSERT INTO pairs (code, created_at, a_name) VALUES (?, ?, ?)",
                (cand, now_ms(), name),
            )
            db.commit()
            code = cand
            break
        except INTEGRITY_ERRORS:
            db.rollback()
            continue
    if code is None:
        return error("초대 코드를 만들지 못했어요. 잠시 후 다시 시도해 주세요", 503)

    row = get_pair_row(db, code)
    return (
        jsonify(
            {
                "ok": True,
                "code": code,
                "side": "a",
                "pair": pair_to_dict(db, row),
            }
        ),
        201,
    )


@app.post("/api/pair/join")
def pair_join():
    data = body_json()
    if data is None:
        return error("JSON 본문이 필요해요", 400)
    code = valid_code(data.get("code"))
    if not code:
        return error("초대 코드는 영문·숫자 6자리예요", 400)
    name = str(data.get("name") or "").strip()[:MAX_NAME] or "함께하는 분"

    db = get_db()
    row = get_pair_row(db, code)
    if row is None:
        return error("초대 코드를 찾을 수 없어요", 404)

    db.execute("UPDATE pairs SET b_name = ? WHERE code = ?", (name, code))
    db.commit()
    row = get_pair_row(db, code)
    return jsonify(
        {
            "ok": True,
            "code": code,
            "side": "b",
            "pair": pair_to_dict(db, row),
        }
    )


@app.get("/api/pair/<code>")
def pair_get(code):
    code = valid_code(code)
    if not code:
        return error("초대 코드는 영문·숫자 6자리예요", 400)
    today = today_str()
    q = request.args.get("date")
    if q:
        d = valid_date(q)
        if not d:
            return error("날짜는 YYYY-MM-DD 형식이어야 해요", 400)
        today = d
    db = get_db()
    row = get_pair_row(db, code)
    if row is None:
        return error("초대 코드를 찾을 수 없어요", 404)
    return jsonify(pair_to_dict(db, row, today))


@app.post("/api/checkin")
def checkin():
    data = body_json()
    if data is None:
        return error("JSON 본문이 필요해요", 400)
    code = valid_code(data.get("code"))
    side = side_of(data.get("side"))
    if not code:
        return error("초대 코드는 영문·숫자 6자리예요", 400)
    if not side:
        return error("side 는 'a' 또는 'b' 여야 해요", 400)

    try:
        color_idx = int(data.get("colorIdx"))
    except (TypeError, ValueError):
        return error("colorIdx 는 0~6 숫자여야 해요", 400)
    if color_idx < 0 or color_idx >= COLOR_COUNT:
        return error("colorIdx 는 0~6 숫자여야 해요", 400)

    today = today_str()
    d = valid_date(data.get("date")) or today
    hm = data.get("hm")
    if not isinstance(hm, str) or not HM_RE.match(hm):
        hm = now_hm()

    db = get_db()
    row = get_pair_row(db, code)
    if row is None:
        return error("초대 코드를 찾을 수 없어요", 404)

    existed = db.execute(
        "SELECT 1 FROM checkins WHERE code = ? AND side = ? AND date = ?",
        (code, side, d),
    ).fetchone()
    db.execute(
        "INSERT INTO checkins (code, side, date, color_idx, hm, ts) VALUES (?, ?, ?, ?, ?, ?) "
        "ON CONFLICT(code, side, date) DO UPDATE SET color_idx = excluded.color_idx, "
        "hm = excluded.hm, ts = excluded.ts",
        (code, side, d, color_idx, hm, now_ms()),
    )
    # 오늘의 함께 색이 아직 정해지지 않았으면 이 체크인의 색을 오늘 색으로 삼는다
    if d == today and row["color_date"] != today:
        db.execute(
            "UPDATE pairs SET color_idx = ?, color_date = ? WHERE code = ?",
            (color_idx, today, code),
        )
    db.commit()
    row = get_pair_row(db, code)
    return (
        jsonify(
            {
                "ok": True,
                "created": existed is None,
                "pair": pair_to_dict(db, row),
            }
        ),
        201 if existed is None else 200,
    )


@app.post("/api/note")
def note():
    data = body_json()
    if data is None:
        return error("JSON 본문이 필요해요", 400)
    code = valid_code(data.get("code"))
    side = side_of(data.get("side"))
    if not code:
        return error("초대 코드는 영문·숫자 6자리예요", 400)
    if not side:
        return error("side 는 'a' 또는 'b' 여야 해요", 400)
    text = str(data.get("text") or "").strip()[:MAX_NOTE]
    d = valid_date(data.get("date")) or today_str()

    db = get_db()
    row = get_pair_row(db, code)
    if row is None:
        return error("초대 코드를 찾을 수 없어요", 404)

    if text:
        db.execute(
            "INSERT INTO notes (code, side, date, text, ts) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT(code, side, date) DO UPDATE SET text = excluded.text, ts = excluded.ts",
            (code, side, d, text, now_ms()),
        )
    else:
        db.execute(
            "DELETE FROM notes WHERE code = ? AND side = ? AND date = ?",
            (code, side, d),
        )
    db.commit()
    row = get_pair_row(db, code)
    return jsonify({"ok": True, "pair": pair_to_dict(db, row)})


@app.post("/api/color")
def color():
    data = body_json()
    if data is None:
        return error("JSON 본문이 필요해요", 400)
    code = valid_code(data.get("code"))
    if not code:
        return error("초대 코드는 영문·숫자 6자리예요", 400)
    try:
        color_idx = int(data.get("colorIdx"))
    except (TypeError, ValueError):
        return error("colorIdx 는 0~6 숫자여야 해요", 400)
    if color_idx < 0 or color_idx >= COLOR_COUNT:
        return error("colorIdx 는 0~6 숫자여야 해요", 400)
    d = valid_date(data.get("date")) or today_str()

    db = get_db()
    row = get_pair_row(db, code)
    if row is None:
        return error("초대 코드를 찾을 수 없어요", 404)

    db.execute(
        "UPDATE pairs SET color_idx = ?, color_date = ? WHERE code = ?",
        (color_idx, d, code),
    )
    # 그 날짜에 이미 켜 둔 무드등이 있으면 함께 새 색으로 바꾼다
    db.execute(
        "UPDATE checkins SET color_idx = ? WHERE code = ? AND date = ?",
        (color_idx, code, d),
    )
    db.commit()
    row = get_pair_row(db, code)
    return jsonify({"ok": True, "pair": pair_to_dict(db, row)})


# ----------------------------------------------------------------------------
# 웹(PWA) 화면 · 정적 파일 · 약관·개인정보 문서 서빙
# ----------------------------------------------------------------------------
def _web_file(filename, mimetype, cache="no-cache"):
    resp = send_from_directory(WEB_DIR, filename, mimetype=mimetype)
    resp.headers["Cache-Control"] = cache
    return resp


@app.get("/")
def index():
    """아이폰 사파리 '홈 화면에 추가'용 PWA 화면 (server/web/index.html)"""
    return _web_file("index.html", "text/html")


@app.get("/api/info")
def api_info():
    return jsonify(
        {
            "ok": True,
            "service": "오늘도 안녕 (Today Hi) API",
            "endpoints": [
                "GET /",
                "GET /manifest.webmanifest",
                "GET /api/health",
                "POST /api/pair/create",
                "POST /api/pair/join",
                "GET /api/pair/<code>",
                "POST /api/checkin",
                "POST /api/note",
                "POST /api/color",
            ],
        }
    )


@app.get("/manifest.webmanifest")
def web_manifest():
    return _web_file("manifest.webmanifest", "application/manifest+json")


@app.get("/app.js")
def web_app_js():
    return _web_file("app.js", "text/javascript")


@app.get("/styles.css")
def web_styles_css():
    return _web_file("styles.css", "text/css")


@app.get("/icons/<path:filename>")
def web_icons(filename):
    return send_from_directory(ICONS_DIR, filename, max_age=86400)


@app.get("/assets/<path:filename>")
def web_assets(filename):
    """v1.1.0 하트 버튼 이미지(실버 링 하트 · 사진용 링) 정적 파일"""
    return send_from_directory(os.path.join(WEB_DIR, "assets"), filename, max_age=86400)


@app.get("/favicon.ico")
def favicon():
    return send_from_directory(ICONS_DIR, "icon-192.png", mimetype="image/png", max_age=86400)


@app.get("/privacy-policy.html")
def privacy_policy():
    return send_from_directory(DOCS_DIR, "privacy-policy.html")


@app.get("/terms.html")
def terms():
    return send_from_directory(DOCS_DIR, "terms.html")


@app.errorhandler(404)
def not_found(_e):
    if request.path.startswith("/api/"):
        return error("요청한 주소를 찾을 수 없어요", 404)
    return error("페이지를 찾을 수 없어요", 404)


@app.errorhandler(405)
def method_not_allowed(_e):
    return error("이 주소에서는 지원하지 않는 요청 방식이에요", 405)


if __name__ == "__main__":
    ensure_db()
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port)
