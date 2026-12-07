package com.pixelblocks.vibetest;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.app.NotificationManager;
import android.provider.Settings;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * VIBRA TEST - app separata per capire se il telefono vibra e con quale metodo.
 * Ogni tocco sul riquadro grande usa il metodo scelto e lo scrive nel log.
 */
public class MainActivity extends Activity {

    private static final String[] NAMES = {
            "vibrate(120) API vecchia",
            "OneShot 120 default",
            "OneShot 120 / ampiezza 255",
            "Onda 0-60-80-60",
            "Haptic CLICK",
            "Haptic LONG_PRESS",
            "Suono tasto FX_KEY_CLICK",
            "Ponte WebView",
            "Vibrazione lunga 700 ms",
            "Canale sveglia",
            "Canale notifica",
            "Canale media",
            "Canale tocco"
    };

    private Vibrator vib;
    private AudioManager am;
    private TextView info, pad, log, mode;
    private ScrollView logWrap;
    private FrameLayout stage;
    private LinearLayout webWrap;
    private WebView web;
    private int method = 2;
    private int taps = 0;
    private int lines = 0;
    private boolean webMode = false;
    private TextView banner;

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v,
                getResources().getDisplayMetrics()));
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(Color.rgb(17, 17, 22));
            getWindow().setNavigationBarColor(Color.rgb(17, 17, 22));
        }

        vib = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);

        buildUi();
        info.setText(deviceInfo());
        avvisi();
        renderPad();
        append("Pronto. Scegli un metodo e tocca il riquadro grande.");

        // prova automatica all'avvio: se non si sente questa, il telefono sta
        // bloccando la vibrazione alle app (o non ha il vibratore)
        pad.postDelayed(new Runnable() {
            @Override
            public void run() {
                append("PROVA AUTOMATICA all'avvio: 700 ms sul canale sveglia");
                doMethod(9);
                pad.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        append("PROVA AUTOMATICA: 700 ms sul canale notifica");
                        doMethod(10);
                    }
                }, 1200);
            }
        }, 900);
    }

    private void avvisi() {
        StringBuilder w = new StringBuilder();
        if (vib == null || !vib.hasVibrator()) {
            w.append("NESSUN VIBRATORE UTILIZZABILE: nessuna app potra' vibrare.\n");
        }
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.isPowerSaveMode()) {
                w.append("Risparmio energetico attivo: su alcuni telefoni blocca la vibrazione.\n");
            }
        } catch (Throwable ignored) { }
        if (w.length() > 0) {
            banner.setText(w.toString().trim());
            banner.setVisibility(View.VISIBLE);
        }
    }

    private String deviceInfo() {
        StringBuilder s = new StringBuilder();
        s.append("Android ").append(Build.VERSION.RELEASE)
                .append(" (API ").append(Build.VERSION.SDK_INT).append(")\n");
        s.append(Build.MANUFACTURER).append(" ").append(Build.MODEL).append("\n");
        boolean has = vib != null && vib.hasVibrator();
        s.append("vibratore: ").append(has ? "SI" : "NO");
        if (Build.VERSION.SDK_INT >= 26 && vib != null) {
            s.append(" · ampiezza controllabile: ").append(vib.hasAmplitudeControl() ? "SI" : "NO");
            try { s.append(" · id ").append(vib.getId()); } catch (Throwable ignored) { }
        }
        s.append("\n");
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            s.append("risparmio energetico: ").append(pm != null && pm.isPowerSaveMode() ? "ATTIVO" : "no");
        } catch (Throwable ignored) { }
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            int f = nm == null ? 0 : nm.getCurrentInterruptionFilter();
            s.append(" · non disturbare: ").append(f == NotificationManager.INTERRUPTION_FILTER_ALL ? "no" : "ATTIVO");
        } catch (Throwable ignored) { }
        s.append("\n");
        int haptic = -1;
        try {
            haptic = Settings.System.getInt(getContentResolver(),
                    Settings.System.HAPTIC_FEEDBACK_ENABLED, -1);
        } catch (Exception e) {
            haptic = -2;
        }
        s.append("vibrazione al tocco nelle impostazioni: ")
                .append(haptic == 1 ? "attiva" : haptic == 0 ? "DISATTIVATA" : "non leggibile (" + haptic + ")");
        if (am != null) {
            int r = am.getRingerMode();
            s.append("\nsuoneria: ")
                    .append(r == AudioManager.RINGER_MODE_SILENT ? "silenzioso"
                            : r == AudioManager.RINGER_MODE_VIBRATE ? "vibrazione" : "normale");
        }
        return s.toString();
    }

    private LinearLayout.LayoutParams btnLp() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(42), 1f);
        p.setMargins(dp(3), dp(3), dp(3), dp(3));
        return p;
    }

    private Button smallButton(String text, View.OnClickListener click) {
        Button b = new Button(this);
        b.setText(text);
        b.setTextSize(11);
        b.setTextColor(Color.WHITE);
        b.setAllCaps(false);
        b.setBackgroundColor(Color.rgb(44, 46, 58));
        b.setOnClickListener(click);
        return b;
    }

    private Button methodButton(final int m) {
        Button b = smallButton(NAMES[m], new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                method = m;
                renderPad();
                append("metodo scelto: " + NAMES[m]);
            }
        });
        b.setTag(m);
        return b;
    }

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(17, 17, 22));
        root.setPadding(dp(12), dp(16), dp(12), dp(10));

        TextView title = new TextView(this);
        title.setText("VIBRA TEST");
        title.setTextColor(Color.WHITE);
        title.setTypeface(null, 1);
        title.setTextSize(22);
        root.addView(title);

        mode = new TextView(this);
        mode.setTextColor(Color.rgb(120, 220, 160));
        mode.setTextSize(12);
        mode.setPadding(0, dp(4), 0, 0);
        root.addView(mode);

        banner = new TextView(this);
        banner.setTextColor(Color.rgb(255, 200, 90));
        banner.setTextSize(12);
        banner.setTypeface(null, 1);
        banner.setPadding(0, dp(2), 0, dp(2));
        banner.setVisibility(View.GONE);
        root.addView(banner);

        info = new TextView(this);
        info.setTextColor(Color.rgb(150, 152, 165));
        info.setTextSize(11);
        info.setLineSpacing(0, 1.15f);
        info.setPadding(0, dp(8), 0, dp(8));
        root.addView(info);

        int[][] rows = {{0, 1}, {2, 3}, {4, 5}, {6, 7}};
        for (int[] pair : rows) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.addView(methodButton(pair[0]), btnLp());
            row.addView(methodButton(pair[1]), btnLp());
            root.addView(row);
        }

        // canale d'uso: su Android 13+ il sistema puo' scartare una vibrazione
        // etichettata come "tocco" se il feedback tattile e' spento
        LinearLayout canali = new LinearLayout(this);
        canali.setOrientation(LinearLayout.HORIZONTAL);
        int[] usi = {9, 10, 11, 12, 13};
        for (int u : usi) canali.addView(methodButton(u), btnLp());
        root.addView(canali);

        stage = new FrameLayout(this);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        sp.topMargin = dp(8);
        sp.bottomMargin = dp(8);
        root.addView(stage, sp);

        pad = new TextView(this);
        pad.setGravity(Gravity.CENTER);
        pad.setTextColor(Color.WHITE);
        pad.setTextSize(20);
        pad.setTypeface(null, 1);
        pad.setBackgroundColor(Color.rgb(38, 40, 52));
        pad.setOnTouchListener(new View.OnTouchListener() {
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    taps++;
                    doMethod(method);
                    renderPad();
                }
                return true;
            }
        });
        stage.addView(pad, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        webWrap = new LinearLayout(this);
        webWrap.setOrientation(LinearLayout.VERTICAL);
        webWrap.setVisibility(View.GONE);
        stage.addView(webWrap, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.HORIZONTAL);
        tools.addView(smallButton("PROVA TUTTI", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                provaTutti();
            }
        }), btnLp());
        tools.addView(smallButton("AZZERA LOG", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                log.setText("");
                lines = 0;
            }
        }), btnLp());
        root.addView(tools);

        LinearLayout tools2 = new LinearLayout(this);
        tools2.setOrientation(LinearLayout.HORIZONTAL);
        tools2.addView(smallButton("VIBRA 700 ms", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                taps++;
                doMethod(8);
                renderPad();
            }
        }), btnLp());
        tools2.addView(smallButton("IMPOSTAZIONI VIBRAZIONE", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                apriImpostazioni();
            }
        }), btnLp());
        root.addView(tools2);

        logWrap = new ScrollView(this);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, dp(132));
        lp.topMargin = dp(6);
        root.addView(logWrap, lp);

        log = new TextView(this);
        log.setTextColor(Color.rgb(200, 205, 215));
        log.setTextSize(10);
        log.setTypeface(android.graphics.Typeface.MONOSPACE);
        log.setPadding(dp(8), dp(8), dp(8), dp(8));
        log.setBackgroundColor(Color.rgb(26, 27, 35));
        logWrap.addView(log);

        setContentView(root);
    }

    private void renderPad() {
        mode.setText("metodo attivo: " + NAMES[method]);
        pad.setText("TOCCA QUI\n\n" + NAMES[method] + "\n\ntocchi: " + taps);
    }

    private void append(final String text) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                lines++;
                log.append(lines + ". " + text + "\n");
                logWrap.post(new Runnable() {
                    @Override
                    public void run() {
                        logWrap.fullScroll(View.FOCUS_DOWN);
                    }
                });
            }
        });
    }

    private String esito(boolean ok, String extra) {
        return ok ? "ok" : "NO (" + extra + ")";
    }

    /** Esegue un metodo; il valore di ritorno finisce nel log. */
    private void doMethod(int m) {
        String label = NAMES[m];
        long t0 = System.currentTimeMillis();
        boolean ok = true;
        String extra = "";

        try {
            switch (m) {
                case 0:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    vib.vibrate(120);
                    break;
                case 1:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    if (Build.VERSION.SDK_INT >= 26) {
                        vib.vibrate(VibrationEffect.createOneShot(120, VibrationEffect.DEFAULT_AMPLITUDE));
                    } else {
                        vib.vibrate(120);
                    }
                    break;
                case 2:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    if (Build.VERSION.SDK_INT >= 26) {
                        vib.vibrate(VibrationEffect.createOneShot(120, 255));
                    } else {
                        vib.vibrate(120);
                    }
                    break;
                case 3:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    long[] pat = {0, 60, 80, 60};
                    if (Build.VERSION.SDK_INT >= 26) {
                        vib.vibrate(VibrationEffect.createWaveform(pat, -1));
                    } else {
                        vib.vibrate(pat, -1);
                    }
                    break;
                case 4:
                    ok = stage.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                    extra = ok ? "" : "richiesta rifiutata dalla view";
                    break;
                case 5:
                    ok = stage.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                    extra = ok ? "" : "richiesta rifiutata dalla view";
                    break;
                case 6:
                    if (am == null) { ok = false; extra = "AudioManager assente"; break; }
                    am.playSoundEffect(AudioManager.FX_KEY_CLICK);
                    break;
                case 7:
                    openWeb();
                    break;
                case 8:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    if (Build.VERSION.SDK_INT >= 26) {
                        vib.vibrate(VibrationEffect.createOneShot(700, 255));
                    } else {
                        vib.vibrate(700);
                    }
                    break;
                case 9:
                    ok = vibCanale(700, VibrationAttributes.USAGE_ALARM);
                    if (!ok) extra = "API troppo vecchia per i canali";
                    break;
                case 10:
                    ok = vibCanale(700, VibrationAttributes.USAGE_NOTIFICATION);
                    if (!ok) extra = "API troppo vecchia per i canali";
                    break;
                case 11:
                    ok = vibCanale(700, VibrationAttributes.USAGE_MEDIA);
                    if (!ok) extra = "API troppo vecchia per i canali";
                    break;
                case 12:
                    ok = vibCanale(700, VibrationAttributes.USAGE_TOUCH);
                    if (!ok) extra = "API troppo vecchia per i canali";
                    break;
                case 13:
                    if (vib == null) { ok = false; extra = "vibratore assente"; break; }
                    if (Build.VERSION.SDK_INT >= 29) {
                        vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK));
                    } else {
                        vib.vibrate(60);
                    }
                    break;
                default:
                    ok = false;
                    extra = "metodo sconosciuto";
            }
        } catch (Throwable t) {
            ok = false;
            extra = t.getClass().getSimpleName() + ": " + t.getMessage();
        }

        long dt = System.currentTimeMillis() - t0;
        boolean has = vib != null && vib.hasVibrator();
        append("#" + taps + " " + label + " -> " + esito(ok, extra)
                + (m < 4 ? (has ? " [vibratore presente]" : " [NESSUN VIBRATORE]") : "")
                + " (" + dt + " ms)");
    }

    /** Vibra su un canale d'uso preciso (Android 13+). false se non supportato. */
    private boolean vibCanale(int ms, int usage) {
        if (vib == null) return false;
        if (Build.VERSION.SDK_INT < 33) return false;
        VibrationEffect eff = VibrationEffect.createOneShot(ms, 255);
        vib.vibrate(eff, VibrationAttributes.createForUsage(usage));
        return true;
    }

    private void apriImpostazioni() {
        append("apro le impostazioni audio/vibrazione di sistema");
        try {
            startActivity(new Intent(Settings.ACTION_SOUND_SETTINGS));
        } catch (Throwable t) {
            try {
                startActivity(new Intent(Settings.ACTION_SETTINGS));
            } catch (Throwable t2) {
                append("impossibile aprire le impostazioni: " + t2.getMessage());
            }
        }
    }

    private void provaTutti() {
        append("--- prova di tutti i metodi, 600 ms di pausa ---");
        for (int i = 0; i < 14; i++) {
            final int m = i;
            pad.postDelayed(new Runnable() {
                @Override
                public void run() {
                    doMethod(m);
                }
            }, i * 600L);
        }
    }

    private void openWeb() {
        if (webMode) return;
        webMode = true;

        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(38, 40, 52));
        web.setHapticFeedbackEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(false);
        s.setAllowFileAccess(false);
        s.setSupportZoom(false);
        s.setDisplayZoomControls(false);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        web.addJavascriptInterface(new VibeBridge(), "AndroidVibe");
        web.setWebViewClient(new WebViewClient());

        String html = "<!doctype html><html><head><meta name='viewport' "
                + "content='width=device-width,initial-scale=1'>"
                + "<style>html,body{margin:0;height:100%;background:#262834;color:#fff;"
                + "font:700 20px system-ui,sans-serif;display:flex;align-items:center;"
                + "justify-content:center;text-align:center;-webkit-user-select:none}"
                + "b{display:block;font-size:52px;margin-top:14px;color:#78dca0}"
                + "small{display:block;font:12px monospace;color:#aab;margin-top:16px;padding:0 18px}"
                + "</style></head><body><div>TOCCA IL WEBVIEW<br>AndroidVibe.buzz(120)"
                + "<b id='n'>0</b><small id='s'>in attesa</small></div>"
                + "<script>var n=0;function hit(e){e.preventDefault();n++;"
                + "document.getElementById('n').textContent=n;"
                + "try{AndroidVibe.buzz(120);document.getElementById('s').textContent="
                + "'buzz(120) inviato alle '+new Date().toLocaleTimeString();}"
                + "catch(err){document.getElementById('s').textContent='ERRORE: '+err;}}"
                + "if(window.PointerEvent){document.body.addEventListener('pointerdown',hit);}"
                + "else{document.body.addEventListener('touchstart',hit);}</script></body></html>";

        web.loadDataWithBaseURL("https://vibetest.local/", html, "text/html", "utf-8", null);
        webWrap.addView(web, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        TextView back = new TextView(this);
        back.setText("← torna al test nativo");
        back.setTextSize(12);
        back.setTextColor(Color.rgb(120, 220, 160));
        back.setGravity(Gravity.CENTER);
        back.setPadding(0, dp(10), 0, dp(10));
        back.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                closeWeb();
            }
        });
        webWrap.addView(back);

        pad.setVisibility(View.GONE);
        webWrap.setVisibility(View.VISIBLE);
        append("WebView aperto: tocca la pagina per provare il ponte nativo.");
    }

    private void closeWeb() {
        if (web != null) {
            webWrap.removeAllViews();
            web.destroy();
            web = null;
        }
        webMode = false;
        webWrap.setVisibility(View.GONE);
        pad.setVisibility(View.VISIBLE);
        append("WebView chiuso.");
    }

    /** Lo stesso ponte che usa il gioco. */
    private class VibeBridge {
        @JavascriptInterface
        public void buzz(int ms) {
            final int d = Math.max(1, Math.min(200, ms));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    boolean ok = true;
                    String extra = "";
                    try {
                        if (vib == null) { ok = false; extra = "vibratore assente"; }
                        else if (Build.VERSION.SDK_INT >= 26) {
                            vib.vibrate(VibrationEffect.createOneShot(d, 255));
                        } else {
                            vib.vibrate(d);
                        }
                    } catch (Throwable t) {
                        ok = false;
                        extra = t.getClass().getSimpleName() + ": " + t.getMessage();
                    }
                    append("WebView AndroidVibe.buzz(" + d + ") -> " + esito(ok, extra));
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        if (webMode) {
            closeWeb();
        } else {
            super.onBackPressed();
        }
    }
}
