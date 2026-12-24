package gateway

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
)

// 参数覆盖：后台「系统设置 → 按模型参数覆盖」里为每个模型单独维护的 JSON 对象。
// 网关在把请求转发给上游之前，会按最终上游模型取出对应配置作为默认值合并进请求体：
//   - 上游请求体没有该字段 → 新增该字段（后台值生效）；
//   - 上游请求体已有该字段 → 以请求传入的值为准，后台值不覆盖；
//   - 两边都是 JSON 对象时递归合并：请求已有的子字段保持请求值，
//     请求缺失的子字段用后台值补齐。
//
// 典型用法：只给模型 meta/llama-3.1-70b-instruct 配 {"reasoning_effort":"high"}，
// 该模型客户端不带此参数时自动补上 high；其他模型不受影响。

// ParseParamOverrides 解析后台配置的参数覆盖 JSON。
// 空字符串 / null 视为「未配置」，返回 (nil, nil)；
// 非 JSON 对象（数组、字符串、数字等）返回错误。
func ParseParamOverrides(raw string) (map[string]any, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}

	decoder := json.NewDecoder(strings.NewReader(trimmed))
	// 使用 json.Number 避免大整数 / 浮点数在合并时被 float64 改写精度。
	decoder.UseNumber()

	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, fmt.Errorf("参数覆盖不是合法 JSON：%v", err)
	}
	// 拒绝 JSON 之后的多余内容（例如 {"a":1} {"b":2}）。
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		return nil, errors.New("参数覆盖不是合法 JSON：只允许一个 JSON 对象")
	}
	if value == nil {
		return nil, nil
	}

	overrides, ok := value.(map[string]any)
	if !ok {
		return nil, errors.New("参数覆盖必须是 JSON 对象，例如 {\"reasoning_effort\":\"high\"}")
	}
	if len(overrides) == 0 {
		return nil, nil
	}
	return overrides, nil
}

// applyParamOverrides 按请求体中的上游模型取对应参数覆盖并作为默认值合并。
// 模型未配置、配置为空或非法、请求体不是 JSON 对象时原样返回，保证不影响正常转发。
func applyParamOverrides(overridesByModel map[string]string, body []byte) []byte {
	if len(overridesByModel) == 0 {
		return body
	}

	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var payload map[string]any
	if err := decoder.Decode(&payload); err != nil || payload == nil {
		return body
	}
	model, _ := payload["model"].(string)
	rawOverrides, ok := lookupModelParamOverrides(overridesByModel, model)
	if !ok {
		return body
	}
	overrides, err := ParseParamOverrides(rawOverrides)
	if err != nil || len(overrides) == 0 {
		return body
	}

	mergeJSONObjects(payload, overrides)

	merged, err := json.Marshal(payload)
	if err != nil {
		return body
	}
	return merged
}

// lookupModelParamOverrides 按上游模型 ID 查找参数覆盖（忽略大小写与首尾空白）。
func lookupModelParamOverrides(overridesByModel map[string]string, model string) (string, bool) {
	model = strings.TrimSpace(model)
	if model == "" || len(overridesByModel) == 0 {
		return "", false
	}
	if raw, ok := overridesByModel[model]; ok {
		return raw, true
	}
	for candidate, raw := range overridesByModel {
		if strings.EqualFold(strings.TrimSpace(candidate), model) {
			return raw, true
		}
	}
	return "", false
}

// mergeJSONObjects 把 src 作为默认值递归合并进 dst：
// dst 缺失的 key 用 src 补齐；两边都是对象时继续下钻；
// dst 已有的其他值（标量/数组）保持 dst 不变，即请求传入的值优先。
func mergeJSONObjects(dst, src map[string]any) {
	for key, srcValue := range src {
		dstValue, exists := dst[key]
		if !exists {
			dst[key] = srcValue
			continue
		}
		dstObject, dstIsObject := dstValue.(map[string]any)
		srcObject, srcIsObject := srcValue.(map[string]any)
		if dstIsObject && srcIsObject {
			mergeJSONObjects(dstObject, srcObject)
			continue
		}
	}
}
