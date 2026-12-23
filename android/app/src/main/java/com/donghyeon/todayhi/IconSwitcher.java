package com.donghyeon.todayhi;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

/**
 * 동적 런처 아이콘 — activity-alias 8종(기본 + 7가지 안부 색) 중 하나를 켜서
 * 홈 화면 앱 아이콘 색을 오늘의 안부 색으로 바꾼다.
 *
 * 안드로이드 런처 특성상 아이콘이 바뀌는 순간 앱이 한 번 닫히거나 아이콘이
 * 잠깐 깜빡일 수 있다. (설정 화면에 그대로 안내)
 */
public final class IconSwitcher {
    private static final String PKG = "com.donghyeon.todayhi";
    private static final String[] ALIASES = {
            PKG + ".LauncherDefault",
            PKG + ".LauncherForest",
            PKG + ".LauncherAmber",
            PKG + ".LauncherSky",
            PKG + ".LauncherSunset",
            PKG + ".LauncherViolet",
            PKG + ".LauncherTeal",
            PKG + ".LauncherRose"
    };

    private IconSwitcher() {}

    /** 오늘의 안부 색에 맞는 아이콘을 적용한다. (동적 아이콘이 꺼져 있으면 기본 아이콘) */
    public static void applyForToday(Context ctx) {
        if (!AppState.isDynamicIcon(ctx)) {
            apply(ctx, -1);
        } else {
            apply(ctx, AppState.getTodayColor(ctx));
        }
    }

    /**
     * @param colorIdx 0..6 이면 그 색 아이콘, 그 밖의 값이면 기본 아이콘
     */
    public static void apply(Context ctx, int colorIdx) {
        int target = (colorIdx >= 0 && colorIdx < 7) ? colorIdx + 1 : 0;
        SharedPreferences p = AppState.prefs(ctx);
        int current = p.getInt("icon_alias", 0);
        if (current == target) return;

        PackageManager pm = ctx.getPackageManager();
        try {
            // 새 아이콘을 먼저 켜고, 나머지를 끈다.
            pm.setComponentEnabledSetting(
                    new ComponentName(PKG, ALIASES[target]),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP);
            for (int i = 0; i < ALIASES.length; i++) {
                if (i == target) continue;
                pm.setComponentEnabledSetting(
                        new ComponentName(PKG, ALIASES[i]),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP);
            }
            p.edit().putInt("icon_alias", target).apply();
        } catch (Exception ignored) {
            // 일부 런처/기기에서 막혀 있어도 앱 동작에는 지장이 없게 둔다.
        }
    }
}
