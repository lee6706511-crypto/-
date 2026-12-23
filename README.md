# 오늘도 안녕 (Today Hi)

> 하루 한 번 톡 누르면, 두 사람의 도자기 무드등이 같은 색으로 물드는 안부 확인 안드로이드 앱

- 패키지명: `com.donghyeon.todayhi`
- 앱 이름: **오늘도 안녕**
- 버전: `1.0.0` (versionCode 1) · `minSdk 26` (Android 8.0+) · `targetSdk 36` (Android 16)
- 미리보기: [`assets/preview.png`](assets/preview.png) · 스토어 그래픽: [`assets/`](assets)

---

## 1. 무엇을 할 수 있나요?

| 기능 | 설명 |
|---|---|
| 🪔 두 개의 무드등 | 내 등 · 상대방 등. 톡 누르면 오늘의 안부 색으로 켜지고, 이미 켜져 있으면 색이 다음 색으로 바뀝니다. |
| 🎨 7가지 오늘의 안부 색 | 초록 숲 `#2F9E66` · 따뜻한 호박 `#D98A16` · 맑은 하늘 `#2B82C9` · 살구빛 노을 `#DC634D` · 포근한 보라 `#7D5EC9` · 시원한 청록 `#1A9691` · 장미빛 사랑 `#D15080` |
| 🌗 두 가지 빛 테마 | 고요한 **딥네이비** / 따뜻한 **웜크림** (자동: 폰의 다크·라이트 설정을 따라감) |
| 📱 홈 화면 위젯 | 앱을 열지 않아도 나와 상대방의 오늘 안부 색이 한눈에. 위젯을 톡 누르면 **바로 오늘 안부 체크인 + 앱 열기** |
| ✨ 동적 런처 아이콘 | 설정에서 “앱 아이콘 색도 함께 바꾸기”를 켜면, 오늘 안부 색으로 홈 화면 앱 아이콘이 실제로 바뀝니다 (`activity-alias` 8종 + `PackageManager.setComponentEnabledSetting`) |
| 🔔 24시간 미확인 알림 | 상대방이 24시간 넘게 확인하지 않으면 알림. 알림에서 **바로 안부 전화**(`ACTION_DIAL`) |
| 🕊️ 짝 연결 | 6자리 초대 코드로 누구와나 연결 (어머니↔나, 부부, 부모님↔자녀, 친구). Flask+SQLite 서버 포함 |
| 📴 오프라인 체험 모드 | 서버 주소 없이 설치 직후 바로 사용. 상대방 칸을 눌러 시뮬레이션, 로컬 저장 |
| 🗓️ 최근 7일 기록 | 연속 일수, 날짜별 두 사람의 안부 색 |
| 💬 빠른 한마디 | “잘 잤어요”, “식사 챙겼어요”, “집에 잘 있어요”, “사랑해요” + 2종 |
| ♿ 큰 글씨·높은 명암비 | 본문 최소 4.5:1 대비, 48dp 이상 터치 영역, 접근성 라벨, 모션 줄이기 대응 |

> ⚠️ **실기기 미테스트 안내**: 이 저장소의 APK는 로컬에서 `gradle assembleDebug` 빌드와 `apksigner verify`, `aapt2` 리소스·매니페스트 검사, 서버 API·웹 UI 자동 검증까지 마친 **디버그 빌드**입니다. 실제 갤럭시 Z 폴드6/어머니 폰에서의 설치·위젯·동적 아이콘·알림 동작은 아직 실기기로 확인하지 않았습니다. 설치 방법은 [`docs/today-hi-설치안내.md`](docs/today-hi-설치안내.md)를 참고하세요.

---

## 2. 폴더 구조

```
today-hi-app/
├─ android/                          # 안드로이드 프로젝트 (Java, 외부 라이브러리 없음)
│  ├─ app/src/main/
│  │  ├─ AndroidManifest.xml         # activity-alias 8종(런처 아이콘), 위젯/알림 리시버
│  │  ├─ java/com/donghyeon/todayhi/
│  │  │  ├─ MainActivity.java        # WebView 호스트 + edge-to-edge 인셋 + 위젯 체크인 처리
│  │  │  ├─ WebBridge.java           # JS ↔ 네이티브 브리지 (TodayHiNative)
│  │  │  ├─ AppState.java            # SharedPreferences 단일 저장소 + 스냅샷/서버 병합
│  │  │  ├─ IconSwitcher.java        # 동적 런처 아이콘 (activity-alias 전환)
│  │  │  ├─ TodayHiWidgetProvider.java # 홈 화면 위젯 (RemoteViews + 램프 비트맵)
│  │  │  ├─ ReminderScheduler.java   # AlarmManager 예약 (매일 20시 + 24시간 뒤)
│  │  │  ├─ ReminderReceiver.java    # 24시간 미확인·오늘 안부 잊음 알림 + 안부 전화 액션
│  │  │  └─ BootReceiver.java        # 재부팅/업데이트 후 예약·위젯 복구
│  │  ├─ res/
│  │  │  ├─ layout/widget_today_hi.xml
│  │  │  ├─ drawable/ic_fg_{default,forest,amber,sky,sunset,violet,teal,rose,mono}.xml
│  │  │  ├─ mipmap-anydpi-v26/ic_launcher_*.xml   # 8종 adaptive icon
│  │  │  └─ xml/widget_today_hi_info.xml
│  │  └─ assets/www/                 # 앱 화면 (index.html · styles.css · app.js)
│  ├─ build.gradle · settings.gradle · gradle.properties · gradlew
├─ server/
│  ├─ app.py                         # Flask + SQLite + CORS API
│  ├─ requirements.txt               # Flask, gunicorn
│  └─ test_api.py                    # 실제 HTTP 자동 검증 (12 checks)
├─ docs/
│  ├─ privacy-policy.html            # 개인정보 처리방침 (문의 lee6706@naver.com)
│  ├─ terms.html                     # 이용약관
│  └─ today-hi-설치안내.md            # 폴드6·어머니 폰 설치/Render 배포 안내
├─ assets/                           # 스토어 그래픽 (icon-512, feature-graphic, screenshots, preview)
├─ render.yaml                       # Render 배포용 블루프린트
├─ PLAY_STORE_KIT.md                 # 스토어 등록 문구·체크리스트·데이터 보안 양식
└─ README.md
```

---

## 3. 빌드 방법

필요한 것: **JDK 17+** (Temurin 21 권장), **Android SDK 36**, **build-tools 36.0.0**. 외부 Gradle 의존성은 Android Gradle Plugin 8.13.0 하나뿐이며, 앱 코드는 AndroidX 없이 순수 Java로 작성되어 APK가 매우 가볍습니다(~70KB).

```bash
export JAVA_HOME=/workspace/toolchain/jdk
export ANDROID_HOME=/workspace/toolchain/android-sdk
export PATH=$JAVA_HOME/bin:$ANDROID_HOME/build-tools/36.0.0:$ANDROID_HOME/platform-tools:$PATH

cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties
./gradlew assembleDebug            # → app/build/outputs/apk/debug/app-debug.apk
apksigner verify --verbose app/build/outputs/apk/debug/app-debug.apk
```

- 디버그 APK는 Android 디버그 키스토어로 서명됩니다 (`CN=Android Debug`).
- 릴리스(스토어용) 서명은 `android/keystore.properties`를 만들어 두면 `./gradlew bundleRelease`에 자동 적용됩니다.
  ```properties
  storeFile=/absolute/path/to/todayhi-release.jks
  storePassword=********
  keyAlias=todayhi
  keyPassword=********
  ```
- 웹 화면만 브라우저에서 미리 보기: `python3 -m http.server 8000 -d android/app/src/main/assets/www` → `http://localhost:8000` (네이티브 브리지가 없으므로 localStorage 체험 모드로 동작).

---

## 4. 서버 (짝 연결 동기화)

```bash
cd server
pip install -r requirements.txt
python app.py                     # 기본 0.0.0.0:5000 (PORT 환경변수로 변경)
# 또는 Render/Railway:  gunicorn -w 1 --threads 4 -b 0.0.0.0:$PORT app:app
```

- 데이터베이스: SQLite (`server/data/todayhi.db`, `TODAYHI_DB` 환경변수로 변경). 테이블은 첫 요청 시 자동 생성.
- CORS: 모든 응답에 `Access-Control-Allow-Origin: *`, `OPTIONS` 프리플라이트 204.
- 검증: `python3 test_api.py` — 임시 포트(5187)로 실제 HTTP 서버를 띄워 12개 검사 후 종료.

### API

| Method | Path | Body / Query | 응답 |
|---|---|---|---|
| GET | `/api/health` | – | `200 {"ok":true,"service":"today-hi","time":...,"pairs":N}` |
| POST | `/api/pair/create` | `{name}` | `201 {"ok":true,"code":"AB12CD","side":"a","pair":{...}}` |
| POST | `/api/pair/join` | `{code,name}` | `200 {"ok":true,"code","side":"b","pair":{...}}` · 없음 `404` |
| GET | `/api/pair/<code>` | `?date=YYYY-MM-DD`(선택) | `200 {ok,code,date,colorIdx,colorDate,a,b,week}` · 없음 `404` |
| POST | `/api/checkin` | `{code,side,colorIdx,hm?,date?}` | 신규 `201` / 갱신 `200` `{ok,created,pair}` |
| POST | `/api/note` | `{code,side,text,date?}` | `200 {ok,pair}` (빈 text면 삭제) |
| POST | `/api/color` | `{code,colorIdx,date?,side?}` | `200 {ok,pair}` (그 날짜 체크인 색도 함께 변경) |

`pair` 응답 예시:

```json
{
  "ok": true, "code": "AB12CD", "date": "2026-12-23",
  "colorIdx": 4, "colorDate": "2026-12-23",
  "a": {"name":"동현","joined":true,"lastTs":1766500000000,
        "today":{"date":"2026-12-23","hm":"22:40","colorIdx":4,"ts":1766500000000},
        "note":{"date":"2026-12-23","text":"잘 잤어요"}},
  "b": {"name":"어머니","joined":true,"lastTs":...,"today":{...},"note":...},
  "week": {"2026-12-23": {"a":{"c":4,"hm":"22:40"}, "b":{"c":4,"hm":"22:40"}}}
}
```

### 동기화 방식 (앱)

- 앱이 열려 있는 동안 **15초마다** `GET /api/pair/<code>` → 서버의 상대방 기록·오늘의 색을 로컬에 병합 → 내 오늘 상태와 다른 부분만 `POST /api/color` → `/api/checkin` → `/api/note` 순서로 올림 → 다시 `GET`으로 최종 상태 확인.
- 인터넷이 끊기면 `연결됨 · 오프라인`으로 표시하고 로컬 기록을 유지, 연결이 돌아오면 자동으로 다시 맞춤.
- 위젯에서 체크인한 경우에도 앱이 열리며 서버로 자동 반영됩니다.
- 내 기록은 항상 로컬 `me` 자리, 서버에서는 내 `side`(`a` 또는 `b`) 자리로 매핑됩니다.

---

## 5. 데이터 저장 구조 (기기 내)

`SharedPreferences("todayhi")` — `AppState.java`가 유일한 저장소이며 홈 화면 위젯·알림·동적 아이콘·웹 화면이 모두 같은 값을 읽습니다.

| 키 | 의미 |
|---|---|
| `name_me` / `name_other` / `phone_other` | 표시 이름, (선택) 상대 전화번호 |
| `color_date` / `color_idx` | 오늘의 안부 색(0~6). 날짜가 지나면 `dayOfYear % 7` 기본값에서 다시 시작 |
| `h_me_<YYYY-MM-DD>` / `h_other_<...>` | 그 날의 안부 기록 `"색번호|HH:mm"` |
| `last_ts_me` / `last_ts_other` | 마지막 확인 시각(ms) — 24시간 미확인 판단 |
| `note_date_<who>` / `note_text_<who>` | 오늘의 한마디 |
| `server_url` / `pair_code` / `pair_side` | 짝 연결 설정 |
| `dynamic_icon` / `icon_alias` | 동적 아이콘 사용 여부 / 현재 켜 둔 alias 인덱스(0=기본, 1~7=색) |
| `reminder` / `theme` | 24시간 알림 사용 여부 / 테마(`auto`·`dark`·`cream`) |

---

## 6. 알려진 한계

- **실기기 미검증**: 위젯·동적 아이콘·알림·`ACTION_DIAL`은 코드 컴파일과 APK 리소스 검사까지만 확인했습니다.
- 동적 아이콘 전환은 안드로이드 런처 특성상 앱이 잠깐 닫히거나 아이콘이 몇 초 뒤 바뀔 수 있습니다(UI에 안내 문구 표시).
- 일부 제조사(삼성 포함) 배터리 최적화가 켜져 있으면 24시간 알림이 몇 분~수십 분 늦을 수 있습니다 → “백그라운드 제한 없음” 권장.
- Render 무료 플랜: 15분 유휴 시 잠들고 첫 요청이 ~50초 걸리며, 재배포 시 SQLite 데이터가 초기화됩니다. 실사용은 유료 인스턴스/영구 디스크를 권장합니다.
- 서버는 비밀번호·인증 없이 6자리 코드로만 짝을 구분합니다(추측 불가에 가까운 32^6 조합, 민감정보 저장 금지).

---

## 7. 라이선스·문의

개인용으로 제작된 앱입니다. 문의: **lee6706@naver.com**
