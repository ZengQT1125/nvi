package gateway

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"nvidia-api-gateway/pkg/db"

	"github.com/gofiber/fiber/v2"
)

// 用量统计：按小时聚合，持久化到 store/state/usage_stats.json。
// 每次客户端请求结束时记录一条：成功/失败、prompt/completion/cached token、耗时。
const (
	usageStatsRetentionDays = 60
	usageCreditsPerToken    = 1_500_000.0
)

type usageTotals struct {
	PromptTokens     int64
	CompletionTokens int64
	CachedTokens     int64
}

type usageHourBucket struct {
	BucketStart      int64 `json:"bucketStart"`
	Requests         int64 `json:"requests"`
	Failures         int64 `json:"failures"`
	PromptTokens     int64 `json:"promptTokens"`
	CompletionTokens int64 `json:"completionTokens"`
	CachedTokens     int64 `json:"cachedTokens"`
	DurationMsSum    int64 `json:"durationMsSum"`
}

type persistedUsageStats struct {
	Buckets []usageHourBucket `json:"buckets"`
}

type usageStatsStore struct {
	mu       sync.Mutex
	loaded   bool
	filePath string
	buckets  map[int64]*usageHourBucket
	dirty    bool
	flushing bool
}

var systemUsageStatsStore = &usageStatsStore{}

type usageStatsPoint struct {
	BucketStart      int64   `json:"bucketStart"`
	Requests         int64   `json:"requests"`
	Failures         int64   `json:"failures"`
	PromptTokens     int64   `json:"promptTokens"`
	CompletionTokens int64   `json:"completionTokens"`
	TotalTokens      int64   `json:"totalTokens"`
	CachedTokens     int64   `json:"cachedTokens"`
	AvgLatencyMs     float64 `json:"avgLatencyMs"`
}

type usageStatsSummary struct {
	Requests         int64   `json:"requests"`
	Failures         int64   `json:"failures"`
	SuccessRate      float64 `json:"successRate"`
	PromptTokens     int64   `json:"promptTokens"`
	CompletionTokens int64   `json:"completionTokens"`
	TotalTokens      int64   `json:"totalTokens"`
	CachedTokens     int64   `json:"cachedTokens"`
	UncachedTokens   int64   `json:"uncachedTokens"`
	CacheHitRate     float64 `json:"cacheHitRate"`
	AvgLatencyMs     float64 `json:"avgLatencyMs"`
	TokensPerSecond  float64 `json:"tokensPerSecond"`
	Credits          float64 `json:"credits"`
}

type usageStatsResponse struct {
	GeneratedAt   time.Time         `json:"generatedAt"`
	Days          int               `json:"days"`
	BucketSeconds int64             `json:"bucketSeconds"`
	Summary       usageStatsSummary `json:"summary"`
	Series        []usageStatsPoint `json:"series"`
}

func GetUsageStats() fiber.Handler {
	return func(c *fiber.Ctx) error {
		days := 3
		if raw := strings.TrimSpace(c.Query("days")); raw != "" {
			if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
				days = parsed
			}
		}
		return c.JSON(buildUsageStats(days, time.Now()))
	}
}

func usageBucketSeconds(days int) int64 {
	switch {
	case days <= 1:
		return 3600
	case days <= 3:
		return 2 * 3600
	case days <= 7:
		return 6 * 3600
	default:
		return 24 * 3600
	}
}

func buildUsageStats(days int, now time.Time) usageStatsResponse {
	if days <= 0 {
		days = 3
	}
	if days > 30 {
		days = 30
	}
	bucketSeconds := usageBucketSeconds(days)
	totalBuckets := int(int64(days*86400) / bucketSeconds)
	if totalBuckets < 1 {
		totalBuckets = 1
	}
	alignedEnd := now.Unix() - now.Unix()%bucketSeconds
	startUnix := alignedEnd - int64(totalBuckets-1)*bucketSeconds

	type aggregate struct {
		requests         int64
		failures         int64
		promptTokens     int64
		completionTokens int64
		cachedTokens     int64
		durationMsSum    int64
	}
	aggregates := make([]aggregate, totalBuckets)

	s := systemUsageStatsStore
	s.mu.Lock()
	s.ensureLoadedLocked()
	for _, bucket := range s.buckets {
		if bucket == nil {
			continue
		}
		offset := bucket.BucketStart - startUnix
		if offset < 0 || offset >= int64(totalBuckets)*bucketSeconds {
			continue
		}
		idx := int(offset / bucketSeconds)
		agg := &aggregates[idx]
		agg.requests += bucket.Requests
		agg.failures += bucket.Failures
		agg.promptTokens += bucket.PromptTokens
		agg.completionTokens += bucket.CompletionTokens
		agg.cachedTokens += bucket.CachedTokens
		agg.durationMsSum += bucket.DurationMsSum
	}
	s.mu.Unlock()

	response := usageStatsResponse{
		GeneratedAt:   now,
		Days:          days,
		BucketSeconds: bucketSeconds,
		Series:        make([]usageStatsPoint, 0, totalBuckets),
	}
	var summary usageStatsSummary
	var durationMsSum int64
	for i := range aggregates {
		agg := &aggregates[i]
		point := usageStatsPoint{
			BucketStart:      startUnix + int64(i)*bucketSeconds,
			Requests:         agg.requests,
			Failures:         agg.failures,
			PromptTokens:     agg.promptTokens,
			CompletionTokens: agg.completionTokens,
			TotalTokens:      agg.promptTokens + agg.completionTokens,
			CachedTokens:     agg.cachedTokens,
		}
		if agg.requests > 0 {
			point.AvgLatencyMs = float64(agg.durationMsSum) / float64(agg.requests)
		}
		response.Series = append(response.Series, point)

		summary.Requests += agg.requests
		summary.Failures += agg.failures
		summary.PromptTokens += agg.promptTokens
		summary.CompletionTokens += agg.completionTokens
		summary.CachedTokens += agg.cachedTokens
		durationMsSum += agg.durationMsSum
	}
	summary.TotalTokens = summary.PromptTokens + summary.CompletionTokens
	if summary.CachedTokens > summary.PromptTokens {
		summary.CachedTokens = summary.PromptTokens
	}
	summary.UncachedTokens = summary.PromptTokens - summary.CachedTokens
	if summary.Requests > 0 {
		summary.SuccessRate = float64(summary.Requests-summary.Failures) / float64(summary.Requests) * 100
		summary.AvgLatencyMs = float64(durationMsSum) / float64(summary.Requests)
	}
	if summary.PromptTokens > 0 {
		summary.CacheHitRate = float64(summary.CachedTokens) / float64(summary.PromptTokens) * 100
	}
	if durationMsSum > 0 {
		summary.TokensPerSecond = float64(summary.CompletionTokens) * 1000 / float64(durationMsSum)
	}
	summary.Credits = float64(summary.TotalTokens) / usageCreditsPerToken
	response.Summary = summary
	return response
}

func recordUsageStats(success bool, totals usageTotals, durationMs int64) {
	s := systemUsageStatsStore
	if s == nil {
		return
	}
	now := time.Now()
	bucketStart := now.Truncate(time.Hour).Unix()
	if durationMs < 0 {
		durationMs = 0
	}
	s.mu.Lock()
	s.ensureLoadedLocked()
	bucket := s.buckets[bucketStart]
	if bucket == nil {
		bucket = &usageHourBucket{BucketStart: bucketStart}
		s.buckets[bucketStart] = bucket
	}
	bucket.Requests++
	if !success {
		bucket.Failures++
	}
	bucket.PromptTokens += totals.PromptTokens
	bucket.CompletionTokens += totals.CompletionTokens
	bucket.CachedTokens += totals.CachedTokens
	bucket.DurationMsSum += durationMs
	cutoff := now.AddDate(0, 0, -usageStatsRetentionDays).Unix()
	for key := range s.buckets {
		if key < cutoff {
			delete(s.buckets, key)
		}
	}
	s.dirty = true
	startFlush := !s.flushing
	if startFlush {
		s.flushing = true
	}
	s.mu.Unlock()
	if startFlush {
		go s.flushLoop()
	}
}

func (s *usageStatsStore) flushLoop() {
	for {
		s.mu.Lock()
		if !s.dirty {
			s.flushing = false
			s.mu.Unlock()
			return
		}
		s.dirty = false
		path := s.filePath
		encoded, err := s.marshalLocked()
		s.mu.Unlock()
		if path != "" && err == nil {
			writeUsageStatsFile(path, encoded)
		}
	}
}

func (s *usageStatsStore) marshalLocked() ([]byte, error) {
	persisted := persistedUsageStats{Buckets: make([]usageHourBucket, 0, len(s.buckets))}
	for _, bucket := range s.buckets {
		if bucket != nil {
			persisted.Buckets = append(persisted.Buckets, *bucket)
		}
	}
	return json.Marshal(persisted)
}

func writeUsageStatsFile(path string, data []byte) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return
	}
	tmpPath := path + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0o644); err != nil {
		return
	}
	_ = os.Rename(tmpPath, path)
}

func (s *usageStatsStore) ensureLoadedLocked() {
	if s.loaded {
		return
	}
	s.loaded = true
	s.filePath = db.UsageStatsFilePath()
	if s.buckets == nil {
		s.buckets = make(map[int64]*usageHourBucket)
	}
	path := s.filePath
	if path == "" {
		return
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return
	}
	var persisted persistedUsageStats
	if err := json.Unmarshal(raw, &persisted); err != nil {
		return
	}
	for i := range persisted.Buckets {
		bucket := persisted.Buckets[i]
		copy := bucket
		s.buckets[bucket.BucketStart] = &copy
	}
}

func usageNumber(value any) int64 {
	switch v := value.(type) {
	case float64:
		return int64(v)
	case float32:
		return int64(v)
	case int:
		return int64(v)
	case int64:
		return v
	case json.Number:
		if parsed, err := v.Int64(); err == nil {
			return parsed
		}
	case string:
		if parsed, err := strconv.ParseFloat(strings.TrimSpace(v), 64); err == nil {
			return int64(parsed)
		}
	}
	return 0
}

func usageTotalsFromMap(usage map[string]any) usageTotals {
	if len(usage) == 0 {
		return usageTotals{}
	}
	totals := usageTotals{
		PromptTokens:     usageNumber(lookupUsageValue(usage, "prompt_tokens")),
		CompletionTokens: usageNumber(lookupUsageValue(usage, "completion_tokens")),
	}
	if details, ok := usage["prompt_tokens_details"].(map[string]any); ok {
		totals.CachedTokens = usageNumber(details["cached_tokens"])
	}
	if totals.CachedTokens == 0 {
		totals.CachedTokens = usageNumber(usage["cached_tokens"])
	}
	if totals.CachedTokens > totals.PromptTokens {
		totals.CachedTokens = totals.PromptTokens
	}
	return totals
}

// usageAccumulator 收集流式响应中的 usage 与内容文本；上游没给 usage 时用内容估算 completion。
type usageAccumulator struct {
	usage   map[string]any
	content strings.Builder
}

func (a *usageAccumulator) reset() {
	a.usage = nil
	a.content.Reset()
}

func (a *usageAccumulator) consumeChunk(chunk openAIStreamChunk) {
	if len(chunk.Usage) > 0 {
		a.usage = chunk.Usage
	}
	for _, choice := range chunk.Choices {
		if choice.Delta.Content != "" {
			a.content.WriteString(choice.Delta.Content)
		}
		for _, toolCall := range choice.Delta.ToolCalls {
			if toolCall.Function.Arguments != "" {
				a.content.WriteString(toolCall.Function.Arguments)
			}
		}
	}
}

// openAIStreamUsageTracker 跨任意 chunk 边界解析 SSE 行，不保存完整 SSE 响应。
type openAIStreamUsageTracker struct {
	acc     usageAccumulator
	pending []byte
}

func (t *openAIStreamUsageTracker) consume(raw []byte) {
	for len(raw) > 0 {
		idx := bytes.IndexByte(raw, '\n')
		if idx < 0 {
			t.pending = append(t.pending, raw...)
			return
		}
		line := raw[:idx]
		if len(t.pending) > 0 {
			t.pending = append(t.pending, line...)
			t.consumeLine(t.pending)
			t.pending = t.pending[:0]
		} else {
			t.consumeLine(line)
		}
		raw = raw[idx+1:]
	}
}

func (t *openAIStreamUsageTracker) consumeLine(line []byte) {
	trimmed := strings.TrimSpace(string(line))
	if !strings.HasPrefix(trimmed, "data:") {
		return
	}
	payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
	if payload == "" || payload == "[DONE]" {
		return
	}
	var chunk openAIStreamChunk
	if err := json.Unmarshal([]byte(payload), &chunk); err == nil {
		t.acc.consumeChunk(chunk)
	}
}

func (t *openAIStreamUsageTracker) totals(estPromptTokens int) usageTotals {
	if len(t.pending) > 0 {
		line := t.pending
		t.pending = nil
		t.consumeLine(line)
	}
	return t.acc.totals(estPromptTokens)
}

func (a *usageAccumulator) totals(estPromptTokens int) usageTotals {
	totals := usageTotalsFromMap(a.usage)
	if totals.PromptTokens > 0 || totals.CompletionTokens > 0 {
		return totals
	}
	return usageTotals{
		PromptTokens:     int64(max(estPromptTokens, 0)),
		CompletionTokens: int64(EstimateTokens(a.content.String())),
	}
}

func parseOpenAIJSONUsage(body []byte, estPromptTokens int) usageTotals {
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		return usageTotals{PromptTokens: int64(max(estPromptTokens, 0))}
	}
	if usageMap, ok := payload["usage"].(map[string]any); ok {
		totals := usageTotalsFromMap(usageMap)
		if totals.PromptTokens > 0 || totals.CompletionTokens > 0 {
			return totals
		}
	}
	var content strings.Builder
	if choices, ok := payload["choices"].([]any); ok && len(choices) > 0 {
		if choice, ok := choices[0].(map[string]any); ok {
			if message, ok := choice["message"].(map[string]any); ok {
				content.WriteString(stringValue(message["content"]))
				if toolCalls, ok := message["tool_calls"].([]any); ok {
					for _, toolCall := range toolCalls {
						if callMap, ok := toolCall.(map[string]any); ok {
							if fn, ok := callMap["function"].(map[string]any); ok {
								content.WriteString(stringValue(fn["arguments"]))
							}
						}
					}
				}
			}
		}
	}
	return usageTotals{
		PromptTokens:     int64(max(estPromptTokens, 0)),
		CompletionTokens: int64(EstimateTokens(content.String())),
	}
}

func parseOpenAIStreamUsageText(raw []byte, estPromptTokens int) usageTotals {
	var tracker openAIStreamUsageTracker
	tracker.consume(raw)
	return tracker.totals(estPromptTokens)
}

func parseEmbeddingsUsage(body []byte, estPromptTokens int) usageTotals {
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err == nil {
		if usageMap, ok := payload["usage"].(map[string]any); ok {
			totals := usageTotalsFromMap(usageMap)
			if totals.PromptTokens > 0 {
				totals.CompletionTokens = 0
				return totals
			}
		}
	}
	return usageTotals{PromptTokens: int64(max(estPromptTokens, 0))}
}
