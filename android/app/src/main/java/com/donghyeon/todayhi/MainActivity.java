package com.donghyeon.todayhi;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * 오늘도 안녕 — 메인 화면.
 * 웹 화면(assets/www/index.html)을 WebView로 띄우고, 위젯·동적 아이콘·알림·전화 걸기 같은
 * 안드로이드 네이티브 기능은 WebBridge 를 통해 연결한다.
 */
public class MainActivity extends Activity {
    public static final String EXTRA_WIDGET_CHECKIN = "widget_checkin";
    private static final int REQ_NOTIFICATIONS = 41;
    private static final int REQ_FILE_CHOOSER = 42;

    private ValueCallback<Uri[]> fileChooserCallback;

    private WebView webView;
    private ViewGroup root;
    private int insetTopPx = 0;
    private int insetBottomPx = 0;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 위젯을 톡 눌러 들어온 경우: 앱을 그리기 전에 바로 오늘 안부 체크인 완료
        if (savedInstanceState == null && getIntent() != null
                && getIntent().getBooleanExtra(EXTRA_WIDGET_CHECKIN, false)) {
            AppState.checkIn(this, "me");
            IconSwitcher.recordPendingForToday(this);
            TodayHiWidgetProvider.refresh(this);
            getIntent().removeExtra(EXTRA_WIDGET_CHECKIN);
        }

        ReminderScheduler.schedule(this);

        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.parseColor("#0F1626"));
        root = frame;

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0F1626"));

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setTextZoom(100);

        webView.setWebChromeClient(new WebChromeClient() {
            // v1.1.0: <input type="file" accept="image/*"> (사진 적용) 파일 선택기.
            // 기본 WebChromeClient 는 파일 선택을 처리하지 않으므로 직접 열어 결과를 돌려준다.
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileChooserCallback != null) {
                    try { fileChooserCallback.onReceiveValue(null); } catch (Exception ignored) {}
                }
                fileChooserCallback = callback;
                Intent intent = null;
                try {
                    if (params != null) intent = params.createIntent();
                } catch (Exception ignored) {}
                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("image/*");
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "사진 선택"), REQ_FILE_CHOOSER);
                    return true;
                } catch (Exception e) {
                    fileChooserCallback = null;
                    try { callback.onReceiveValue(null); } catch (Exception ignored) {}
                    return false;
                }
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pushInsetsToWeb();
            }
        });
        webView.addJavascriptInterface(new WebBridge(this, webView), "TodayHiNative");

        frame.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(frame);

        // targetSdk 35+ 에서는 edge-to-edge 가 강제되므로 시스템 바 영역을 웹 화면의
        // 안전 여백(--safe-t / --safe-b)으로 전달한다.
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                insetTopPx = bars.top;
                insetBottomPx = bars.bottom;
            } else {
                insetTopPx = insets.getSystemWindowInsetTop();
                insetBottomPx = insets.getSystemWindowInsetBottom();
            }
            pushInsetsToWeb();
            return insets;
        });

        webView.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getBooleanExtra(EXTRA_WIDGET_CHECKIN, false)) {
            AppState.checkIn(this, "me");
            IconSwitcher.recordPendingForToday(this);
            TodayHiWidgetProvider.refresh(this);
            intent.removeExtra(EXTRA_WIDGET_CHECKIN);
            if (webView != null) {
                webView.evaluateJavascript(
                        "window.__reloadFromNative && window.__reloadFromNative()", null);
            }
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        ReminderScheduler.schedule(this);
        TodayHiWidgetProvider.refresh(this);
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript(
                    "window.__onResumeFromNative && window.__onResumeFromNative()", null);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE_CHOOSER) {
            ValueCallback<Uri[]> cb = fileChooserCallback;
            fileChooserCallback = null;
            if (cb == null) return;
            Uri[] results = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                try {
                    results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                } catch (Exception ignored) {}
                if (results == null && data.getData() != null) {
                    results = new Uri[]{ data.getData() };
                }
            }
            cb.onReceiveValue(results);
        }
    }

    @Override
    protected void onDestroy() {
        if (fileChooserCallback != null) {
            try { fileChooserCallback.onReceiveValue(null); } catch (Exception ignored) {}
            fileChooserCallback = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onStop() {
        super.onStop();
        // 앱이 화면에서 내려가는 이 시점에만 실제 런처 아이콘을 바꾼다.
        // (앱을 쓰는 도중에 바꾸면 안드로이드가 프로세스를 강제 종료해 앱이 튕긴다)
        if (!isChangingConfigurations()) {
            IconSwitcher.applyPending(this);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript("(window.__handleBack && window.__handleBack()) ? '1' : '0'", value -> {
            if (!"1".equals(value)) {
                finish();
            }
        });
    }

    private void pushInsetsToWeb() {
        if (webView == null) return;
        float d = getResources().getDisplayMetrics().density;
        int topCss = Math.round(insetTopPx / d);
        int bottomCss = Math.round(insetBottomPx / d);
        webView.evaluateJavascript(
                "window.__setInsets && window.__setInsets(" + topCss + "," + bottomCss + ")", null);
    }

    /** 웹 화면 테마에 맞춰 상태 표시줄·내비게이션 바·WebView 바탕색을 맞춘다. */
    public void applyThemeChrome(String bgHex, boolean light) {
        int color;
        try {
            color = Color.parseColor(bgHex);
        } catch (Exception e) {
            color = Color.parseColor("#0F1626");
        }
        Window w = getWindow();
        w.setStatusBarColor(color);
        w.setNavigationBarColor(color);
        if (root != null) root.setBackgroundColor(color);
        if (webView != null) webView.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(light ? mask : 0, mask);
            }
        } else {
            int flags = w.getDecorView().getSystemUiVisibility();
            if (light) {
                flags |= android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                flags &= ~android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
            w.getDecorView().setSystemUiVisibility(flags);
        }
    }

    public void requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
        }
    }

    public boolean notificationsGranted() {
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }
}
