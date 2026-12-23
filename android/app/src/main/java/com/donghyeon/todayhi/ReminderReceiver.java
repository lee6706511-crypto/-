package com.donghyeon.todayhi;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;

import java.util.Calendar;

/**
 * 24시간 미확인 알림 + 오늘 안부 잊음 알림. 알림에서 바로 '안부 전화'(ACTION_DIAL)를 걸 수 있다.
 */
public class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL_ID = "todayhi_reminder";

    @Override
    public void onReceive(Context context, Intent intent) {
        try {
            checkAndNotify(context);
        } catch (Exception ignored) {
        }
        // 다음 알림(매일 저녁 / 24시간 뒤) 다시 예약
        ReminderScheduler.schedule(context);
        TodayHiWidgetProvider.refresh(context);
    }

    private void checkAndNotify(Context ctx) {
        if (!AppState.isReminder(ctx)) return;
        if (Build.VERSION.SDK_INT >= 33
                && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        String today = AppState.todayKey();
        long now = System.currentTimeMillis();
        long h24 = 24L * 60L * 60L * 1000L;

        String nameOther = AppState.getNameOther(ctx);
        String phone = AppState.getPhoneOther(ctx);
        boolean otherToday = AppState.getHistory(ctx, "other", today) != null;
        long otherLast = AppState.getLastTs(ctx, "other");
        boolean meToday = AppState.getHistory(ctx, "me", today) != null;

        // 1) 상대방 24시간 미확인
        if (!otherToday && otherLast > 0 && (now - otherLast >= h24 - 60_000L)) {
            String when = ago(otherLast, now);
            String title = nameOther + " 안부가 24시간째 조용해요";
            String text = "마지막 확인이 " + when + "이에요. 가볍게 안부 전화 한번 드려 볼까요?";
            show(ctx, 3001, title, text, nameOther, phone);
        }

        // 2) 오늘 내 안부를 아직 안 눌렀을 때 (저녁 8시 이후)
        if (!meToday && Calendar.getInstance().get(Calendar.HOUR_OF_DAY) >= 12) {
            String title = "오늘 안부를 아직 누르지 않으셨어요";
            String text = "한 번 톡 누르면 " + nameOther + "의 화면에 오늘의 색이 켜져요.";
            show(ctx, 3002, title, text, null, null);
        }
    }

    private void show(Context ctx, int id, String title, String text, String callName, String phone) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID, "오늘도 안녕 안부 알림", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("24시간 미확인 안부 알림과 안부 전화 바로 걸기");
        nm.createNotificationChannel(ch);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent piOpen = PendingIntent.getActivity(ctx, 3000, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification.Builder b = new Notification.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_lamp)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(piOpen)
                .setAutoCancel(true);

        if (phone != null && !phone.trim().isEmpty()) {
            String digits = phone.replaceAll("[^0-9+*#]", "");
            if (!digits.isEmpty()) {
                Intent dial = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + digits));
                dial.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                PendingIntent piDial = PendingIntent.getActivity(ctx, 3010, dial,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
                Notification.Action callAction = new Notification.Action.Builder(
                        Icon.createWithResource(ctx, R.drawable.ic_call), "안부 전화", piDial).build();
                b.addAction(callAction);
            }
        }
        Notification.Action openAction = new Notification.Action.Builder(
                Icon.createWithResource(ctx, R.drawable.ic_stat_lamp), "앱 열기", piOpen).build();
        b.addAction(openAction);

        nm.notify(id, b.build());
    }

    private static String ago(long ts, long now) {
        long diffMin = Math.max(1, (now - ts) / 60000);
        if (diffMin < 60) return diffMin + "분 전";
        long h = diffMin / 60;
        if (h < 24) return h + "시간 전";
        long d = h / 24;
        return d + "일 전";
    }
}
