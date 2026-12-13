//go:build e2e

// Package e2e is the top of the QueerGlobal hub's test pyramid: it builds the
// real binary, starts it on a free port against a fresh database file, and
// runs the shared conformance suite (conformance/) against it with Node.
//
// Run it with:
//
//	(cd conformance/runner && npm ci)
//	go test -tags e2e -count=1 ./apps/queerglobal/e2e/...
package e2e

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

const adminToken = "e2e-admin-token"

// repoRoot returns the hub-framework checkout this file lives in.
func repoRoot(t *testing.T) string {
	t.Helper()
	_, file, _, ok := runtime.Caller(0)
	require.True(t, ok)
	return filepath.Clean(filepath.Join(filepath.Dir(file), "..", "..", ".."))
}

// server is a running queerglobal binary.
type server struct {
	cmd     *exec.Cmd
	baseURL string
	log     *bytes.Buffer
}

// buildBinary compiles ./apps/queerglobal into dir and returns its path.
func buildBinary(t *testing.T, root, dir string) string {
	t.Helper()
	binary := filepath.Join(dir, "queerglobal")
	build := exec.Command("go", "build", "-o", binary, "./apps/queerglobal")
	build.Dir = root
	build.Env = append(os.Environ(), "CGO_ENABLED=0")
	output, err := build.CombinedOutput()
	require.NoError(t, err, "go build: %s", output)
	return binary
}

// freePort asks the kernel for an unused TCP port.
func freePort(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	defer listener.Close()
	return listener.Addr().(*net.TCPAddr).Port
}

// startServer runs binary with a fresh database and waits until /health
// answers 200. The process is stopped when the test ends.
func startServer(t *testing.T, root, binary, dataDir string) *server {
	t.Helper()
	port := freePort(t)
	logs := &bytes.Buffer{}
	cmd := exec.Command(binary)
	cmd.Dir = root
	cmd.Env = append(os.Environ(),
		"ADMIN_TOKEN="+adminToken,
		fmt.Sprintf("PORT=%d", port),
		"DB_PATH="+filepath.Join(dataDir, "e2e.db"),
		"HUB_CONFIG_DIR="+filepath.Join(root, "apps", "queerglobal", "hubconfig"),
		"LOG_LEVEL=warn",
	)
	cmd.Stdout = logs
	cmd.Stderr = logs
	require.NoError(t, cmd.Start())
	s := &server{cmd: cmd, baseURL: fmt.Sprintf("http://127.0.0.1:%d", port), log: logs}
	t.Cleanup(func() {
		_ = cmd.Process.Signal(os.Interrupt)
		done := make(chan struct{})
		go func() { _ = cmd.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			_ = cmd.Process.Kill()
		}
		if t.Failed() {
			t.Logf("server log:\n%s", logs.String())
		}
	})
	s.waitHealthy(t, 20*time.Second)
	return s
}

func (s *server) waitHealthy(t *testing.T, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	client := &http.Client{Timeout: time.Second}
	for time.Now().Before(deadline) {
		response, err := client.Get(s.baseURL + "/health")
		if err == nil {
			_ = response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatalf("server at %s did not become healthy within %s; log:\n%s", s.baseURL, timeout, s.log.String())
}

// conformanceReport is the part of the runner's JSON report this test reads.
type conformanceReport struct {
	Passed int `json:"passed"`
	Failed int `json:"failed"`
}

// runConformance runs the conformance runner against baseURL and returns its
// combined output and parsed report. A non-zero exit fails the test.
func runConformance(t *testing.T, root, baseURL, reportPath string) (string, conformanceReport) {
	t.Helper()
	runnerDir := filepath.Join(root, "conformance", "runner")
	if _, err := os.Stat(filepath.Join(runnerDir, "node_modules")); err != nil {
		t.Fatalf("conformance runner dependencies missing; run `npm ci` in %s", runnerDir)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, "node", "bin/conformance.ts",
		"--base-url", baseURL, "--cases", "../cases", "--report", reportPath)
	cmd.Dir = runnerDir
	cmd.Env = append(os.Environ(), "ADMIN_TOKEN="+adminToken)
	output, err := cmd.CombinedOutput()
	require.NoError(t, err, "conformance runner failed:\n%s", output)

	raw, err := os.ReadFile(reportPath)
	require.NoError(t, err)
	var report conformanceReport
	require.NoError(t, json.Unmarshal(raw, &report), "report: %s", raw)
	return string(output), report
}

func TestConformanceSuiteAgainstRealBinary(t *testing.T) {
	root := repoRoot(t)
	work := t.TempDir()
	binary := buildBinary(t, root, work)
	srv := startServer(t, root, binary, work)

	output, report := runConformance(t, root, srv.baseURL, filepath.Join(work, "report.json"))
	t.Log(output)
	require.Zero(t, report.Failed, "failed cases")
	cases, err := filepath.Glob(filepath.Join(root, "conformance", "cases", "*.yaml"))
	require.NoError(t, err)
	require.NotEmpty(t, cases)
	require.Equal(t, len(cases), report.Passed, "every case in conformance/cases passes")

	// A second run against the same database must pass too: cases are
	// isolated by ${RUN_ID}/${CASE_ID}, and the server keeps its data.
	_, again := runConformance(t, root, srv.baseURL, filepath.Join(work, "report-2.json"))
	require.Zero(t, again.Failed, "failed cases on the second run")
}
