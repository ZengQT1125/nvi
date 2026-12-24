package gateway

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http/httptest"
	"reflect"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func TestSystemConfigParamOverrideBlacklistRoundTrip(t *testing.T) {
	sched := prepareGatewayTestState(t, "https://integrate.api.nvidia.com/v1", nil)
	app := fiber.New()
	app.Get("/admin/system/config", GetSystemConfig)
	app.Put("/admin/system/config", UpdateSystemConfig(sched))

	updateBody := []byte(`{"paramOverrides":"{\"reasoning_effort\":\"high\"}","paramOverridesExcludedModels":[" meta/a ","","meta/a","meta/b"]}`)
	req := httptest.NewRequest("PUT", "/admin/system/config", bytes.NewReader(updateBody))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("update system config: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		body, _ := io.ReadAll(resp.Body)
		t.Fatalf("update status = %d, body = %s", resp.StatusCode, body)
	}
	var updated struct {
		Config systemConfigResponse `json:"config"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&updated); err != nil {
		t.Fatalf("decode update response: %v", err)
	}
	if want := []string{"meta/a", "meta/b"}; !reflect.DeepEqual(updated.Config.ParamOverridesExcludedModels, want) {
		t.Fatalf("excluded models = %#v, want %#v", updated.Config.ParamOverridesExcludedModels, want)
	}
	if updated.Config.ParamOverrides != `{"reasoning_effort":"high"}` {
		t.Fatalf("paramOverrides = %q", updated.Config.ParamOverrides)
	}

	getResp, err := app.Test(httptest.NewRequest("GET", "/admin/system/config", nil))
	if err != nil {
		t.Fatalf("get system config: %v", err)
	}
	defer getResp.Body.Close()
	var fetched systemConfigResponse
	if err := json.NewDecoder(getResp.Body).Decode(&fetched); err != nil {
		t.Fatalf("decode get response: %v", err)
	}
	if want := []string{"meta/a", "meta/b"}; !reflect.DeepEqual(fetched.ParamOverridesExcludedModels, want) {
		t.Fatalf("persisted excluded models = %#v, want %#v", fetched.ParamOverridesExcludedModels, want)
	}
}
