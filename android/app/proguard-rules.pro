# 오늘도 안녕 — 릴리스 난독화는 기본 비활성(minifyEnabled false).
# JavaScript 브리지 메서드는 웹 화면에서 이름으로 호출되므로, 난독화를 켤 경우 아래를 유지한다.
-keepclassmembers class com.donghyeon.todayhi.WebBridge {
    @android.webkit.JavascriptInterface <methods>;
}
