package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"nvidia-api-gateway/pkg/db"
	"nvidia-api-gateway/pkg/models"
	"nvidia-api-gateway/pkg/utils"

	"github.com/gofiber/fiber/v2"
)

// 上游模型目录：拉取 NVIDIA /models 并缓存，供调试页选择模型。
// 健康检查报告/全量模型扫描已下线，这里只保留目录相关逻辑。

type healthCheckResult struct {
	ID          string         `json:"id"`
	Title       string         `json:"title"`
	Method      string         `json:"method"`
	Endpoint    string         `json:"endpoint"`
	Success     bool           `json:"success"`
	HTTPStatus  int            `json:"httpStatus"`
	DurationMs  int64          `json:"durationMs"`
	StatusLabel string         `json:"statusLabel"`
	Detail      string         `json:"detail"`
	Meta        map[string]any `json:"meta,omitempty"`
}

type healthModelCatalogItem struct {
	ID                          string `json:"id"`
	SupportsChatCandidate       bool   `json:"supportsChatCandidate"`
	SupportsEmbeddingsCandidate bool   `json:"supportsEmbeddingsCandidate"`
}

type upstreamModelsResponse struct {
	GeneratedAt  time.Time                `json:"generatedAt"`
	ProbeKeyName string                   `json:"probeKeyName"`
	Models       []healthModelCatalogItem `json:"models"`
	Cached       bool                     `json:"cached,omitempty"`
	Warning      string                   `json:"warning,omitempty"`
}

type healthProbeSelection struct {
	Name       string
	Plaintext  string
	Dedicated  bool
	Configured bool
}

type persistedHealthState struct {
	ModelCatalog []healthModelCatalogItem `json:"modelCatalog,omitempty"`
}

type healthReportStore struct {
	mu           sync.Mutex
	modelCatalog []healthModelCatalogItem
}

var systemHealthStore = &healthReportStore{}

func GetUpstreamModels() fiber.Handler {
	return func(c *fiber.Ctx) error {
		systemHealthStore.ensureHydrated()
		catalog, probeKeyName, err := loadUpstreamModelCatalog(context.Background())
		if err != nil {
			cached := systemHealthStore.modelCatalogSnapshot()
			if len(cached) > 0 {
				return c.JSON(upstreamModelsResponse{
					GeneratedAt:  time.Now(),
					ProbeKeyName: probeKeyName,
					Models:       cached,
					Warning:      err.Error(),
					Cached:       true,
				})
			}
			return c.Status(500).JSON(fiber.Map{"error": err.Error()})
		}
		systemHealthStore.setModelCatalog(catalog)
		pruneParamOverridesForCatalog(catalog)
		return c.JSON(upstreamModelsResponse{
			GeneratedAt:  time.Now(),
			ProbeKeyName: probeKeyName,
			Models:       catalog,
		})
	}
}

// pruneParamOverridesForCatalog 在上游模型目录刷新成功后清理已下线模型的参数覆盖，
// 并把大小写不一致的模型键规范为目录里的模型 ID。
func pruneParamOverridesForCatalog(catalog []healthModelCatalogItem) {
	if len(catalog) == 0 {
		return
	}
	canonicalIDs := make(map[string]string, len(catalog))
	for _, item := range catalog {
		id := strings.TrimSpace(item.ID)
		if id != "" {
			canonicalIDs[strings.ToLower(id)] = id
		}
	}
	if len(canonicalIDs) == 0 {
		return
	}
	_ = db.UpdateStore(func(store *db.Store) error {
		current := store.SystemConfig.ParamOverridesByModel
		if len(current) == 0 {
			return nil
		}
		pruned := make(map[string]string, len(current))
		for rawModel, rawOverride := range current {
			modelID, exists := canonicalIDs[strings.ToLower(strings.TrimSpace(rawModel))]
			if !exists {
				continue
			}
			override := strings.TrimSpace(rawOverride)
			if override == "" || override == "null" || override == "{}" {
				continue
			}
			pruned[modelID] = override
		}
		if len(pruned) == 0 {
			pruned = nil
		}
		if sameParamOverrideMap(current, pruned) {
			return nil
		}
		store.SystemConfig.ParamOverridesByModel = pruned
		return nil
	})
}

func sameParamOverrideMap(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for key, value := range a {
		if b[key] != value {
			return false
		}
	}
	return true
}

func hasDedicatedHealthProbeKey(keys []models.APIKey) bool {
	for _, key := range keys {
		if key.ProbeOnly {
			return true
		}
	}
	return false
}

// healthProbeCandidates 返回按优先级排列的探测候选 Key：
// 1. Active 且标记了“健康检查专用”(ProbeOnly) 的 Key；
// 2. Active 的共享业务 Key 兜底。
func healthProbeCandidates(keys []models.APIKey) ([]healthProbeSelection, error) {
	secret := strings.TrimSpace(utils.GetEncryptionKey())
	if secret == "" {
		return nil, fmt.Errorf("missing ENCRYPTION_KEY")
	}
	probeConfigured := hasDedicatedHealthProbeKey(keys)

	decryptAll := func(candidates []models.APIKey, dedicated bool) []healthProbeSelection {
		out := make([]healthProbeSelection, 0, len(candidates))
		for _, key := range candidates {
			plaintext, err := utils.Decrypt(key.Key, secret)
			if err != nil {
				continue
			}
			out = append(out, healthProbeSelection{
				Name:       healthKeyDisplayName(key),
				Plaintext:  plaintext,
				Dedicated:  dedicated,
				Configured: probeConfigured,
			})
		}
		return out
	}

	dedicatedActive := make([]models.APIKey, 0)
	sharedActive := make([]models.APIKey, 0)
	for _, key := range keys {
		if key.Status != APIKeyStatusActive {
			continue
		}
		if key.ProbeOnly {
			dedicatedActive = append(dedicatedActive, key)
			continue
		}
		sharedActive = append(sharedActive, key)
	}
	byID := func(items []models.APIKey) {
		sort.SliceStable(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	}
	byID(dedicatedActive)
	byID(sharedActive)

	candidates := make([]healthProbeSelection, 0, len(dedicatedActive)+len(sharedActive))
	candidates = append(candidates, decryptAll(dedicatedActive, true)...)
	candidates = append(candidates, decryptAll(sharedActive, false)...)
	if len(candidates) == 0 {
		return nil, fmt.Errorf("no active NVIDIA upstream key available（%s）", describeKeyPool(keys))
	}
	return candidates, nil
}

func selectHealthProbeKey(keys []models.APIKey) (healthProbeSelection, error) {
	candidates, err := healthProbeCandidates(keys)
	if err != nil {
		return healthProbeSelection{}, err
	}
	return candidates[0], nil
}

func healthKeyDisplayName(key models.APIKey) string {
	if name := strings.TrimSpace(key.Name); name != "" {
		return name
	}
	return fmt.Sprintf("Key#%d", key.ID)
}

// describeKeyPool 生成“名称=状态”的池内摘要，只输出名称与状态，不泄露密钥明文。
func describeKeyPool(keys []models.APIKey) string {
	if len(keys) == 0 {
		return "Key 池为空，请先在 Key 管理页录入至少一个上游 Key"
	}
	parts := make([]string, 0, len(keys))
	for _, key := range keys {
		label := key.Status
		if label == "" {
			label = "Unknown"
		}
		if key.ProbeOnly {
			label += "·健康专用"
		}
		parts = append(parts, healthKeyDisplayName(key)+"="+label)
	}
	return "当前 Key 状态：" + strings.Join(parts, "，")
}

const maxModelCatalogProbeAttempts = 3

func loadUpstreamModelCatalog(ctx context.Context) ([]healthModelCatalogItem, string, error) {
	store, err := db.ReadStore()
	if err != nil {
		return nil, "", fmt.Errorf("load store: %w", err)
	}
	cfg := models.NormalizeSystemConfig(store.SystemConfig)
	candidates, err := healthProbeCandidates(store.APIKeys)
	if err != nil {
		return nil, "", err
	}

	lastKeyName := ""
	var lastErr error
	attempts := 0
	for _, candidate := range candidates {
		if attempts >= maxModelCatalogProbeAttempts {
			break
		}
		if ctx.Err() != nil {
			break
		}
		attempts++
		lastKeyName = candidate.Name

		modelsCheck, availableModels := runUpstreamModelsCheck(ctx, cfg, candidate.Plaintext)
		if !modelsCheck.Success {
			lastErr = errors.New(modelsCheck.Detail)
			continue
		}
		catalog := buildModelCatalog(availableModels)
		if len(catalog) == 0 {
			lastErr = errors.New("上游 /models 返回成功但模型列表为空")
			continue
		}
		return catalog, candidate.Name, nil
	}

	if lastErr == nil {
		lastErr = errors.New("没有可用的探测 Key")
	}
	if attempts > 1 {
		lastErr = fmt.Errorf("已尝试 %d 个上游 Key 均失败：%w", attempts, lastErr)
	}
	return nil, lastKeyName, lastErr
}

func buildModelCatalog(modelIDs []string) []healthModelCatalogItem {
	items := make([]healthModelCatalogItem, 0, len(modelIDs))
	seen := make(map[string]struct{}, len(modelIDs))
	for _, raw := range modelIDs {
		modelID := strings.TrimSpace(raw)
		if modelID == "" {
			continue
		}
		if _, ok := seen[modelID]; ok {
			continue
		}
		seen[modelID] = struct{}{}
		lower := strings.ToLower(modelID)
		embeddings := strings.Contains(lower, "embed") || strings.Contains(lower, "embedding") || strings.Contains(lower, "e5") || strings.Contains(lower, "bge") || strings.Contains(lower, "rerank")
		items = append(items, healthModelCatalogItem{
			ID:                          modelID,
			SupportsChatCandidate:       true,
			SupportsEmbeddingsCandidate: embeddings,
		})
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	return items
}

func runUpstreamModelsCheck(ctx context.Context, cfg models.SystemConfig, apiKey string) (healthCheckResult, []string) {
	startedAt := time.Now()
	result := healthCheckResult{
		ID:       "nvidia_models",
		Title:    "NVIDIA 官方 /models",
		Method:   http.MethodGet,
		Endpoint: buildUpstreamURL(cfg, "models", ""),
		Meta:     map[string]any{},
	}
	resp, err := doHealthRequest(ctx, cfg, apiKey, http.MethodGet, "models", nil)
	result.DurationMs = time.Since(startedAt).Milliseconds()
	if err != nil {
		result.StatusLabel = "Error"
		result.Detail = err.Error()
		return result, nil
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	result.HTTPStatus = resp.StatusCode
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		result.StatusLabel = "Failed"
		result.Detail = parseUpstreamError(body, "models request failed")
		return result, nil
	}
	var payload struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(body, &payload)
	availableModels := make([]string, 0, len(payload.Data))
	for _, item := range payload.Data {
		if strings.TrimSpace(item.ID) != "" {
			availableModels = append(availableModels, item.ID)
		}
	}
	result.Success = true
	result.StatusLabel = "Healthy"
	result.Detail = fmt.Sprintf("models=%d", len(availableModels))
	result.Meta["modelCount"] = len(availableModels)
	if len(availableModels) > 0 {
		result.Meta["sampleModel"] = availableModels[0]
	}
	return result, availableModels
}

func newHealthProbeContext(ctx context.Context, cfg models.SystemConfig) (context.Context, context.CancelFunc) {
	timeout := time.Duration(cfg.HealthProbeTimeoutSec) * time.Second
	if timeout <= 0 {
		timeout = time.Duration(models.DefaultHealthProbeTimeoutSec) * time.Second
	}
	return context.WithTimeout(ctx, timeout)
}

func doHealthRequest(ctx context.Context, cfg models.SystemConfig, apiKey, method, endpoint string, body []byte) (*http.Response, error) {
	client := newHTTPClientForAPIKey(cfg, apiKey)
	bodyReader := bytes.NewReader(body)
	probeCtx, cancel := newHealthProbeContext(ctx, cfg)
	defer cancel()
	req, err := http.NewRequestWithContext(probeCtx, method, buildUpstreamURL(cfg, endpoint, extractModelFromBody(body)), bodyReader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	if len(body) > 0 {
		req.Header.Set("Content-Type", "application/json")
	}
	return client.Do(req)
}

func (s *healthReportStore) modelCatalogSnapshot() []healthModelCatalogItem {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return cloneHealthModelCatalog(s.modelCatalog)
}

func (s *healthReportStore) setModelCatalog(catalog []healthModelCatalogItem) {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.modelCatalog = cloneHealthModelCatalog(catalog)
	state := s.snapshotLocked()
	s.mu.Unlock()
	persistHealthState(state)
}

func (s *healthReportStore) ensureHydrated() {
	if s == nil {
		return
	}
	state, err := loadPersistedHealthState()
	if err != nil || state == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.modelCatalog) == 0 {
		s.modelCatalog = cloneHealthModelCatalog(state.ModelCatalog)
	}
}

func (s *healthReportStore) snapshotLocked() *persistedHealthState {
	if s == nil {
		return nil
	}
	return &persistedHealthState{
		ModelCatalog: cloneHealthModelCatalog(s.modelCatalog),
	}
}

func loadPersistedHealthState() (*persistedHealthState, error) {
	store, err := db.ReadStore()
	if err != nil {
		return nil, err
	}
	if len(store.HealthState) == 0 {
		return nil, nil
	}
	var state persistedHealthState
	if err := json.Unmarshal(store.HealthState, &state); err != nil {
		return nil, err
	}
	return &state, nil
}

func persistHealthState(state *persistedHealthState) {
	if state == nil {
		return
	}
	encoded, err := json.Marshal(state)
	if err != nil {
		return
	}
	_ = db.UpdateStore(func(store *db.Store) error {
		store.HealthState = encoded
		return nil
	})
}

func cloneHealthModelCatalog(catalog []healthModelCatalogItem) []healthModelCatalogItem {
	return append([]healthModelCatalogItem(nil), catalog...)
}
