package gateway

import (
	"testing"
	"time"
)

func TestBuildUsageStatsAggregatesBuckets(t *testing.T) {
	systemUsageStatsStore = &usageStatsStore{}
	now := time.Date(2026, 12, 16, 10, 30, 0, 0, time.UTC)
	recordUsageStats(true, usageTotals{PromptTokens: 1000, CompletionTokens: 500, CachedTokens: 200}, 1000)
	recordUsageStats(false, usageTotals{PromptTokens: 300, CompletionTokens: 0, CachedTokens: 0}, 500)
	// 强制落到 now 所在小时桶，避免依赖真实时钟
	bucketStart := now.Truncate(time.Hour).Unix()
	systemUsageStatsStore.buckets = map[int64]*usageHourBucket{
		bucketStart: {
			BucketStart:      bucketStart,
			Requests:         2,
			Failures:         1,
			PromptTokens:     1300,
			CompletionTokens: 500,
			CachedTokens:     200,
			DurationMsSum:    1500,
		},
	}
	response := buildUsageStats(3, now)
	summary := response.Summary
	if summary.Requests != 2 || summary.Failures != 1 {
		t.Fatalf("unexpected request counts: %+v", summary)
	}
	if summary.TotalTokens != 1800 {
		t.Fatalf("expected total tokens 1800, got %d", summary.TotalTokens)
	}
	if summary.UncachedTokens != 1100 {
		t.Fatalf("expected uncached tokens 1100, got %d", summary.UncachedTokens)
	}
	if summary.SuccessRate != 50 {
		t.Fatalf("expected success rate 50, got %v", summary.SuccessRate)
	}
	if summary.AvgLatencyMs != 750 {
		t.Fatalf("expected avg latency 750ms, got %v", summary.AvgLatencyMs)
	}
	if summary.CacheHitRate < 15.3 || summary.CacheHitRate > 15.4 {
		t.Fatalf("expected cache hit rate ~15.38, got %v", summary.CacheHitRate)
	}
	if len(response.Series) != 36 {
		t.Fatalf("expected 36 buckets for 3 days, got %d", len(response.Series))
	}
	var seriesRequests int64
	for _, point := range response.Series {
		seriesRequests += point.Requests
	}
	if seriesRequests != 2 {
		t.Fatalf("expected series requests 2, got %d", seriesRequests)
	}
}

func TestParseUsageHelpers(t *testing.T) {
	jsonBody := []byte(`{"usage":{"prompt_tokens":120,"completion_tokens":30,"prompt_tokens_details":{"cached_tokens":40}}}`)
	totals := parseOpenAIJSONUsage(jsonBody, 999)
	if totals.PromptTokens != 120 || totals.CompletionTokens != 30 || totals.CachedTokens != 40 {
		t.Fatalf("unexpected json totals: %+v", totals)
	}
	fallback := parseOpenAIJSONUsage([]byte(`{"choices":[{"message":{"content":"hello world"}}]}`), 50)
	if fallback.PromptTokens != 50 || fallback.CompletionTokens == 0 {
		t.Fatalf("unexpected fallback totals: %+v", fallback)
	}
	stream := []byte(`data: {"choices":[{"delta":{"content":"hi there"}}]}

data: {"choices":[],"usage":{"prompt_tokens":70,"completion_tokens":12}}

data: [DONE]

`)
	streamTotals := parseOpenAIStreamUsageText(stream, 10)
	if streamTotals.PromptTokens != 70 || streamTotals.CompletionTokens != 12 {
		t.Fatalf("unexpected stream totals: %+v", streamTotals)
	}
	embedding := parseEmbeddingsUsage([]byte(`{"usage":{"prompt_tokens":44,"total_tokens":44}}`), 10)
	if embedding.PromptTokens != 44 {
		t.Fatalf("unexpected embeddings totals: %+v", embedding)
	}
}
