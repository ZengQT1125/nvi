package gateway

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http/httptest"
	"reflect"
	"testing"

	"nvidia-api-gateway/pkg/db"

	"github.com/gofiber/fiber/v2"
)

func TestSystemConfigParamOverridesByModelRoundTrip(t *testing.T) {
	sched := prepareGatewayTestState(t, "https://integrate.api.nvidia.com/v1", nil)
	app := fiber.New()
	app.Get("/admin/system/config", GetSystemConfig)
	app.Put("/admin/system/config", UpdateSystemConfig(sched))

	updateBody := []byte(`{"paramOverridesByModel":{"meta/a":"{\"reasoning_effort\":\"high\"}"," meta/b ":" {\"top_p\": 0.9} ","meta/empty":"   ","meta/null":"null","meta/object":"{}"}}`)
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
	want := map[string]string{
		"meta/a": `{"reasoning_effort":"high"}`,
		"meta/b": `{"top_p": 0.9}`,
	}
	if !reflect.DeepEqual(updated.Config.ParamOverridesByModel, want) {
		t.Fatalf("overrides = %#v, want %#v", updated.Config.ParamOverridesByModel, want)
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
	if !reflect.DeepEqual(fetched.ParamOverridesByModel, want) {
		t.Fatalf("persisted overrides = %#v, want %#v", fetched.ParamOverridesByModel, want)
	}
}

func TestSystemConfigRejectsInvalidModelOverride(t *testing.T) {
	sched := prepareGatewayTestState(t, "https://integrate.api.nvidia.com/v1", nil)
	app := fiber.New()
	app.Put("/admin/system/config", UpdateSystemConfig(sched))

	updateBody := []byte(`{"paramOverridesByModel":{"meta/a":"not-json"}}`)
	req := httptest.NewRequest("PUT", "/admin/system/config", bytes.NewReader(updateBody))
	req.Header.Set("Content-Type", "application/json")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("update system config: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 400 {
		body, _ := io.ReadAll(resp.Body)
		t.Fatalf("update status = %d, want 400, body = %s", resp.StatusCode, body)
	}
}

func TestPruneParamOverridesForCatalogDropsMissingModels(t *testing.T) {
	prepareGatewayTestState(t, "https://integrate.api.nvidia.com/v1", nil)
	if err := db.UpdateStore(func(store *db.Store) error {
		store.SystemConfig.ParamOverridesByModel = map[string]string{
			"meta/a":       `{"reasoning_effort":"high"}`,
			" Meta/B ":     `{"top_p":0.9}`,
			"meta/removed": `{"temperature":0.1}`,
		}
		return nil
	}); err != nil {
		t.Fatalf("seed overrides: %v", err)
	}

	pruneParamOverridesForCatalog([]healthModelCatalogItem{{ID: "meta/a"}, {ID: "meta/b"}})

	store, err := db.ReadStore()
	if err != nil {
		t.Fatalf("read store: %v", err)
	}
	want := map[string]string{
		"meta/a": `{"reasoning_effort":"high"}`,
		"meta/b": `{"top_p":0.9}`,
	}
	if !reflect.DeepEqual(store.SystemConfig.ParamOverridesByModel, want) {
		t.Fatalf("pruned overrides = %#v, want %#v", store.SystemConfig.ParamOverridesByModel, want)
	}
}
