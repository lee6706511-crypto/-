package com.donghyeon.todayhi;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** 폰을 다시 켜거나 앱이 업데이트되면 알림 예약과 위젯을 다시 준비한다. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        ReminderScheduler.schedule(context);
        TodayHiWidgetProvider.refresh(context);
    }
}
