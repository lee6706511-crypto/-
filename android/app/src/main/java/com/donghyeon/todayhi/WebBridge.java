package com.donghyeon.todayhi;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * 웹 화면(assets/www)이 안드로이드 네이티브 기능(위젯·동적 아이콘·알림·전화 걸기)을
 * 부를 수 있게 연결하는 다리. 자바스크립트에서는 window.TodayHiNative 로 접근한다.
 */
public class WebBridge {
    private final MainActivity activity;
    private final WebView webView;

    WebBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public String getSnapshot() {
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String checkIn(String who) {
        AppState.checkIn(activity, who);
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String setColor(int idx) {
        AppState.setTodayColor(activity, idx);
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String setNote(String who, String text) {
        AppState.setNote(activity, who, text);
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String saveSettings(String nameMe, String nameOther, String phoneOther,
                               String serverUrl, String theme, boolean dynamicIcon, boolean reminder) {
        AppState.saveSettings(activity, nameMe, nameOther, phoneOther, serverUrl, theme, dynamicIcon, reminder);
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String setPair(String code, String side) {
        AppState.savePair(activity, code, side);
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String clearPair() {
        AppState.savePair(activity, "", "");
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public String mergeRemote(String json) {
        try {
            AppState.mergeRemote(activity, new JSONObject(json));
        } catch (Exception ignored) {
        }
        afterChange();
        return AppState.snapshot(activity).toString();
    }

    @JavascriptInterface
    public void applyIcon() {
        // 실제 전환은 MainActivity.onStop() 에서 처리한다
        IconSwitcher.recordPendingForToday(activity);
    }

    /**
     * v1.1.1: 화면의 마감 시각·7색 모드 설정을 받아 두고, 오늘 신호등 상태에 맞는
     * 아이콘을 목표로 기록한다. 실제 런처 아이콘 전환은 MainActivity.onStop() 에서 한다.
     */
    @JavascriptInterface
    public void setIconMeta(String deadline, boolean mode7) {
        AppState.setIconMeta(activity, deadline, mode7);
        IconSwitcher.recordPendingForToday(activity);
    }

    @JavascriptInterface
    public void updateWidget() {
        TodayHiWidgetProvider.refresh(activity);
    }

    @JavascriptInterface
    public void dial(String phone) {
        if (phone == null) return;
        final String digits = phone.replaceAll("[^0-9+*#]", "");
        if (digits.isEmpty()) return;
        activity.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + digits));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(i);
            } catch (Exception ignored) {
            }
        });
    }

    @JavascriptInterface
    public void shareText(String text) {
        activity.runOnUiThread(() -> {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                Intent chooser = Intent.createChooser(send, "초대 코드 보내기");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(chooser);
            } catch (Exception ignored) {
            }
        });
    }

    @JavascriptInterface
    public void requestNotifications() {
        activity.runOnUiThread(activity::requestNotificationPermission);
    }

    @JavascriptInterface
    public void vibrate(int ms) {
        try {
            Vibrator v;
            if (Build.VERSION.SDK_INT >= 31) {
                VibratorManager vm = (VibratorManager) activity.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                v = vm == null ? null : vm.getDefaultVibrator();
            } else {
                v = (Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 26) {
                v.vibrate(VibrationEffect.createOneShot(Math.max(10, ms), VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                v.vibrate(Math.max(10, ms));
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void setChrome(String bgHex, boolean light) {
        activity.runOnUiThread(() -> activity.applyThemeChrome(bgHex, light));
    }

    @JavascriptInterface
    public String getAppInfo() {
        JSONObject o = new JSONObject();
        try {
            o.put("platform", "android");
            String versionName = "1.1.1";
            try {
                android.content.pm.PackageInfo pi = activity.getPackageManager()
                        .getPackageInfo(activity.getPackageName(), 0);
                if (pi.versionName != null) versionName = pi.versionName;
            } catch (Exception ignored) {
            }
            o.put("versionName", versionName);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("notificationsGranted", activity.notificationsGranted());
        } catch (JSONException ignored) {
        }
        return o.toString();
    }

    private void afterChange() {
        TodayHiWidgetProvider.refresh(activity);
        // 앱을 쓰는 도중 아이콘을 바꾸면 앱이 강제 종료되므로, 목표만 기록해 두고
        // MainActivity.onStop() 에서 실제로 전환한다.
        IconSwitcher.recordPendingForToday(activity);
        ReminderScheduler.schedule(activity);
    }
}
