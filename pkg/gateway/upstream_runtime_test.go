package gateway

import "testing"

func TestExtractReasoningEffort(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{"top level", `{"model":"qwen/qwen4-35b-a3b","reasoning_effort":"xhigh"}`, "xhigh"},
		{"nested effort", `{"model":"m","reasoning":{"effort":"high"}}`, "high"},
		{"missing", `{"model":"m","messages":[]}`, ""},
		{"invalid json", `not-json`, ""},
		{"empty", ``, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := extractReasoningEffort([]byte(tc.body)); got != tc.want {
				t.Fatalf("extractReasoningEffort(%q) = %q, want %q", tc.body, got, tc.want)
			}
		})
	}
}

func TestRecordUpstreamRuntimeEventMetaKeepsEffortAndLatency(t *testing.T) {
	recordUpstreamRuntimeEventMeta("chat.stream", "upstream_ok", "", true, 200, "ok", "", "qwen/qwen4-35b-a3b", "xhigh", 3700, 1100)
	snapshot := systemUpstreamRuntimeStore.snapshot(nil)
	if snapshot.LastEvent == nil {
		t.Fatal("last event is nil")
	}
	last := snapshot.LastEvent
	if last.ReasoningEffort != "xhigh" {
		t.Fatalf("reasoningEffort = %q, want xhigh", last.ReasoningEffort)
	}
	if last.DurationMs != 3700 || last.FirstByteMs != 1100 {
		t.Fatalf("duration/firstByte = %d/%d, want 3700/1100", last.DurationMs, last.FirstByteMs)
	}
}
