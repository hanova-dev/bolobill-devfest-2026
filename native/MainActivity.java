package pk.bolobill.app;

import android.content.Context;
import android.graphics.Color;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** Lets the page open Android's own print screen (window.print does nothing in a WebView). */
    private final class Printer {

        private final WebView page;

        Printer(WebView page) {
            this.page = page;
        }

        @JavascriptInterface
        public void print() {
            runOnUiThread(() -> {
                PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (manager == null) return;
                manager.print(
                    "BoloBill receipt",
                    page.createPrintDocumentAdapter("BoloBill receipt"),
                    new PrintAttributes.Builder().build()
                );
            });
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView page = getBridge().getWebView();
        page.addJavascriptInterface(new Printer(page), "BoloBillPrint");

        // Keep the app clear of the status bar, navigation bar and keyboard
        View root = findViewById(android.R.id.content);
        root.setBackgroundColor(Color.parseColor("#FFFDF6"));
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime()
            );
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightStatusBars(true);
        WindowCompat.getInsetsController(getWindow(), root).setAppearanceLightNavigationBars(true);
    }
}
