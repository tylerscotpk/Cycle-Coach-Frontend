package net.cyclecoach.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int APP_BACKGROUND = Color.parseColor("#0f172a");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = this.getBridge().getWebView();

        // Enable third-party cookies for authentication
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        applySystemBarInsets(webView);
        registerBackHandler(webView);
    }

    // targetSdk 35+ forces edge-to-edge on Android 15+: keep the WebView clear of the status bar,
    // navigation bar, display cutout and keyboard, and paint the bar areas in the app background.
    private void applySystemBarInsets(WebView webView) {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View root = (View) webView.getParent();
        root.setBackgroundColor(APP_BACKGROUND);
        getWindow().getDecorView().setBackgroundColor(APP_BACKGROUND);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            lp.leftMargin = bars.left;
            lp.topMargin = bars.top;
            lp.rightMargin = bars.right;
            lp.bottomMargin = Math.max(bars.bottom, ime.bottom);
            v.setLayoutParams(lp);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
    }

    // Android Back: let the web app navigate (close dialog / previous page / dashboard); exit only from a root page
    private void registerBackHandler(WebView webView) {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){try{return window.cycleCoachHandleBack?window.cycleCoachHandleBack():null}catch(e){return null}})()",
                    result -> {
                        if ("true".equals(result)) return;
                        if ("null".equals(result) && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        finish();
                    }
                );
            }
        });
    }
}
