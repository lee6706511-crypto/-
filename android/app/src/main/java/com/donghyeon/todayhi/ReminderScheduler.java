package com.donghyeon.todayhi;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/**
 * 24시간 미확인 알림 예약.
 *  - 매일 저녁 8시: 오늘 안부 상태를 점검해 필요한 알림을 띄운다.
 *  - 상대방의 마지막 확인으로부터 정확히 24시간 뒤: 24시간 미확인 알림.
 */
public final class ReminderScheduler {
    public static final String ACTION_REMIND = "com.donghyeon.todayhi.action.REMIND";
    private static final int REQ_DAILY = 2000;
    private static final int REQ_AFTER24 = 2001;
    private static final int DAILY_HOUR = 20;

    private ReminderScheduler() {}

    public static void schedule(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        PendingIntent daily = pending(ctx, REQ_DAILY, "daily");
        PendingIntent after24 = pending(ctx, REQ_AFTER24, "after24");
        try { am.cancel(daily); } catch (Exception ignored) {}
        try { am.cancel(after24); } catch (Exception ignored) {}

        if (!AppState.isReminder(ctx)) return;

        long now = System.currentTimeMillis();

        // 1) 매일 저녁 8시 점검 (부정확해도 괜찮은 알림이라 inexact 반복)
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, DAILY_HOUR);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        if (cal.getTimeInMillis() <= now) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        am.setInexactRepeating(AlarmManager.RTC_WAKEUP, cal.getTimeInMillis(), AlarmManager.INTERVAL_DAY, daily);

        // 2) 상대방이 아직 오늘 확인하지 않았고 마지막 확인이 있으면, 그 뒤 정확히 24시간에 한 번 더
        String today = AppState.todayKey();
        boolean otherToday = AppState.getHistory(ctx, "other", today) != null;
        long otherLast = AppState.getLastTs(ctx, "other");
        if (!otherToday && otherLast > 0) {
            long at = otherLast + 24L * 60L * 60L * 1000L;
            if (at > now + 60_000L) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, after24);
            }
        }
    }

    private static PendingIntent pending(Context ctx, int req, String tag) {
        Intent i = new Intent(ctx, ReminderReceiver.class);
        i.setAction(ACTION_REMIND);
        i.putExtra("tag", tag);
        return PendingIntent.getBroadcast(ctx, req, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
