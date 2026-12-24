package gateway

import (
	"net/http"
	"time"

	"nvidia-api-gateway/pkg/models"
)

var upstreamTransport = newUpstreamTransport()

func newUpstreamTransport() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	// 默认 MaxIdleConnsPerHost=2 在并发非流式请求下会频繁重建到同一上游的连接。
	transport.MaxIdleConns = 512
	transport.MaxIdleConnsPerHost = 128
	return transport
}

// newHTTPClient 统一使用系统默认出口（不经过任何代理节点/xray），
// 仅按配置设置请求总超时。
func newHTTPClient(cfg models.SystemConfig) *http.Client {
	timeout := time.Duration(cfg.RequestTimeoutSecond) * time.Second
	if timeout <= 0 {
		timeout = 10 * time.Minute
	}
	return &http.Client{Transport: upstreamTransport, Timeout: timeout}
}

// newStreamHTTPClient 流式请求使用：不设总超时（依赖首包/空闲超时控制）。
func newStreamHTTPClient(cfg models.SystemConfig) *http.Client {
	return &http.Client{Transport: upstreamTransport, Timeout: 0}
}

// newHTTPClientForAPIKey 保留签名兼容，统一走系统默认出口。
func newHTTPClientForAPIKey(cfg models.SystemConfig, _ string) *http.Client {
	return newHTTPClient(cfg)
}

// newStreamHTTPClientForAPIKey 保留签名兼容，统一走系统默认出口。
func newStreamHTTPClientForAPIKey(cfg models.SystemConfig, _ string) *http.Client {
	return newStreamHTTPClient(cfg)
}

func firstByteTimeout(cfg models.SystemConfig) time.Duration {
	timeout := time.Duration(cfg.FirstByteTimeoutMs) * time.Millisecond
	if timeout <= 0 {
		return time.Duration(models.DefaultFirstByteTimeoutMs) * time.Millisecond
	}
	return timeout
}
