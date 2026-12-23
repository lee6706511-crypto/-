package com.donghyeon.todayhi;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Shader;
import android.widget.RemoteViews;

/**
 * 홈 화면 위젯 — 앱을 열지 않아도 '나'와 '상대방'의 오늘 안부 색을 한눈에 보여 준다.
 * 위젯을 톡 누르면 바로 오늘 안부 체크인이 되며 앱이 열린다.
 */
public class TodayHiWidgetProvider extends AppWidgetProvider {
    private static final int LAMP_PX = 144;

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        RemoteViews rv = buildViews(context);
        for (int id : appWidgetIds) {
            appWidgetManager.updateAppWidget(id, rv);
        }
    }

    @Override
    public void onEnabled(Context context) {
        refresh(context);
    }

    /** 앱 화면·위젯 탭·알림 등 상태가 바뀔 때 홈 화면 위젯을 다시 그린다. */
    public static void refresh(Context ctx) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, TodayHiWidgetProvider.class));
            if (ids == null || ids.length == 0) return;
            RemoteViews rv = buildViews(ctx);
            for (int id : ids) {
                mgr.updateAppWidget(id, rv);
            }
        } catch (Exception ignored) {
        }
    }

    private static RemoteViews buildViews(Context ctx) {
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_today_hi);

        String today = AppState.todayKey();
        int colorIdx = AppState.getTodayColor(ctx);
        String colorHex = AppState.clampColor(colorIdx);
        int onColor = Color.parseColor(colorHex);

        String meRec = AppState.getHistory(ctx, "me", today);
        String otherRec = AppState.getHistory(ctx, "other", today);

        rv.setTextViewText(R.id.widget_name_me, AppState.getNameMe(ctx));
        rv.setTextViewText(R.id.widget_name_other, AppState.getNameOther(ctx));

        // 내 쪽
        if (meRec != null && meRec.contains("|")) {
            String hm = meRec.substring(meRec.indexOf('|') + 1);
            rv.setImageViewBitmap(R.id.widget_lamp_me, lampBitmap(onColor, true));
            rv.setTextViewText(R.id.widget_status_me, hm + " 확인");
            rv.setTextColor(R.id.widget_status_me, Color.parseColor("#E9F7EF"));
        } else {
            rv.setImageViewBitmap(R.id.widget_lamp_me, lampBitmap(onColor, false));
            rv.setTextViewText(R.id.widget_status_me, "아직 안 눌렀어요");
            rv.setTextColor(R.id.widget_status_me, Color.parseColor("#C2CAD8"));
        }

        // 상대방 쪽
        if (otherRec != null && otherRec.contains("|")) {
            String hm = otherRec.substring(otherRec.indexOf('|') + 1);
            rv.setImageViewBitmap(R.id.widget_lamp_other, lampBitmap(onColor, true));
            rv.setTextViewText(R.id.widget_status_other, hm + " 확인");
            rv.setTextColor(R.id.widget_status_other, Color.parseColor("#E9F7EF"));
        } else {
            rv.setImageViewBitmap(R.id.widget_lamp_other, lampBitmap(onColor, false));
            rv.setTextViewText(R.id.widget_status_other, "아직 안 눌렀어요");
            rv.setTextColor(R.id.widget_status_other, Color.parseColor("#C2CAD8"));
        }

        // 위젯 전체를 톡 누르면 → 오늘 안부 체크인 + 앱 열기
        Intent checkIn = new Intent(ctx, MainActivity.class);
        checkIn.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        checkIn.putExtra(MainActivity.EXTRA_WIDGET_CHECKIN, true);
        PendingIntent piCheckIn = PendingIntent.getActivity(ctx, 1001, checkIn,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        rv.setOnClickPendingIntent(R.id.widget_root, piCheckIn);
        rv.setOnClickPendingIntent(R.id.widget_lamp_me, piCheckIn);

        // '앱 열기' 버튼 → 체크인 없이 앱만 열기
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent piOpen = PendingIntent.getActivity(ctx, 1002, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        rv.setOnClickPendingIntent(R.id.widget_open, piOpen);

        return rv;
    }

    /** 도자기 무드등 느낌의 둥근 램프 그림을 그린다. (켜짐: 오늘 안부 색, 꺼짐: 고요한 잿빛) */
    private static Bitmap lampBitmap(int color, boolean on) {
        int s = LAMP_PX;
        Bitmap bmp = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        float cx = s / 2f, cy = s / 2f;
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);

        if (on) {
            // 부드러운 후광
            p.setShader(new RadialGradient(cx, cy, s * 0.5f,
                    new int[]{withAlpha(color, 165), withAlpha(color, 55), withAlpha(color, 0)},
                    new float[]{0f, 0.62f, 1f}, Shader.TileMode.CLAMP));
            c.drawCircle(cx, cy, s * 0.5f, p);
            p.setShader(null);

            // 어두운 테두리
            p.setColor(darken(color, 0.72f));
            c.drawCircle(cx, cy, s * 0.35f, p);
            // 램프 몸통
            p.setColor(color);
            c.drawCircle(cx, cy, s * 0.29f, p);
            // 유리 하이라이트
            p.setColor(withAlpha(0xFFFFFF, 70));
            c.drawCircle(cx - s * 0.09f, cy - s * 0.10f, s * 0.10f, p);
            // 가운데 하트
            drawHeart(c, cx, cy + s * 0.01f, s * 0.085f, Color.WHITE);
        } else {
            p.setColor(Color.parseColor("#2B3447"));
            c.drawCircle(cx, cy, s * 0.35f, p);
            p.setColor(Color.parseColor("#343F55"));
            c.drawCircle(cx, cy, s * 0.29f, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(s * 0.018f);
            p.setColor(Color.parseColor("#55617A"));
            c.drawCircle(cx, cy, s * 0.35f, p);
            p.setStyle(Paint.Style.FILL);
            drawHeart(c, cx, cy + s * 0.01f, s * 0.085f, Color.parseColor("#6B7893"));
        }
        return bmp;
    }

    private static void drawHeart(Canvas c, float cx, float cy, float r, int color) {
        Path path = new Path();
        path.moveTo(cx, cy + r * 0.9f);
        path.cubicTo(cx - r * 1.35f, cy - r * 0.05f, cx - r * 0.6f, cy - r * 1.05f, cx, cy - r * 0.32f);
        path.cubicTo(cx + r * 0.6f, cy - r * 1.05f, cx + r * 1.35f, cy - r * 0.05f, cx, cy + r * 0.9f);
        path.close();
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        c.drawPath(path, p);
    }

    private static int withAlpha(int color, int alpha) {
        return (color & 0x00FFFFFF) | ((alpha & 0xFF) << 24);
    }

    private static int darken(int color, float factor) {
        int r = (int) (Color.red(color) * factor);
        int g = (int) (Color.green(color) * factor);
        int b = (int) (Color.blue(color) * factor);
        return Color.rgb(r, g, b);
    }
}
