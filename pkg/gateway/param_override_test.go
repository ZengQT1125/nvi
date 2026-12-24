package gateway

import (
	"encoding/json"
	"strings"
	"testing"

	"nvidia-api-gateway/pkg/models"
)

func decodeBody(t *testing.T, body []byte) map[string]any {
	t.Helper()
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	return payload
}

func TestApplyParamOverridesAddsMissingField(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","messages":[]}`)
	merged := applyParamOverrides(`{"reasoning_effort":"high"}`, nil, body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "high" {
		t.Fatalf("reasoning_effort = %v, want high", payload["reasoning_effort"])
	}
	if payload["model"] != "meta/llama-3.1-70b-instruct" {
		t.Fatalf("model was lost: %v", payload["model"])
	}
}

func TestApplyParamOverridesKeepsRequestValue(t *testing.T) {
	body := []byte(`{"reasoning_effort":"xhigh","max_tokens":128}`)
	merged := applyParamOverrides(`{"reasoning_effort":"high"}`, nil, body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "xhigh" {
		t.Fatalf("reasoning_effort = %v, want xhigh (request value wins)", payload["reasoning_effort"])
	}
	if payload["max_tokens"].(float64) != 128 {
		t.Fatalf("max_tokens = %v, want 128", payload["max_tokens"])
	}
}

func TestApplyParamOverridesDeepMergesObjects(t *testing.T) {
	body := []byte(`{"chat_template_kwargs":{"thinking":true},"stop":["a","b"]}`)
	merged := applyParamOverrides(`{"chat_template_kwargs":{"thinking":false,"foo":"bar"},"stop":["c"]}`, nil, body)

	payload := decodeBody(t, merged)
	kwargs, ok := payload["chat_template_kwargs"].(map[string]any)
	if !ok {
		t.Fatalf("chat_template_kwargs = %#v", payload["chat_template_kwargs"])
	}
	// 请求已有的子字段保持请求值，请求缺失的子字段用后台值补齐。
	if kwargs["thinking"] != true || kwargs["foo"] != "bar" {
		t.Fatalf("chat_template_kwargs = %#v", kwargs)
	}
	// 数组整体以请求为准，后台数组不替换。
	stop, ok := payload["stop"].([]any)
	if !ok || len(stop) != 2 || stop[0] != "a" || stop[1] != "b" {
		t.Fatalf("stop = %#v, want [a b]", payload["stop"])
	}
}

func TestApplyParamOverridesKeepsLargeNumbers(t *testing.T) {
	// 请求缺失该字段时，后台大整数默认值必须原样补入，不被 float64 改写精度。
	body := []byte(`{"model":"m"}`)
	merged := applyParamOverrides(`{"seed":12345678901234567890}`, nil, body)

	if got := string(merged); !json.Valid(merged) || !strings.Contains(got, "12345678901234567890") {
		t.Fatalf("large number lost in merge: %s", got)
	}
}

func TestApplyParamOverridesIgnoresInvalidConfig(t *testing.T) {
	body := []byte(`{"model":"m"}`)
	for _, raw := range []string{"", "  ", "null", "{}", "[]", "not-json", `{"a":1} {"b":2}`} {
		if got := string(applyParamOverrides(raw, nil, body)); got != string(body) {
			t.Fatalf("raw %q changed body: %s", raw, got)
		}
	}
}

func TestApplyParamOverridesIgnoresNonJSONBody(t *testing.T) {
	body := []byte(`not-json`)
	if got := string(applyParamOverrides(`{"reasoning_effort":"high"}`, nil, body)); got != string(body) {
		t.Fatalf("non-JSON body was rewritten: %s", got)
	}
}

func TestParseParamOverridesValidation(t *testing.T) {
	valid := []string{``, `{}`, `{"reasoning_effort":"high"}`, ` { "a" : { "b" : 1 } } `}
	for _, raw := range valid {
		if _, err := ParseParamOverrides(raw); err != nil {
			t.Fatalf("raw %q should be valid: %v", raw, err)
		}
	}

	invalid := []string{`[]`, `"high"`, `123`, `{`, `{"a":1} {"b":2}`}
	for _, raw := range invalid {
		if _, err := ParseParamOverrides(raw); err == nil {
			t.Fatalf("raw %q should be rejected", raw)
		}
	}
}

func TestApplyParamOverridesSkipsExcludedModel(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","messages":[]}`)
	for _, excluded := range [][]string{
		{"meta/llama-3.1-70b-instruct"},
		{"  Meta/Llama-3.1-70B-Instruct  "},
		{"other/model", "meta/llama-3.1-70b-instruct"},
	} {
		if got := string(applyParamOverrides(`{"reasoning_effort":"high"}`, excluded, body)); got != string(body) {
			t.Fatalf("excluded %#v changed body: %s", excluded, got)
		}
	}
}

func TestApplyParamOverridesAppliesToNonExcludedModel(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-8b-instruct","messages":[]}`)
	merged := applyParamOverrides(`{"reasoning_effort":"high"}`, []string{"meta/llama-3.1-70b-instruct"}, body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "high" {
		t.Fatalf("reasoning_effort = %v, want high for non-excluded model", payload["reasoning_effort"])
	}
	if payload["model"] != "meta/llama-3.1-8b-instruct" {
		t.Fatalf("model was lost: %v", payload["model"])
	}
}

func TestParamOverridesExcludedModelsNormalized(t *testing.T) {
	cfg := models.NormalizeSystemConfig(models.SystemConfig{
		ParamOverridesExcludedModels: []string{"  meta/a  ", "", "meta/a", "meta/b", "   "},
	})
	if len(cfg.ParamOverridesExcludedModels) != 2 {
		t.Fatalf("黑名单应去空白、去空项、去重后剩 2 项，实际 %d 项: %#v", len(cfg.ParamOverridesExcludedModels), cfg.ParamOverridesExcludedModels)
	}
	if cfg.ParamOverridesExcludedModels[0] != "meta/a" || cfg.ParamOverridesExcludedModels[1] != "meta/b" {
		t.Fatalf("黑名单应保持首次出现顺序，实际 %#v", cfg.ParamOverridesExcludedModels)
	}
}
