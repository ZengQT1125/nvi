package scheduler

import (
	"context"
	"testing"
	"time"

	"github.com/redis/go-redis/v9"
)

func TestRedisLeaseSurvivesResetAndCanceledRelease(t *testing.T) {
	sched, client := newTestRedisScheduler(t)
	ctx := context.Background()
	t.Cleanup(func() { _ = client.FlushAll(context.Background()).Err() })

	if err := sched.AddKey(ctx, "lease-key", 1); err != nil {
		t.Fatal(err)
	}
	key, err := sched.AcquireKey(ctx, 1, "")
	if err != nil || key != "lease-key" {
		t.Fatalf("initial acquire = %q, %v", key, err)
	}
	concurrencyKey := "concurrency:lease-key"
	if got := client.Get(ctx, concurrencyKey).Val(); got != "1" {
		t.Fatalf("initial concurrency = %q", got)
	}

	if err := sched.Reset(ctx); err != nil {
		t.Fatal(err)
	}
	if err := sched.AddKey(ctx, "lease-key", 1); err != nil {
		t.Fatal(err)
	}
	if got, err := sched.AcquireKey(ctx, 1, ""); err != nil || got != "" {
		t.Fatalf("Reset dropped live Redis concurrency: got %q, err %v", got, err)
	}

	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if err := sched.ReleaseKey(canceledCtx, "lease-key"); err != nil {
		t.Fatalf("release with canceled request context failed: %v", err)
	}
	if err := client.Get(ctx, concurrencyKey).Err(); err != redis.Nil {
		t.Fatalf("expected concurrency key deleted after final release, got %v", err)
	}
	if got, err := sched.AcquireKey(ctx, 1, ""); err != nil || got != "lease-key" {
		t.Fatalf("slot unavailable after canceled-context release: got %q, err %v", got, err)
	}
	_ = sched.ReleaseKey(ctx, "lease-key")
}

func TestRedisLeaseHeartbeatKeepsSharedLeaseAliveUntilLastRelease(t *testing.T) {
	sched, client := newTestRedisScheduler(t)
	ctx := context.Background()
	t.Cleanup(func() { _ = client.FlushAll(context.Background()).Err() })
	sched.leaseTTLSeconds = 10
	sched.leaseHeartbeatEvery = 80 * time.Millisecond

	_ = sched.AddKey(ctx, "hb-key", 1)
	for i := 0; i < 2; i++ {
		key, err := sched.AcquireKey(ctx, 2, "")
		if err != nil || key != "hb-key" {
			t.Fatalf("acquire %d = %q, %v", i, key, err)
		}
	}
	concurrencyKey := "concurrency:hb-key"

	assertHeartbeatRefresh := func() {
		t.Helper()
		if err := client.Expire(ctx, concurrencyKey, time.Second).Err(); err != nil {
			t.Fatal(err)
		}
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			ttl, err := client.TTL(ctx, concurrencyKey).Result()
			if err != nil {
				t.Fatal(err)
			}
			if ttl >= 9*time.Second {
				return
			}
			time.Sleep(25 * time.Millisecond)
		}
		ttl, _ := client.TTL(ctx, concurrencyKey).Result()
		t.Fatalf("lease TTL was not refreshed by heartbeat, ttl=%v", ttl)
	}

	assertHeartbeatRefresh()
	if err := sched.ReleaseKey(ctx, "hb-key"); err != nil {
		t.Fatal(err)
	}
	if got := client.Get(ctx, concurrencyKey).Val(); got != "1" {
		t.Fatalf("concurrency after first release = %q, want 1", got)
	}
	assertHeartbeatRefresh()

	if err := sched.ReleaseKey(ctx, "hb-key"); err != nil {
		t.Fatal(err)
	}
	if err := client.Get(ctx, concurrencyKey).Err(); err != redis.Nil {
		t.Fatalf("concurrency key should be deleted after last release, got %v", err)
	}
	sched.leaseMu.Lock()
	_, present := sched.leases["hb-key"]
	sched.leaseMu.Unlock()
	if present {
		t.Fatal("lease heartbeat registry still holds released key")
	}
}
