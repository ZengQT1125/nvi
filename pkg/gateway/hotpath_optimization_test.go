package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"nvidia-api-gateway/pkg/db"
	"nvidia-api-gateway/pkg/models"
)

func TestSetStreamFlagPreservesNestedValues(t *testing.T) {
	in := []byte(`{"model":"m","stream":false,"metadata":{"big":900719925474099312345,"items":[1,2,3]},"messages":[{"role":"user","content":"hi"}]}`)
	out := setStreamFlag(in, true)
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(out, &fields); err != nil {
		t.Fatal(err)
	}
	if string(fields["stream"]) != "true" {
		t.Fatalf("stream flag = %s", fields["stream"])
	}
	if string(fields["metadata"]) != `{"big":900719925474099312345,"items":[1,2,3]}` {
		t.Fatalf("nested RawMessage changed: %s", fields["metadata"])
	}
	if got := string(setStreamFlag([]byte("null"), true)); got != "null" {
		t.Fatalf("null body changed to %q", got)
	}
	invalid := []byte(`{"model":`)
	if got := string(setStreamFlag(invalid, true)); got != string(invalid) {
		t.Fatalf("invalid JSON changed to %q", got)
	}
}

func TestHTTPClientsShareTunedTransport(t *testing.T) {
	nonStream := newHTTPClient(models.SystemConfig{RequestTimeoutSecond: 17})
	stream := newStreamHTTPClient(models.SystemConfig{})
	if nonStream.Transport != upstreamTransport || stream.Transport != upstreamTransport {
		t.Fatal("clients do not share upstreamTransport")
	}
	if nonStream.Transport == http.DefaultTransport {
		t.Fatal("expected dedicated cloned transport rather than http.DefaultTransport")
	}
	if nonStream.Timeout != 17*time.Second || stream.Timeout != 0 {
		t.Fatalf("unexpected client timeouts: %v / %v", nonStream.Timeout, stream.Timeout)
	}
	transport := upstreamTransport
	if transport.MaxIdleConnsPerHost != 128 || transport.MaxIdleConns < 512 || transport.Proxy == nil {
		t.Fatalf("unexpected transport settings: %#v", upstreamTransport)
	}
}

func TestStreamDoneTrackerAcrossChunkBoundaries(t *testing.T) {
	raw := []byte(strings.Repeat("data: {\"choices\":[{\"delta\":{\"content\":\"abc\"}}]}\n\n", 50) + "data:[DONE]\r\n\r\n")
	var tracker streamDoneTracker
	for i := 0; i < len(raw); {
		n := (i % 23) + 1
		if i+n > len(raw) {
			n = len(raw) - i
		}
		tracker.consume(raw[i : i+n])
		if len(tracker.tail) > 64 {
			t.Fatalf("tail buffer grew to %d", len(tracker.tail))
		}
		i += n
	}
	if !tracker.containsDone() {
		t.Fatal("DONE marker split across chunks was missed")
	}
	tracker.consume([]byte(strings.Repeat("x", 4096)))
	if !tracker.containsDone() {
		t.Fatal("DONE state did not remain latched")
	}
	var absent streamDoneTracker
	absent.consume(bytes.Repeat([]byte("data: hello\n\n"), 100))
	if absent.containsDone() {
		t.Fatal("unexpected DONE marker")
	}
}

func TestOpenAIStreamUsageTrackerAcrossArbitrarySplits(t *testing.T) {
	raw := []byte("data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"}}]}\r\n\r\n" +
		"data: {\"choices\":[{\"delta\":{\"content\":\"你好\"}}]}\r\n\r\n" +
		"data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"arguments\":\"{\\\"a\\\":\"}}]}}]}\r\n\r\n" +
		"data: {\"usage\":{\"prompt_tokens\":0,\"completion_tokens\":0},\"choices\":[]}\r\n\r\n" +
		"data: [DONE]")
	want := legacyStreamUsageForTest(raw, 37)
	for step := 1; step <= 31; step++ {
		var tracker openAIStreamUsageTracker
		for start := 0; start < len(raw); start += step {
			end := start + step
			if end > len(raw) {
				end = len(raw)
			}
			tracker.consume(raw[start:end])
		}
		if got := tracker.totals(37); got != want {
			t.Fatalf("step %d: got %+v, want %+v", step, got, want)
		}
	}
	if want.CompletionTokens <= 0 {
		t.Fatalf("zero usage map should fall back to content estimate: %+v", want)
	}
}

func legacyStreamUsageForTest(raw []byte, estPromptTokens int) usageTotals {
	var acc usageAccumulator
	for _, line := range strings.Split(string(raw), "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
		if payload == "" || payload == "[DONE]" {
			continue
		}
		var chunk openAIStreamChunk
		if json.Unmarshal([]byte(payload), &chunk) == nil {
			acc.consumeChunk(chunk)
		}
	}
	return acc.totals(estPromptTokens)
}

type singleThreadStreamWriter struct {
	buf     bytes.Buffer
	flushes int
}

func (w *singleThreadStreamWriter) Write(p []byte) (int, error) { return w.buf.Write(p) }
func (w *singleThreadStreamWriter) Flush()                      { w.flushes++ }

func TestDrainOpenAIChunksEmitsKeepAliveOnWriterLoop(t *testing.T) {
	pr, pw := io.Pipe()
	defer pr.Close()
	chunks := []string{"data: one\n\n", "data: two\n\n", "data: three\n\n"}
	producerDone := make(chan error, 1)
	go func() {
		defer pw.Close()
		for _, chunk := range chunks {
			if _, err := io.WriteString(pw, chunk); err != nil {
				producerDone <- err
				return
			}
			time.Sleep(4 * time.Millisecond)
		}
		producerDone <- nil
	}()

	writer := &singleThreadStreamWriter{}
	state := drainOpenAIChunks(context.Background(), pr, pw, time.Second, 2*time.Millisecond, func() bool {
		_, err := io.WriteString(writer, ": keep-alive\n\n")
		writer.Flush()
		return err == nil
	}, func(chunk []byte) bool {
		_, err := writer.Write(chunk)
		writer.Flush()
		return err == nil
	})
	if err := <-producerDone; err != nil {
		t.Fatal(err)
	}
	if state != drainEOF {
		t.Fatalf("drain state = %v", state)
	}
	gotPayload := strings.ReplaceAll(writer.buf.String(), ": keep-alive\n\n", "")
	if gotPayload != strings.Join(chunks, "") {
		t.Fatalf("payload altered: %q", gotPayload)
	}
	if !strings.Contains(writer.buf.String(), ": keep-alive\n\n") {
		t.Fatal("expected at least one keep-alive frame")
	}
}

func TestDrainOpenAIChunksKeepAliveDoesNotResetUpstreamIdleTimeout(t *testing.T) {
	pr, pw := io.Pipe()
	defer pr.Close()
	keepAlives := 0
	start := time.Now()
	state := drainOpenAIChunks(context.Background(), pr, pw, 25*time.Millisecond, 3*time.Millisecond, func() bool {
		keepAlives++
		return true
	}, func([]byte) bool { return true })
	if state != drainIdleTimeout {
		t.Fatalf("expected idle timeout, got %v after %v", state, time.Since(start))
	}
	if keepAlives == 0 {
		t.Fatal("keep-alive did not run while waiting on silent upstream")
	}
}

func TestAcquireKeyWithQueueWakesOnRelease(t *testing.T) {
	sched := prepareGatewayTestState(t, "http://127.0.0.1:1", []testAPIKey{{
		Name: "queue-key", Plaintext: "queue-key", Weight: 1, Status: APIKeyStatusActive,
	}})
	held, err := sched.AcquireKey(context.Background(), 1, "")
	if err != nil || held != "queue-key" {
		t.Fatalf("pre-acquire = %q, %v", held, err)
	}
	defer sched.ReleaseKey(context.Background(), "queue-key")

	g := &Gateway{scheduler: sched}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	type queueResult struct {
		key string
		err error
	}
	resultCh := make(chan queueResult, 1)
	go func() {
		key, err := g.acquireKeyWithQueue(ctx, nil, nil, 1, false, "test.queue", "")
		resultCh <- queueResult{key: key, err: err}
	}()

	time.Sleep(80 * time.Millisecond)
	startRelease := time.Now()
	if err := sched.ReleaseKey(context.Background(), "queue-key"); err != nil {
		t.Fatal(err)
	}
	select {
	case result := <-resultCh:
		if result.err != nil || result.key != "queue-key" {
			t.Fatalf("queue returned %q, %v", result.key, result.err)
		}
		if time.Since(startRelease) > 400*time.Millisecond {
			t.Fatalf("queue woke only after fallback poll: %v", time.Since(startRelease))
		}
		_ = sched.ReleaseKey(context.Background(), result.key)
	case <-time.After(time.Second):
		t.Fatal("queue did not wake after key release")
	}
}

type stubLiveStreamTranslator struct {
	started     bool
	hasContent  bool
	finishCount int
}

func (s *stubLiveStreamTranslator) Consume(openAIStreamChunk) error {
	s.started = true
	s.hasContent = true
	return nil
}
func (s *stubLiveStreamTranslator) Finish() error      { s.finishCount++; return nil }
func (s *stubLiveStreamTranslator) Error(string) error { return nil }
func (s *stubLiveStreamTranslator) HasContent() bool   { return s.hasContent }
func (s *stubLiveStreamTranslator) Started() bool      { return s.started }

func TestRelayOpenAIStreamReportsIdleTimeoutInsteadOfSuccess(t *testing.T) {
	pr, pw := io.Pipe()
	defer pr.Close()
	defer pw.Close()
	translator := &stubLiveStreamTranslator{started: true, hasContent: true}
	err := relayOpenAIStream(context.Background(), pr, translator, streamRelayOptions{
		IdleTimeout: 25 * time.Millisecond,
		Writer:      io.Discard,
	})
	if !errors.Is(err, errStreamIdleTimeout) {
		t.Fatalf("expected idle timeout error, got %v", err)
	}
	if translator.finishCount != 1 {
		t.Fatalf("expected one Finish call, got %d", translator.finishCount)
	}
}

func TestRelayOpenAIStreamPropagatesContextCancellation(t *testing.T) {
	pr, pw := io.Pipe()
	defer pr.Close()
	defer pw.Close()
	ctx, cancel := context.WithCancel(context.Background())
	timer := time.AfterFunc(20*time.Millisecond, cancel)
	defer timer.Stop()
	translator := &stubLiveStreamTranslator{started: true, hasContent: true}
	err := relayOpenAIStream(ctx, pr, translator, streamRelayOptions{
		IdleTimeout: time.Second,
		Writer:      io.Discard,
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	if translator.finishCount != 0 {
		t.Fatalf("canceled stream emitted clean Finish: %d", translator.finishCount)
	}
}

func TestUsageStatsFlushStaysOnOriginalStorePath(t *testing.T) {
	base := t.TempDir()
	storeA := filepath.Join(base, "a", "gateway.json")
	storeB := filepath.Join(base, "b", "gateway.json")
	db.InitDB(storeA)
	expectedPath := db.UsageStatsFilePath()

	s := &usageStatsStore{}
	s.mu.Lock()
	s.ensureLoadedLocked()
	bucketStart := time.Now().Truncate(time.Hour).Unix()
	s.buckets[bucketStart] = &usageHourBucket{BucketStart: bucketStart, Requests: 1}
	s.dirty = true
	s.flushing = true
	s.mu.Unlock()

	db.InitDB(storeB)
	storeBUsagePath := db.UsageStatsFilePath()
	done := make(chan struct{})
	go func() {
		s.flushLoop()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("usage flush did not finish")
	}

	data, err := os.ReadFile(expectedPath)
	if err != nil {
		t.Fatalf("original usage file was not written: %v", err)
	}
	if !bytes.Contains(data, []byte(`"bucketStart"`)) {
		t.Fatalf("unexpected usage payload: %s", data)
	}
	if _, err := os.Stat(storeBUsagePath); !os.IsNotExist(err) {
		t.Fatalf("old store wrote into new store path %s (err=%v)", storeBUsagePath, err)
	}
}
