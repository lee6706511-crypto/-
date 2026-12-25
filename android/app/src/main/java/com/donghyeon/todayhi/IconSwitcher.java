package com.donghyeon.todayhi;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

/**
 * 동적 런처 아이콘 — activity-alias 8종(기본 + 7가지 안부 색) 중 하나를 켜서
 * 홈 화면 앱 아이콘 색을 오늘의 안부 색으로 바꾼다.
 *
 * 앱이 화면에 떠 있는 동안 setComponentEnabledSetting 을 부르면 안드로이드 OS 가
 * 앱 프로세스를 강제로 정리해 앱이 튕긴다. 그래서 상태가 바뀔 때는 목표 별칭만
 * pending 으로 기록해 두고(recordPendingForToday), MainActivity.onStop() 처럼
 * 앱이 화면에서 내려가는 시점에 applyPending() 으로 실제 전환한다.
 * (이미 같은 별칭이 켜져 있으면 아무 일도 하지 않는다.)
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
    private static final String KEY_ALIAS = "icon_alias";
    private static final String KEY_PENDING = "icon_pending_alias";

    private IconSwitcher() {}

    /** 오늘의 안부 색(동적 아이콘 꺼짐이면 기본)에 해당하는 목표 별칭 번호. 0=기본, 1..7=색 */
    public static int targetForToday(Context ctx) {
        if (!AppState.isDynamicIcon(ctx)) return 0;
        int colorIdx = AppState.getTodayColor(ctx);
        return (colorIdx >= 0 && colorIdx < 7) ? colorIdx + 1 : 0;
    }

    /**
     * 지금은 아이콘을 바꾸지 않고 목표 별칭만 기록해 둔다.
     * 실제 전환은 앱이 화면에서 내려갈 때(applyPending) 일어난다.
     */
    public static void recordPendingForToday(Context ctx) {
        int target = targetForToday(ctx);
        AppState.prefs(ctx).edit().putInt(KEY_PENDING, target).apply();
    }

    /**
     * 기록해 둔 목표 별칭(없으면 오늘의 목표 별칭)이 지금 켜진 별칭과 다를 때만 실제로 전환한다.
     * MainActivity.onStop() 에서만 부른다.
     */
    public static void applyPending(Context ctx) {
        SharedPreferences p = AppState.prefs(ctx);
        int pending = p.getInt(KEY_PENDING, -1);
        if (pending >= 0) p.edit().remove(KEY_PENDING).apply();
        int target = (pending >= 0 && pending < ALIASES.length) ? pending : targetForToday(ctx);
        if (target == currentAlias(ctx)) {
            if (p.getInt(KEY_ALIAS, 0) != target) p.edit().putInt(KEY_ALIAS, target).apply();
            return;
        }
        applyTarget(ctx, target);
    }

    /** 오늘의 안부 색에 맞는 아이콘을 즉시 적용한다. (앱이 화면에 없을 때만 쓸 것) */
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
        applyTarget(ctx, target);
    }

    /**
     * 지금 실제로 켜져 있는 별칭 번호. 앱 업데이트 등으로 컴포넌트 상태가
     * 매니페스트 기본값으로 되돌아가도 올바르게 판단하도록 PackageManager 에 직접 묻는다.
     * (아무 별칭도 명시적으로 ENABLED 가 아니면 매니페스트 기본값인 0 = 기본 아이콘)
     */
    private static int currentAlias(Context ctx) {
        try {
            PackageManager pm = ctx.getPackageManager();
            for (int i = 0; i < ALIASES.length; i++) {
                int st = pm.getComponentEnabledSetting(new ComponentName(PKG, ALIASES[i]));
                if (st == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) return i;
            }
        } catch (Exception ignored) {
        }
        return 0;
    }

    private static void applyTarget(Context ctx, int target) {
        SharedPreferences p = AppState.prefs(ctx);
        int current = currentAlias(ctx);
        if (current == target) {
            if (p.getInt(KEY_ALIAS, 0) != target) p.edit().putInt(KEY_ALIAS, target).apply();
            return;
        }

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
            p.edit().putInt(KEY_ALIAS, target).apply();
        } catch (Exception ignored) {
            // 일부 런처/기기에서 막혀 있어도 앱 동작에는 지장이 없게 둔다.
        }
    }
}
