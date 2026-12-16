package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"nvidia-api-gateway/pkg/db"
	"nvidia-api-gateway/pkg/models"
	"nvidia-api-gateway/pkg/scheduler"
	"nvidia-api-gateway/pkg/utils"
)

const testEncryptionKey = "12345678901234567890123456789012"

func TestUpstreamRuntimeEventLabels(t *testing.T) {
	systemUpstreamRuntimeStore = &upstreamRuntimeStore{}
	recordUpstreamRuntimeEvent("chat.nonstream", "first_byte_timeout", "", false, 0, "timeout")
	snapshot := systemUpstreamRuntimeStore.snapshot(nil)
	if snapshot.LastEvent == nil {
		t.Fatal("expected last event")
	}
	if snapshot.LastEvent.OperationLabel != upstreamOperationLabel("chat.nonstream") {
		t.Fatalf("unexpected operation label: %q", snapshot.LastEvent.OperationLabel)
	}
	if snapshot.LastEvent.StageLabel != upstreamStageLabel("first_byte_timeout") {
		t.Fatalf("unexpected stage label: %q", snapshot.LastEvent.StageLabel)
	}
}

type testAPIKey struct {
	Name      string
	Plaintext string
	Weight    float64
	Status    string
	ProbeOnly bool
}

func prepareGatewayTestState(t *testing.T, upstreamBaseURL string, apiKeys []testAPIKey) *scheduler.Scheduler {
	t.Helper()
	if err := os.Setenv("ENCRYPTION_KEY", testEncryptionKey); err != nil {
		t.Fatalf("set encryption key: %v", err)
	}
	storePath := filepath.Join(t.TempDir(), "gateway.json")
	db.InitDB(storePath)
	if err := db.UpdateStore(func(store *db.Store) error {
		store.SystemConfig = models.NormalizeSystemConfig(models.SystemConfig{
			UpstreamBaseURL:       upstreamBaseURL,
			SchedulerStrategy:     models.DefaultSchedulerStrategy,
			MaxRetries:            3,
			MaxConcurrency:        2,
			RequestTimeoutSecond:  10,
			EnableOpenAI:          true,
			EnableClaude:          true,
			EnableGemini:          true,
			AnonymousAccess:       false,
			FirstByteTimeoutMs:    50,
			HealthProbeTimeoutSec: 2,
		})
		store.APIKeys = make([]models.APIKey, 0, len(apiKeys))
		store.NextAPIID = 1
		for _, item := range apiKeys {
			encrypted, err := utils.Encrypt(item.Plaintext, testEncryptionKey)
			if err != nil {
				return err
			}
			store.APIKeys = append(store.APIKeys, models.APIKey{
				ID:        store.NextAPIID,
				Key:       encrypted,
				Name:      item.Name,
				Weight:    item.Weight,
				Status:    item.Status,
				ProbeOnly: item.ProbeOnly,
			})
			store.NextAPIID++
		}
		return nil
	}); err != nil {
		t.Fatalf("update store: %v", err)
	}
	sched := scheduler.NewScheduler(nil)
	if err := LoadActiveKeys(context.Background(), sched); err != nil {
		t.Fatalf("load active keys: %v", err)
	}
	return sched
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
