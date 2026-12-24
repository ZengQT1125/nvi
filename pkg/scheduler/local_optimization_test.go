package scheduler

import (
	"context"
	"testing"

	"github.com/redis/go-redis/v9"
)

func TestLocalResetAndMarkDeadPreserveInflightConcurrency(t *testing.T) {
	ctx := context.Background()

	t.Run("reset", func(t *testing.T) {
		s := NewScheduler(nil)
		if err := s.AddKey(ctx, "k1", 1); err != nil {
			t.Fatal(err)
		}
		key, err := s.AcquireKey(ctx, 1, "")
		if err != nil || key != "k1" {
			t.Fatalf("initial acquire = %q, %v", key, err)
		}
		if err := s.Reset(ctx); err != nil {
			t.Fatal(err)
		}
		if err := s.AddKey(ctx, "k1", 1); err != nil {
			t.Fatal(err)
		}
		if got, err := s.AcquireKey(ctx, 1, ""); err != nil || got != "" {
			t.Fatalf("in-flight slot was lost during Reset: got %q, err %v", got, err)
		}
		if err := s.ReleaseKey(ctx, "k1"); err != nil {
			t.Fatal(err)
		}
		if got, err := s.AcquireKey(ctx, 1, ""); err != nil || got != "k1" {
			t.Fatalf("released slot was not reusable: got %q, err %v", got, err)
		}
		_ = s.ReleaseKey(ctx, "k1")
		if len(s.concurrency) != 0 {
			t.Fatalf("zero concurrency entries should be removed, got %v", s.concurrency)
		}
	})

	t.Run("mark dead then restore", func(t *testing.T) {
		s := NewScheduler(nil)
		_ = s.AddKey(ctx, "k1", 1)
		if _, err := s.AcquireKey(ctx, 1, ""); err != nil {
			t.Fatal(err)
		}
		if err := s.MarkDead(ctx, "k1"); err != nil {
			t.Fatal(err)
		}
		if err := s.Reset(ctx); err != nil {
			t.Fatal(err)
		}
		_ = s.AddKey(ctx, "k1", 1)
		if got, err := s.AcquireKey(ctx, 1, ""); err != nil || got != "" {
			t.Fatalf("restored key ignored its still-running request: got %q, err %v", got, err)
		}
		_ = s.ReleaseKey(ctx, "k1")
		if got, err := s.AcquireKey(ctx, 1, ""); err != nil || got != "k1" {
			t.Fatalf("slot not reusable after release: got %q, err %v", got, err)
		}
		_ = s.ReleaseKey(ctx, "k1")
	})
}

func TestSchedulerUpdatesSignalCapacityChanges(t *testing.T) {
	s := NewScheduler(nil)
	ctx := context.Background()
	_ = s.AddKey(ctx, "k1", 1)
	for {
		select {
		case <-s.Updates():
		default:
			goto drained
		}
	}

drained:
	if _, err := s.AcquireKey(ctx, 1, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.ReleaseKey(ctx, "k1"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-s.Updates():
	default:
		t.Fatal("ReleaseKey did not publish a capacity update")
	}
}

func TestLeaseHeartbeatRefCounting(t *testing.T) {
	client := redis.NewClient(&redis.Options{Addr: "127.0.0.1:1"})
	defer client.Close()
	s := NewScheduler(client)
	s.retainLease("key-a")
	s.retainLease("key-a")
	s.leaseMu.Lock()
	refs := s.leases["key-a"].refs
	s.leaseMu.Unlock()
	if refs != 2 {
		t.Fatalf("expected 2 heartbeat refs, got %d", refs)
	}
	s.releaseLeaseHeartbeat("key-a")
	s.leaseMu.Lock()
	_, stillPresent := s.leases["key-a"]
	s.leaseMu.Unlock()
	if !stillPresent {
		t.Fatal("heartbeat stopped while another lease was still active")
	}
	s.releaseLeaseHeartbeat("key-a")
	s.leaseMu.Lock()
	_, stillPresent = s.leases["key-a"]
	s.leaseMu.Unlock()
	if stillPresent {
		t.Fatal("heartbeat remained registered after last release")
	}
}
