package gateway

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
)

// 参数覆盖：后台「系统设置 → 参数覆盖」里维护的一段 JSON 对象。
// 网关在把请求转发给上游之前，会把它作为默认值合并进最终的上游请求体：
//   - 上游请求体没有该字段 → 新增该字段（后台值生效）；
//   - 上游请求体已有该字段 → 以请求传入的值为准，后台值不覆盖；
//   - 两边都是 JSON 对象时递归合并：请求已有的子字段保持请求值，
//     请求缺失的子字段用后台值补齐。
//
// 典型用法：在后台填 {"reasoning_effort":"high"}，客户端不带该参数时自动补上
// high；客户端自己传了 {"reasoning_effort":"xhigh"} 则以 xhigh 为准。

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

// applyParamOverrides 把参数覆盖作为默认值合并进上游请求体。
// 配置为空或非法、请求体不是 JSON 对象、或模型命中黑名单时原样返回，保证不影响正常转发。
func applyParamOverrides(rawOverrides string, excludedModels []string, body []byte) []byte {
	overrides, err := ParseParamOverrides(rawOverrides)
	if err != nil || len(overrides) == 0 {
		return body
	}

	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber()
	var payload map[string]any
	if err := decoder.Decode(&payload); err != nil || payload == nil {
		return body
	}
	model, _ := payload["model"].(string)
	if modelListContainsFold(excludedModels, model) {
		return body
	}

	mergeJSONObjects(payload, overrides)

	merged, err := json.Marshal(payload)
	if err != nil {
		return body
	}
	return merged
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
