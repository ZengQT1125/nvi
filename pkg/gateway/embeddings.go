package gateway

import (
	"context"
	"net/http"
	"time"

	"nvidia-api-gateway/pkg/models"

	"github.com/gofiber/fiber/v2"
)

func (g *Gateway) HandleOpenAIEmbeddings(c *fiber.Ctx) error {
	cfg := loadSystemConfig()
	if !protocolEnabled(cfg, "openai") {
		return c.Status(fiber.StatusNotFound).JSON(openAIError("route_disabled", "OpenAI compatibility route is disabled", "invalid_request_error"))
	}
	translatedBody, meta, err := TranslateEmbeddingsRequest(c.Body())
	if err != nil {
		return c.Status(fiber.StatusBadRequest).JSON(openAIError("invalid_request_error", err.Error(), "invalid_request_error"))
	}
	masterKey, _ := c.Locals("masterKey").(*models.MasterKey)
	affinityID := resolveConversationAffinityID(c.Get("X-Conversation-ID"), c.Body(), masterKey)
	estTokens := EstimateTokens(meta.Prompt)

	// 模型级熔断检查
	if g.modelBreaker.isOpen(meta.RequestedModel) {
		return c.Status(fiber.StatusTooManyRequests).JSON(openAIError("model_circuit_open", "上游模型暂时过载，已熔断保护，请稍后重试", "rate_limit_error"))
	}

	if err := g.usageTracker.Check(context.Background(), masterKey, estTokens); err != nil {
		status := fiber.StatusTooManyRequests
		errorCode := "rate_limit_exceeded"
		if err.Error() == "Quota exceeded" {
			status = fiber.StatusPaymentRequired
			errorCode = "quota_exceeded"
		}
		return c.Status(status).JSON(openAIError(errorCode, err.Error(), "rate_limit_error"))
	}
	startedAt := time.Now()
	result := g.executeOpenAIJSONPath(context.Background(), translatedBody, "embeddings", estTokens, masterKey, affinityID)
	upstreamStatus := result.Headers["X-Gateway-Upstream-Status"]
	success := result.StatusCode >= 200 && result.StatusCode < 300 && (upstreamStatus == "" || upstreamStatus == "success")
	recordUsageStats(success, parseEmbeddingsUsage(result.Body, estTokens), time.Since(startedAt).Milliseconds())
	if result.ContentType != "" {
		c.Set("Content-Type", result.ContentType)
	}
	applyResponseHeaders(c, result.Headers)
	return c.Status(result.StatusCode).Send(result.Body)
}

func (g *Gateway) executeOpenAIJSONPath(ctx context.Context, translatedBody []byte, endpointPath string, estTokens int, masterKey *models.MasterKey, affinityID string) proxyResult {
	cfg := loadSystemConfig()
	diagnostics := newUpstreamAttemptDiagnostics(endpointPath)
	lastErr := "upstream request failed"
	for i := 0; i < crossKeyAttemptBudget(cfg.MaxRetries); i++ {
		key, reusedPreferredKey, err := g.acquirePreferredKeyWithQueue(ctx, nil, nil, cfg.MaxConcurrency, false, endpointPath, affinityID, extractModelFromBody(translatedBody))
		if key != "" {
			diagnostics.noteSelectedKey(key)
		}
		if key != "" {
			g.refreshConversationKeyBinding(affinityID, key, false)
		}
		if err != nil {
			if err.Error() == "queue timeout" {
				return proxyResult{StatusCode: http.StatusServiceUnavailable, ContentType: "application/json", Body: mustJSON(openAIError("queue_timeout", "Queue timeout, no available keys", "server_error"))}
			}
			lastErr = err.Error()
			continue
		}
		result, retry := g.callUpstreamJSONPath(ctx, cfg, key, endpointPath, translatedBody, affinityID)
		_ = g.scheduler.ReleaseKey(ctx, key)
		if retry {
			diagnostics.noteRetry("上一个上游 NVIDIA 官方 Key 请求失败，已继续重试可用 Key")
			if diagnostics.LastRetryCause != "" {
				lastErr = diagnostics.LastRetryCause
			}
			continue
		}
		if result.StatusCode >= 200 && result.StatusCode < 300 {
			g.refreshConversationKeyBinding(affinityID, key, !reusedPreferredKey)
			if err := g.usageTracker.Record(ctx, masterKey, estTokens); err == nil {
				incrementQuota(masterKey, estTokens)
			}
			applyProxyHeaders(&result, diagnostics.headers())
			return result
		}
		if len(result.Body) > 0 {
			applyProxyHeaders(&result, diagnostics.headers())
			return result
		}
		lastErr = "upstream request failed"
	}
	result := proxyResult{StatusCode: http.StatusBadGateway, ContentType: "application/json", Body: mustJSON(openAIError("upstream_error", lastErr, "api_error"))}
	applyProxyHeaders(&result, diagnostics.headers())
	return result
}
