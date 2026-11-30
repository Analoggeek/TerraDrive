package com.terradrive.mobile;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

/** Confirms the packaged Android Go helper is executable by the installed app process. */
@RunWith(AndroidJUnit4.class)
public final class AndroidHelperSmokeTest {
    @Test public void bundledRcloneStartsInsideTheAppSandbox() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        File helper = new File(context.getApplicationInfo().nativeLibraryDir, "libterradrive_rclone.so");
        assertTrue("Android rclone helper must be packaged for this device ABI", helper.isFile());
        helper.setExecutable(true, true);

        Process process = new ProcessBuilder(helper.getAbsolutePath(), "version")
                .redirectErrorStream(true).start();
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        Thread drain = new Thread(() -> copy(process.getInputStream(), output), "terradrive-rclone-smoke");
        drain.start();
        if (!process.waitFor(25, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new AssertionError("Bundled rclone did not start before the timeout");
        }
        drain.join(5000);
        String result = new String(output.toByteArray(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals("rclone version command should exit successfully: " + result, 0, process.exitValue());
        assertTrue("Expected the bundled rclone version in output", result.contains("rclone v1.75.0"));
    }

    private static void copy(InputStream input, ByteArrayOutputStream output) {
        byte[] bytes = new byte[4096];
        try {
            int read;
            while ((read = input.read(bytes)) != -1) output.write(bytes, 0, read);
        } catch (Exception ignored) { }
    }
}
