package gateway

import (
	"encoding/json"
	"reflect"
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

func overridesFor(model, raw string) map[string]string {
	return map[string]string{model: raw}
}

func TestApplyParamOverridesAddsMissingField(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","messages":[]}`)
	merged := applyParamOverrides(overridesFor("meta/llama-3.1-70b-instruct", `{"reasoning_effort":"high"}`), body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "high" {
		t.Fatalf("reasoning_effort = %v, want high", payload["reasoning_effort"])
	}
	if payload["model"] != "meta/llama-3.1-70b-instruct" {
		t.Fatalf("model was lost: %v", payload["model"])
	}
}

func TestApplyParamOverridesKeepsRequestValue(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","reasoning_effort":"xhigh","max_tokens":128}`)
	merged := applyParamOverrides(overridesFor("meta/llama-3.1-70b-instruct", `{"reasoning_effort":"high"}`), body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "xhigh" {
		t.Fatalf("reasoning_effort = %v, want xhigh (request value wins)", payload["reasoning_effort"])
	}
	if payload["max_tokens"].(float64) != 128 {
		t.Fatalf("max_tokens = %v, want 128", payload["max_tokens"])
	}
}

func TestApplyParamOverridesDeepMergesObjects(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","chat_template_kwargs":{"thinking":true},"stop":["a","b"]}`)
	merged := applyParamOverrides(overridesFor("meta/llama-3.1-70b-instruct", `{"chat_template_kwargs":{"thinking":false,"foo":"bar"},"stop":["c"]}`), body)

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
	merged := applyParamOverrides(overridesFor("m", `{"seed":12345678901234567890}`), body)

	if got := string(merged); !json.Valid(merged) || !strings.Contains(got, "12345678901234567890") {
		t.Fatalf("large number lost in merge: %s", got)
	}
}

func TestApplyParamOverridesIgnoresInvalidConfig(t *testing.T) {
	body := []byte(`{"model":"m"}`)
	for _, raw := range []string{"", "  ", "null", "{}", "[]", "not-json", `{"a":1} {"b":2}`} {
		if got := string(applyParamOverrides(overridesFor("m", raw), body)); got != string(body) {
			t.Fatalf("raw %q changed body: %s", raw, got)
		}
	}
}

func TestApplyParamOverridesIgnoresNonJSONBody(t *testing.T) {
	body := []byte(`not-json`)
	if got := string(applyParamOverrides(overridesFor("m", `{"reasoning_effort":"high"}`), body)); got != string(body) {
		t.Fatalf("non-JSON body was rewritten: %s", got)
	}
}

func TestApplyParamOverridesIsolatesModels(t *testing.T) {
	overrides := map[string]string{
		"meta/llama-3.1-70b-instruct": `{"reasoning_effort":"high"}`,
		"meta/llama-3.1-8b-instruct":  `{"reasoning_effort":"low","top_p":0.9}`,
	}

	seventy := decodeBody(t, applyParamOverrides(overrides, []byte(`{"model":"meta/llama-3.1-70b-instruct","messages":[]}`)))
	if seventy["reasoning_effort"] != "high" {
		t.Fatalf("70b reasoning_effort = %v, want high", seventy["reasoning_effort"])
	}
	if _, exists := seventy["top_p"]; exists {
		t.Fatalf("70b received 8b override: %#v", seventy)
	}

	eight := decodeBody(t, applyParamOverrides(overrides, []byte(`{"model":"meta/llama-3.1-8b-instruct","messages":[]}`)))
	if eight["reasoning_effort"] != "low" || eight["top_p"].(float64) != 0.9 {
		t.Fatalf("8b overrides = %#v", eight)
	}

	unconfigured := []byte(`{"model":"meta/unconfigured","messages":[]}`)
	if got := string(applyParamOverrides(overrides, unconfigured)); got != string(unconfigured) {
		t.Fatalf("unconfigured model changed: %s", got)
	}
}

func TestApplyParamOverridesMatchesModelIgnoringCaseAndWhitespace(t *testing.T) {
	body := []byte(`{"model":"meta/llama-3.1-70b-instruct","messages":[]}`)
	merged := applyParamOverrides(overridesFor("  Meta/Llama-3.1-70B-Instruct  ", `{"reasoning_effort":"high"}`), body)

	payload := decodeBody(t, merged)
	if payload["reasoning_effort"] != "high" {
		t.Fatalf("reasoning_effort = %v, want high", payload["reasoning_effort"])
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

func TestParamOverridesByModelNormalized(t *testing.T) {
	cfg := models.NormalizeSystemConfig(models.SystemConfig{
		ParamOverridesByModel: map[string]string{
			"  meta/a  ":  ` {"reasoning_effort":"high"} `,
			"meta/empty":  "   ",
			"meta/null":   " null ",
			"meta/object": " {} ",
			"":            `{"x":1}`,
			"meta/b":      `{"top_p":0.9}`,
		},
	})
	want := map[string]string{
		"meta/a": `{"reasoning_effort":"high"}`,
		"meta/b": `{"top_p":0.9}`,
	}
	if !reflect.DeepEqual(cfg.ParamOverridesByModel, want) {
		t.Fatalf("ParamOverridesByModel = %#v, want %#v", cfg.ParamOverridesByModel, want)
	}
}
