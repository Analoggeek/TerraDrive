package com.terradrive.mobile;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(TerraMobilePlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
    }
}
