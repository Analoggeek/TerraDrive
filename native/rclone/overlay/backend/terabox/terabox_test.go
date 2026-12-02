// Test Terabox filesystem interface
package terabox_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/rclone/rclone/backend/terabox"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fstest"
	"github.com/rclone/rclone/fstest/fstests"
)

func TestNewFsRetriesTransientLoginConnectionFailure(t *testing.T) {
	var attempts atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) == 1 {
				connection, _, err := w.(http.Hijacker).Hijack()
				if err != nil {
					t.Errorf("could not hijack first response: %v", err)
					return
				}
				_ = connection.Close()
				return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprint(w, `{"errno":0}`)
	}))
	defer server.Close()

	_, err := terabox.NewFs(context.Background(), "retry-test", "", configmap.Simple{
		"cookie": "test-session",
		"domain": server.URL,
	})
	if err != nil {
		t.Fatalf("NewFs should recover from the first transient reset: %v", err)
	}
	if got := attempts.Load(); got != 2 {
		t.Fatalf("expected exactly one retry, got %d requests", got)
	}
}

// TestIntegration runs integration tests against the remote
func TestIntegration(t *testing.T) {
	if *fstest.RemoteName == "" {
		*fstest.RemoteName = "TestTerabox:"
	}
	fstests.Run(t, &fstests.Opt{
		RemoteName: *fstest.RemoteName,
		NilObject:  (*terabox.Object)(nil),
	})
}
