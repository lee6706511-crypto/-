package com.donghyeon.todayhi;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * 오늘도 안녕 — 앱 데이터 저장소 (SharedPreferences)
 *
 * 웹 화면(WebView)과 홈 화면 위젯·알림·동적 아이콘이 모두 같은 값을 바라보도록
 * 데이터의 진실 원천(single source of truth)을 여기 한 곳에 둔다.
 */
public final class AppState {
    public static final String[] COLOR_HEX      = {"#2F9E66", "#D98A16", "#2B82C9", "#DC634D", "#7D5EC9", "#1A9691", "#D15080"};
    public static final String[] COLOR_DARK_HEX = {"#1F6B46", "#94590A", "#1B5E96", "#AD3E2E", "#5A40A0", "#0F6C68", "#A2375C"};
    public static final String[] COLOR_NAMES    = {"초록 숲", "따뜻한 호박", "맑은 하늘", "살구빛 노을", "포근한 보라", "시원한 청록", "장미빛 사랑"};
    public static final String[] COLOR_DESC     = {
            "오늘도 건강하고 평안해요",
            "식사 든든히 챙겼어요",
            "기분 좋게 잘 지내요",
            "보고 싶고 생각나요",
            "집에서 편히 쉬고 있어요",
            "외출 잘 다녀왔어요",
            "늘 고맙고 사랑해요"
    };

    private static final String PREFS = "todayhi";
    /** Render에 배포한 실시간 짝 연결 서버 기본 주소 (설정에서 변경 가능) */
    public static final String DEFAULT_SERVER_URL = "https://today-hi-server.onrender.com";
    private static final DateTimeFormatter HM = DateTimeFormatter.ofPattern("HH:mm");

    private AppState() {}

    public static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String todayKey() {
        return LocalDate.now().toString();
    }

    public static String nowHM() {
        return LocalTime.now().format(HM);
    }

    public static String clampColor(int idx) {
        if (idx < 0 || idx >= COLOR_HEX.length) return COLOR_HEX[0];
        return COLOR_HEX[idx];
    }

    public static String defaultColorName(int idx) {
        if (idx < 0 || idx >= COLOR_NAMES.length) return COLOR_NAMES[0];
        return COLOR_NAMES[idx];
    }

    /* ---------- 이름 · 연락처 ---------- */

    public static String getNameMe(Context c) {
        return prefs(c).getString("name_me", "동현");
    }

    public static String getNameOther(Context c) {
        return prefs(c).getString("name_other", "어머니");
    }

    public static String getPhoneOther(Context c) {
        return prefs(c).getString("phone_other", "");
    }

    /* ---------- 오늘의 안부 색 ---------- */

    public static int getTodayColor(Context c) {
        SharedPreferences p = prefs(c);
        String d = todayKey();
        if (d.equals(p.getString("color_date", ""))) {
            int idx = p.getInt("color_idx", -1);
            if (idx >= 0 && idx < COLOR_HEX.length) return idx;
        }
        // 아직 오늘 색을 정하지 않았으면 날짜에 따라 매일 다른 기본 색
        return LocalDate.now().getDayOfYear() % COLOR_HEX.length;
    }

    public static void setTodayColor(Context c, int idx) {
        if (idx < 0 || idx >= COLOR_HEX.length) return;
        SharedPreferences p = prefs(c);
        String d = todayKey();
        SharedPreferences.Editor e = p.edit();
        e.putString("color_date", d);
        e.putInt("color_idx", idx);
        // 오늘 이미 켜 둔 등이 있으면 두 사람 모두 새 색으로 맞춘다
        for (String who : new String[]{"me", "other"}) {
            String rec = p.getString("h_" + who + "_" + d, null);
            if (rec != null) {
                String hm = rec.contains("|") ? rec.substring(rec.indexOf('|') + 1) : nowHM();
                e.putString("h_" + who + "_" + d, idx + "|" + hm);
            }
        }
        e.apply();
    }

    /* ---------- 오늘 안부 체크인 ---------- */

    /**
     * who("me"/"other")의 오늘 안부를 켠다.
     * 오늘 처음이면 오늘의 색 그대로, 이미 켜져 있으면 다음 색으로 함께 바뀐다.
     * @return 오늘의 색 번호
     */
    public static int checkIn(Context c, String who) {
        if (!"me".equals(who) && !"other".equals(who)) who = "me";
        SharedPreferences p = prefs(c);
        String d = todayKey();
        int cIdx = getTodayColor(c);
        String key = "h_" + who + "_" + d;
        String existing = p.getString(key, null);
        if (existing != null) {
            cIdx = (cIdx + 1) % COLOR_HEX.length;
        }
        String hm = nowHM();
        SharedPreferences.Editor e = p.edit();
        e.putString("color_date", d);
        e.putInt("color_idx", cIdx);
        e.putString(key, cIdx + "|" + hm);
        e.putLong("last_ts_" + who, System.currentTimeMillis());

        // 이미 오늘 확인한 상대 기록의 색도 오늘 색으로 통일
        String other = "me".equals(who) ? "other" : "me";
        String otherKey = "h_" + other + "_" + d;
        String otherRec = p.getString(otherKey, null);
        if (otherRec != null) {
            String otherHm = otherRec.contains("|") ? otherRec.substring(otherRec.indexOf('|') + 1) : hm;
            e.putString(otherKey, cIdx + "|" + otherHm);
        }
        e.apply();
        return cIdx;
    }

    public static String getHistory(Context c, String who, String dateKey) {
        return prefs(c).getString("h_" + who + "_" + dateKey, null);
    }

    public static long getLastTs(Context c, String who) {
        return prefs(c).getLong("last_ts_" + who, 0L);
    }

    /* ---------- 한마디 ---------- */

    public static void setNote(Context c, String who, String text) {
        if (!"me".equals(who) && !"other".equals(who)) who = "me";
        String d = todayKey();
        SharedPreferences.Editor e = prefs(c).edit();
        e.putString("note_date_" + who, d);
        e.putString("note_text_" + who, text == null ? "" : text);
        e.apply();
    }

    public static String getNoteToday(Context c, String who) {
        SharedPreferences p = prefs(c);
        if (todayKey().equals(p.getString("note_date_" + who, ""))) {
            return p.getString("note_text_" + who, "");
        }
        return "";
    }

    /* ---------- 설정 ---------- */

    public static String getServerUrl(Context c) {
        return prefs(c).getString("server_url", DEFAULT_SERVER_URL);
    }

    public static String getPairCode(Context c) {
        return prefs(c).getString("pair_code", "");
    }

    public static String getPairSide(Context c) {
        return prefs(c).getString("pair_side", "");
    }

    public static boolean isDynamicIcon(Context c) {
        return prefs(c).getBoolean("dynamic_icon", false);
    }

    /* ---------- v1.1.1 신호등 런처 아이콘 메타 ---------- */

    /** 화면(app.js)의 마감 시각·7색 모드 설정을 네이티브 아이콘 판단용으로 받아 둔다. */
    public static void setIconMeta(Context c, String deadline, boolean mode7) {
        String dl = (deadline == null || deadline.trim().isEmpty()) ? "24:00" : deadline.trim();
        if (!"24h".equals(dl) && !dl.matches("\\d{1,2}:\\d{2}")) dl = "24:00";
        prefs(c).edit()
                .putString("icon_deadline", dl)
                .putBoolean("icon_mode7", mode7)
                .apply();
    }

    public static String getIconDeadline(Context c) {
        return prefs(c).getString("icon_deadline", "24:00");
    }

    public static boolean isIconMode7(Context c) {
        return prefs(c).getBoolean("icon_mode7", false);
    }

    /**
     * 오늘 안부의 신호등 상태: "done"(초록) / "warn"(마감 3시간 전 적색) / "wait"(평소 흰색).
     * app.js 의 realMyState() 와 같은 규칙이다. (시연용 미리보기는 무시하고 실제 기록만 본다)
     */
    public static String getTrafficIconState(Context c) {
        SharedPreferences p = prefs(c);
        if (p.contains("h_me_" + todayKey())) return "done";
        String dl = getIconDeadline(c);
        LocalTime now = LocalTime.now();
        long nowMin = now.getHour() * 60L + now.getMinute();
        long left;
        if ("24h".equals(dl)) {
            long ts = p.getLong("last_ts_me", 0L);
            if (ts > 0) {
                left = (ts + 86400000L - System.currentTimeMillis()) / 60000L;
            } else {
                left = 24 * 60L - nowMin;
            }
        } else {
            int h = 24, m = 0;
            try {
                String[] parts = dl.split(":");
                h = Integer.parseInt(parts[0]);
                m = Integer.parseInt(parts[1]);
            } catch (Exception ignored) {
            }
            left = (h * 60L + m) - nowMin;
        }
        return left <= 180 ? "warn" : "wait";
    }

    public static boolean isReminder(Context c) {
        return prefs(c).getBoolean("reminder", true);
    }

    public static String getTheme(Context c) {
        return prefs(c).getString("theme", "auto");
    }

    public static void saveSettings(Context c, String nameMe, String nameOther, String phoneOther,
                                    String serverUrl, String theme, boolean dynamicIcon, boolean reminder) {
        SharedPreferences.Editor e = prefs(c).edit();
        e.putString("name_me", nameMe == null || nameMe.trim().isEmpty() ? "동현" : nameMe.trim());
        e.putString("name_other", nameOther == null || nameOther.trim().isEmpty() ? "어머니" : nameOther.trim());
        e.putString("phone_other", phoneOther == null ? "" : phoneOther.trim());
        e.putString("server_url", serverUrl == null ? "" : serverUrl.trim());
        e.putString("theme", theme == null ? "auto" : theme);
        e.putBoolean("dynamic_icon", dynamicIcon);
        e.putBoolean("reminder", reminder);
        e.apply();
        // 아이콘은 앱이 화면에서 내려갈 때(MainActivity.onStop) 실제로 바꾼다
        IconSwitcher.recordPendingForToday(c);
        ReminderScheduler.schedule(c);
    }

    public static void savePair(Context c, String code, String side) {
        prefs(c).edit()
                .putString("pair_code", code == null ? "" : code)
                .putString("pair_side", side == null ? "" : side)
                .apply();
    }

    /* ---------- 서버 상태 병합 (짝 연결 모드) ---------- */

    /**
     * 서버에서 받은 상대방의 최근 7일 안부·오늘 색·한마디를 이 폰 저장소에 반영한다.
     * payload: { colorIdx, colorDate, nameOther, otherWeek:{date:{c,hm}}, otherNote:{date,text}|null,
     *            otherLastTs, myWeek:{date:{c,hm}} }
     */
    public static void mergeRemote(Context c, JSONObject p) {
        SharedPreferences prefs = prefs(c);
        SharedPreferences.Editor e = prefs.edit();
        String today = todayKey();

        String nameOther = p.optString("nameOther", "");
        if (!nameOther.isEmpty()) e.putString("name_other", nameOther);

        String colorDate = p.optString("colorDate", "");
        int ci = p.optInt("colorIdx", -1);
        boolean colorToday = today.equals(colorDate) && ci >= 0 && ci < COLOR_HEX.length;

        // 상대방 최근 7일 기록은 서버를 기준으로 맞춘다.
        JSONObject otherWeek = p.optJSONObject("otherWeek");
        for (int i = 0; i < 7; i++) {
            String dk = LocalDate.now().minusDays(i).toString();
            JSONObject o = otherWeek == null ? null : otherWeek.optJSONObject(dk);
            if (o != null && !o.isNull("hm")) {
                int cVal = (colorToday && today.equals(dk)) ? ci : o.optInt("c", 0);
                e.putString("h_other_" + dk, cVal + "|" + o.optString("hm"));
            } else {
                e.remove("h_other_" + dk);
            }
        }
        long otherLastTs = p.optLong("otherLastTs", 0L);
        if (otherLastTs > prefs.getLong("last_ts_other", 0L)) {
            e.putLong("last_ts_other", otherLastTs);
        }

        if (p.has("otherNote")) {
            JSONObject note = p.optJSONObject("otherNote");
            if (note != null && today.equals(note.optString("date", "")) && !note.optString("text", "").isEmpty()) {
                e.putString("note_date_other", today);
                e.putString("note_text_other", note.optString("text"));
            } else if (note == null) {
                e.remove("note_date_other");
                e.remove("note_text_other");
            }
        }

        // 오늘의 함께 색
        if (colorToday) {
            e.putString("color_date", today);
            e.putInt("color_idx", ci);
            String myRec = prefs.getString("h_me_" + today, null);
            if (myRec != null) {
                String hm = myRec.contains("|") ? myRec.substring(myRec.indexOf('|') + 1) : nowHM();
                e.putString("h_me_" + today, ci + "|" + hm);
            }
        }

        // 내 과거 기록 복원 (재설치 등으로 이 폰에 없을 때만)
        JSONObject myWeek = p.optJSONObject("myWeek");
        if (myWeek != null) {
            for (int i = 0; i < 14; i++) {
                String dk = LocalDate.now().minusDays(i).toString();
                JSONObject o = myWeek.optJSONObject(dk);
                if (o != null && !o.isNull("hm") && !prefs.contains("h_me_" + dk)) {
                    e.putString("h_me_" + dk, o.optInt("c", 0) + "|" + o.optString("hm"));
                }
            }
        }
        e.apply();
    }

    /* ---------- 스냅샷 (웹 화면으로 전달) ---------- */

    public static JSONObject snapshot(Context c) {
        SharedPreferences p = prefs(c);
        JSONObject o = new JSONObject();
        try {
            String today = todayKey();
            o.put("date", today);
            o.put("hm", nowHM());
            o.put("nameMe", getNameMe(c));
            o.put("nameOther", getNameOther(c));
            o.put("phoneOther", getPhoneOther(c));
            o.put("todayColorIdx", getTodayColor(c));
            o.put("serverUrl", getServerUrl(c));
            o.put("pairCode", getPairCode(c));
            o.put("pairSide", getPairSide(c));
            o.put("dynamicIcon", isDynamicIcon(c));
            o.put("reminder", isReminder(c));
            o.put("theme", getTheme(c));

            JSONObject history = new JSONObject();
            JSONObject lastTs = new JSONObject();
            for (String who : new String[]{"me", "other"}) {
                lastTs.put(who, getLastTs(c, who));
                JSONObject days = new JSONObject();
                for (int i = 0; i < 14; i++) {
                    String dk = LocalDate.now().minusDays(i).toString();
                    String rec = p.getString("h_" + who + "_" + dk, null);
                    if (rec != null && rec.contains("|")) {
                        String[] parts = rec.split("\\|", 2);
                        JSONObject day = new JSONObject();
                        day.put("c", Integer.parseInt(parts[0]));
                        day.put("hm", parts[1]);
                        days.put(dk, day);
                    }
                }
                history.put(who, days);
            }
            o.put("history", history);
            o.put("lastTs", lastTs);

            JSONObject notes = new JSONObject();
            for (String who : new String[]{"me", "other"}) {
                String text = getNoteToday(c, who);
                if (!text.isEmpty()) {
                    JSONObject n = new JSONObject();
                    n.put("date", today);
                    n.put("text", text);
                    notes.put(who, n);
                }
            }
            o.put("notes", notes);

            // 연속 일수
            int streak = 0;
            LocalDate d = LocalDate.now();
            for (int s = 0; s < 366; s++) {
                String dk = d.minusDays(s).toString();
                boolean hasAny = p.contains("h_me_" + dk) || p.contains("h_other_" + dk);
                if (hasAny) {
                    streak++;
                } else if (s == 0) {
                    continue; // 오늘은 아직 안 눌렀을 수 있으니 어제부터 셈
                } else {
                    break;
                }
            }
            o.put("streak", streak);
        } catch (JSONException ignored) {
        }
        return o;
    }
}
