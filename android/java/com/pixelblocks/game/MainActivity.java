package com.pixelblocks.game;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(Color.rgb(247, 243, 234));
            getWindow().setNavigationBarColor(Color.rgb(247, 243, 234));
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(247, 243, 234));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);

        // vibrazione: la pagina chiede qui, il WebView non espone sempre
        // navigator.vibrate e comunque lo legherebbe a un gesto utente
        web.addJavascriptInterface(new Vibe(), "AndroidVibe");

        web.setWebViewClient(new WebViewClient());
        setContentView(web, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl("file:///android_asset/index.html");
    }

    private class Vibe {
        @JavascriptInterface
        public void buzz(int ms) {
            final int d = Math.max(1, Math.min(200, ms));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                        if (v == null || !v.hasVibrator()) return;
                        if (Build.VERSION.SDK_INT >= 33) {
                            // canale sveglia: Android non la scarta quando il
                            // feedback al tocco e' spento (cosa che succede al
                            // canale "tocco" usato di default)
                            try {
                                v.vibrate(
                                        VibrationEffect.createOneShot(d, 255),
                                        VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM));
                                return;
                            } catch (Exception ignored) { /* prova senza canale */ }
                        }
                        if (Build.VERSION.SDK_INT >= 26) {
                            // ampiezza piena: si sente anche con la vibrazione
                            // "al tocco" delle impostazioni spenta
                            v.vibrate(VibrationEffect.createOneShot(d, 255));
                        } else {
                            v.vibrate(d);
                        }
                    } catch (Exception e) { /* niente vibrazione, pazienza */ }
                }
            });
        }
    }

    private void goImmersive() {
        View decor = getWindow().getDecorView();
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        // tema chiaro: icone scure nella barra di stato
        if (Build.VERSION.SDK_INT >= 23) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        decor.setSystemUiVisibility(flags);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) goImmersive();
    }

    @Override
    public void onBackPressed() {
        if (web != null) {
            web.evaluateJavascript("window.androidBack && androidBack()", null);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
